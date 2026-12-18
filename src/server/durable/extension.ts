import {
	createRegistry, defineTool, GenerationTask, hook, ToolTask,
	type EntryRecord, type HookApi,
} from '@earendil-works/pi-durable';
import type { Context } from '@earendil-works/chord/context';
import type { JsonValue } from '@earendil-works/chord';
import type { Message } from '@earendil-works/pi-ai';
import { steeringMessages } from '../../config/chat-message.ts';
import { systemPrompt } from '../../learning/chat-policy.ts';
import { presentQuestionRetryBodies, presentQuestionRetryReason } from '../../learning/present-question.ts';
import { asksForAnswer, cardHelpReveal, markRevealRetryBodies, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { revealToolName } from '../../reveal.ts';
import { writtenEnding } from '../../learning/step.ts';
import { executeLearningTool as executeTool, learningToolDefinitions as toolDefinitions } from '../../learning/tools.ts';
import { repeatedCardToolResult } from './card-hint.ts';
import { createCardHelpContext } from './card-help-context.ts';
import { hintCardSource, inputKind, type InputData, type ProductMessage, type Snapshot } from './contract.ts';
import { tryOnceMoreRule } from './reveal-consent.ts';

const retryBodies: readonly string[] = Object.values({ ...presentQuestionRetryBodies, ...markRevealRetryBodies });
// After a mark-only correction the call ends the turn; after asText the marked content still follows.
const revealBodies: readonly string[] = [markRevealRetryBodies.requested, markRevealRetryBodies.unmarked];

export function productRegistry(readState: () => Promise<Snapshot>) {
	const registry = createRegistry();
	const cardHelpContext = createCardHelpContext();
	registry.install({
		name: 'socratink',
		sections: [{ key: 'product', tag: false, render: () => systemPrompt }],
		tools: toolDefinitions.map((definition) => defineTool<object>({
			...definition,
			replay: 'safe',
			execute: async (args, api) => {
				const result = executeTool(definition.name, args, api.callId);
				return { output: [{ type: 'text', text: result.output }],
					details: result.data as JsonValue, control: { terminate: result.terminate } };
			},
		})),
		hooks: [
			hook(ToolTask, {
				beforeTool: async (_call, api, context) => {
					const entries = await currentInputEntries(api, context);
					if (isTryOnceMore(entries)) return { block: ruleFor(entries).correction };
				},
				afterTool: async (call, result, api, context) => {
					const entries = await currentInputEntries(api, context);
					const assistantIndex = entries.findLastIndex((entry) => entry.kind === 'pi.assistant');
					const earlier = entries.slice(0, assistantIndex);
					if (isTryOnceMore(entries)) return {
						isError: true, output: [{ type: 'text', text: ruleFor(entries).correction }],
						control: { terminate: triedCorrection(earlier, ruleFor(entries).correction) },
					};
					// The learner's own words asked for the answer, so the reveal they got was requested,
					// whether or not the tutor set the flag (#133).
					if (call.name === revealToolName && !result.isError && asksForAnswer(learnerText(entries))) {
						const details = result.details as { reveal?: object[] } | undefined;
						result = { ...result, details: { ...details,
							reveal: (details?.reveal ?? []).map((reveal) => ({ ...reveal, requested: true })) } };
					}
					const input = inputData(entries[0]);
					const hintSourceId = input && hintCardSource(input);
					if (call.name === 'present_question' && !result.isError && (hintSourceId || learnerText(entries) === steeringMessages['try-unaided'])) {
						const shown = repeatedCardToolResult(await readState(), hintSourceId, result.details as ProductMessage['data']);
						if (shown) result = { ...result, output: [{ type: 'text', text: shown.text }],
							details: { ...(result.details as object), questionnaire: [shown.card] } };
					}
					const assistant = entries[assistantIndex];
					const calls = assistant?.model?.flatMap((message) =>
						message.role === 'assistant' ? message.content.filter((block) => block.type === 'toolCall') : []) ?? [];
					let hasQuestion = false;
					let invalidQuestion = false;
					for (const round of calls) {
						if (round.name !== 'present_question') continue;
						try { hasQuestion ||= executeTool(round.name, round.arguments, round.id).terminate; }
						catch { invalidQuestion = true; }
					}
					// Pi requires every call of a mixed tool round to request termination, including a reveal beside it.
					const correctedReveal = calls.every((round) => round.name === revealToolName)
						&& corrections(earlier).some((body) => revealBodies.includes(body));
					// In a room, code shows what comes next under the reply (step.ts, writtenEnding). A reply that has its words
					// and its mark is finished: asked to go on, the tutor marked again or wrote about the tool call
					// (runs 50239509575, 50243274229 and 50404887629).
					const markedRoomReply = writtenEnding(input?.step) !== undefined && !result.isError && calls.length > 0
						&& calls.every((round) => round.name === revealToolName)
						// A correction round is still owed its reply (a mark written as text, then called: the words come after).
						&& corrections(earlier).length === 0
						&& entries.some((entry) => entry.kind === 'pi.assistant' && entry.model?.some((message) => message.role === 'assistant' && messageText(message).trim() !== ''));
					const terminate = hasQuestion || (invalidQuestion && corrections(earlier).length > 0) || correctedReveal || markedRoomReply;
					const help = input?.cardHelp && hasQuestion && call.name === 'present_question' && !result.isError
						&& !revealed(earlier) && !calls.some((round) => round.name === revealToolName)
						? cardHelpReveal(input.cardHelp.kind, input.cardHelp.target) : undefined;
					return terminate || help ? { ...result,
						...(help ? { details: { ...(result.details as object), reveal: [help] } } : {}),
						control: { ...result.control, ...(terminate ? { terminate: true } : {}) } } : result;
				},
			}),
			hook(GenerationTask, {
				beforeRequest: async ({ messages }, api, context) => {
					const entries = await currentInputEntries(api, context, true);
					const input = entries.findLastIndex((entry) => entry.kind === inputKind);
					if (!isTryOnceMore(entries.slice(input))) return cardHelpContext(messages, entries[input], api, context);
					const prior = input > 0 && entries[0]?.kind === inputKind
						? entries[0].model?.find((message) => message.role === 'user') : undefined;
					const boundary = prior ? messages.findLastIndex((message) => message.role === 'user'
						&& message.timestamp === prior.timestamp && messageText(message) === messageText(prior)) : -1;
					// Leave the withheld answer and any rejected replies out of this question request.
					const history = boundary < 0 ? messages.filter((message) => message.role === 'system') : messages.slice(0, boundary + 1);
					const { correction } = ruleFor(entries.slice(input));
					const content = triedCorrection(entries.slice(input), correction)
						? `${correction} The previous reply did not meet this format.` : correction;
					return { messages: [...history, { role: 'user', content, timestamp: Date.now() }] };
				},
				beforeProviderRequest: async ({ payload }, api, context) => {
					// OpenAI's word form. The model here is a placeholder, so provider.ts fits it to the API that is called.
					if (!isTryOnceMore(await currentInputEntries(api, context))) return;
					return { payload: { ...(payload as object), tool_choice: 'none' } };
				},
				onYield: async (answer, api, context) => {
					const entries = await currentInputEntries(api, context);
					if (isTryOnceMore(entries)) {
						const rule = ruleFor(entries);
						const valid = !answer.content.some((block) => block.type === 'toolCall') && rule.accepts(messageText(answer));
						return valid || triedCorrection(entries, rule.correction) ? undefined : { continue: rule.correction };
					}
					const messages = entries.flatMap((entry) => entry.model ?? []);
					const alreadyRetried = corrections(entries).length > 0;
					const question = presentQuestionRetryReason({
						toolCalls: messages.flatMap((message) => message.role === 'toolResult'
							? [{ tool: message.toolName, isError: message.isError }] : []),
						assistantText: messageText(answer),
						alreadyRetried,
					});
					if (question) return { continue: presentQuestionRetryBodies[question] };
					const reveal = markRevealRetryReason({
						revealed: revealed(entries), learnerText: learnerText(entries), assistantText: messageText(answer), alreadyRetried,
						cardHelp: inputData(entries[0])?.cardHelp?.kind,
					});
					return reveal ? { continue: markRevealRetryBodies[reveal] } : undefined;
				},
			}),
		],
	});
	return registry;
}

function inputData(entry?: EntryRecord): InputData | undefined {
	return entry?.kind === inputKind ? entry.data as InputData : undefined;
}

function isTryOnceMore(entries: readonly EntryRecord[]): boolean {
	return inputData(entries[0])?.tryOnceMore === true;
}

/** The Try once more rule for this turn: a scripted room's written question changes what the reply must be. */
function ruleFor(entries: readonly EntryRecord[]) {
	return tryOnceMoreRule(inputData(entries[0])?.step);
}

function triedCorrection(entries: readonly EntryRecord[], correction: string): boolean {
	return entries.some((entry) => entry.model?.some((message) => (message.role === 'user' || message.role === 'toolResult')
		&& messageText(message) === correction));
}

function corrections(entries: readonly EntryRecord[]): string[] {
	return entries.flatMap((entry) => (entry.model ?? []).flatMap((message) => {
		if (message.role === 'toolResult' && message.toolName === 'present_question' && message.isError) return [message.toolName];
		const text = entry.kind === 'pi.user' && message.role === 'user' ? messageText(message) : '';
		return retryBodies.includes(text) ? [text] : [];
	}));
}

function revealed(entries: readonly EntryRecord[]): boolean {
	return entries.some((entry) => entry.model?.some((message) =>
		message.role === 'toolResult' && message.toolName === revealToolName && !message.isError));
}

function learnerText(entries: readonly EntryRecord[]): string {
	return entries.find((entry) => entry.kind === inputKind)?.model?.map(messageText).join('') ?? '';
}

async function currentInputEntries(api: HookApi, context: Context, includeConsentInput = false): Promise<EntryRecord[]> {
	const entries: EntryRecord[] = [];
	let cursor;
	do {
		const page = await api.entries({ order: 'descending' }, 100, cursor, context);
		for (const entry of page.items) {
			entries.push(entry);
			if (entry.kind === inputKind && (!includeConsentInput || !isTryOnceMore([entry]))) return entries.reverse();
		}
		cursor = page.next;
	} while (cursor);
	return entries.reverse();
}

export function messageText(message: Message): string {
	if (typeof message.content === 'string') return message.content;
	return message.content.filter((block) => block.type === 'text').map((block) => block.text).join('');
}
