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
import { allowsAnswer, cardHelpReveal, markRevealRetryBodies, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { learnerVisibleText, onlyTutorNote, splitReasoning, tutorNoteRetryBody } from '../../learning/learner-text.ts';
import { visitRequest } from '../../learning/short-tutor.ts';
import { holdsKey, owesSeeItWords, seeItRetryBody, wordCount, writtenEnding } from '../../learning/step.ts';
import { logSeeItFloor } from '../logging.ts';
import { revealToolName } from '../../reveal.ts';
import { executeLearningTool as executeTool, learningToolDefinitions as toolDefinitions } from '../../learning/tools.ts';
import { repeatedCardToolResult } from './card-hint.ts';
import { createCardHelpContext } from './card-help-context.ts';
import { hintCardSource, inputKind, type InputData, type ProductMessage, type Snapshot } from './contract.ts';
import { splitPage } from './learner-page.ts';
import { tryOnceMoreRule } from './reveal-consent.ts';

const retryBodies: readonly string[] = [...Object.values({ ...presentQuestionRetryBodies, ...markRevealRetryBodies }), seeItRetryBody];
// After a mark-only correction the call ends the turn; after asText the marked content still follows.
const revealBodies: readonly string[] = [markRevealRetryBodies.requested, markRevealRetryBodies.unmarked];

export function productRegistry(readState: () => Promise<Snapshot>, earlierWork: () => Promise<string | undefined> = async () => undefined,
	/** Has the answer marked before the short tutor replies, and the mark written to the chat. */
	markFirst: (context: Context) => Promise<void> = async () => {}) {
	const registry = createRegistry();
	const cardHelpContext = createCardHelpContext();
	/** What came before the room goes ahead of the visit's first message, in the request alone: no entry holds a copy. */
	const withEarlierWork = async (messages: readonly Message[], api: HookApi, context: Context) => {
		const first = messages.findIndex((message) => message.role === 'user');
		const lead = first >= 0 && await startsFromEarlierWork(messages[first]!, api, context) ? await earlierWork() : undefined;
		return lead ? messages.map((message, index) => index !== first || message.role !== 'user' ? message
			: { ...message, content: typeof message.content === 'string' ? lead + message.content : [{ type: 'text' as const, text: lead }, ...message.content] }) : undefined;
	};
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
					// whether or not the tutor set the flag (#133). So did keeping a question to be asked again.
					if (call.name === revealToolName && !result.isError && (isReturned(entries) || allowsAnswer(learnerText(entries)))) {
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
					// A short See it reply that ends on a card is sent back too, a card that failed included: the card's error result
					// carries the note. The floor is its own retry, once a turn, whatever other correction came first (Astra's recheck of PR 624).
					const step = input?.step;
					const owesFloor = !seeItRetried(earlier) && owesSeeItWords(step, replySoFar(entries));
					if (owesFloor && call.name === 'present_question') {
						logSeeItFloor({ phase: 'sent_back', words: wordCount(replySoFar(entries)) });
						return { isError: true, output: [{ type: 'text', text: seeItRetryBody }], control: { terminate: false } };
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
					// Socratink shows the next question under this reply, so a failed card ends the turn as a working one does.
					// Sent back, the tutor wrote its whole reply again (eval run 51911340202). A card the learner asked for help on is still owed.
					const unneededCard = invalidQuestion && !input?.cardHelp && !hintSourceId && writtenEnding(step) !== undefined && learnerVisibleText(replySoFar(entries)).trim() !== '';
					// A returned question's reply is whole once it has asked its closing question. Marked after that and asked to go on, the tutor wrote a line to itself under it.
					const returnedWhole = isReturned(entries) && calls.every((round) => round.name === revealToolName) && learnerVisibleText(replySoFar(entries)).trimEnd().endsWith('?');
					const terminate = !owesFloor && (hasQuestion || returnedWhole || (invalidQuestion && corrections(earlier).length > 0) || correctedReveal || unneededCard);
					// One line for the round: every call of it runs this hook.
					if (terminate && call.id === calls.at(-1)?.id) logResent(entries, step);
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
					if (inputData(entries[input])?.short) {
						await markFirst(context);
						const { systemPrompt, message } = visitRequest(await readState());
						return { messages: [{ role: 'system', content: systemPrompt, timestamp: Date.now() }, { role: 'user', content: message, timestamp: Date.now() }] };
					}
					if (!isTryOnceMore(entries.slice(input))) {
						const noted = await cardHelpContext(messages, entries[input], api, context);
						const led = await withEarlierWork(noted?.messages ?? messages, api, context);
						return led ? { messages: led } : noted;
					}
					const prior = input > 0 && entries[0]?.kind === inputKind
						? entries[0].model?.find((message) => message.role === 'user') : undefined;
					const boundary = prior ? messages.findLastIndex((message) => message.role === 'user'
						&& message.timestamp === prior.timestamp && messageText(message) === messageText(prior)) : -1;
					// Leave the withheld answer and any rejected replies out of this question request.
					const history = boundary < 0 ? messages.filter((message) => message.role === 'system') : messages.slice(0, boundary + 1);
					const { correction } = ruleFor(entries.slice(input));
					const content = triedCorrection(entries.slice(input), correction)
						? `${correction} The previous reply did not meet this format.` : correction;
					return { messages: [...await withEarlierWork(history, api, context) ?? history, { role: 'user', content, timestamp: Date.now() }] };
				},
				beforeProviderRequest: async ({ payload }, api, context) => {
					// OpenAI's word form. The model here is a placeholder, so provider.ts fits it to the API that is called.
					if (!isTryOnceMore(await currentInputEntries(api, context))) return;
					return { payload: { ...(payload as object), tool_choice: 'none' } };
				},
				onYield: async (answer, api, context) => {
					const entries = await currentInputEntries(api, context);
					if (inputData(entries[0])?.short || isReturned(entries)) return undefined;
					if (isTryOnceMore(entries)) {
						const rule = ruleFor(entries);
						const valid = !answer.content.some((block) => block.type === 'toolCall') && rule.accepts(messageText(answer));
						return valid || triedCorrection(entries, rule.correction) ? undefined : { continue: rule.correction };
					}
					const messages = entries.flatMap((entry) => entry.model ?? []);
					// First: the mark-only corrections below ask for no text, which would leave the learner nothing to read. Its own retry, once a
					// turn, so the reply written next is still sent back for help it did not mark (Astra's third read of PR 709).
					if (holdsKey(inputData(entries[0])?.step) && !triedCorrection(entries, tutorNoteRetryBody) && onlyTutorNote(replySoFar(entries, answer))) return { continue: tutorNoteRetryBody };
					const alreadyRetried = corrections(entries).length > 0;
					// After See it the reply must explain. This check comes first: a short reply that says "The answer is"
					// would otherwise draw the mark-only correction and end on it (Astra's audit of PR 602).
					const step = inputData(entries[0])?.step;
					if (!seeItRetried(entries) && owesSeeItWords(step, replySoFar(entries, answer))) {
						logSeeItFloor({ phase: 'sent_back', words: wordCount(replySoFar(entries, answer)) });
						return { continue: seeItRetryBody };
					}
					const question = presentQuestionRetryReason({
						toolCalls: messages.flatMap((message) => message.role === 'toolResult'
							? [{ tool: message.toolName, isError: message.isError }] : []),
						assistantText: messageText(answer),
						alreadyRetried,
					});
					if (question) return { continue: presentQuestionRetryBodies[question] };
					// The step that asks for a guess tells the tutor to mark nothing, so the learner's "idk" does not send its reply back
					// for a mark. What the reply itself says still does.
					const asksGuess = step?.kind === 'room-guess' && step.move === 'ask';
					const reveal = markRevealRetryReason({
						revealed: revealed(entries), learnerText: asksGuess ? '' : learnerText(entries), assistantText: messageText(answer), alreadyRetried,
						cardHelp: inputData(entries[0])?.cardHelp?.kind,
					});
					if (reveal) return { continue: markRevealRetryBodies[reveal] };
					logResent(entries, step, answer);
					return undefined;
				},
			}),
		],
	});
	return registry;
}

function inputData(entry?: EntryRecord): InputData | undefined {
	return entry?.kind === inputKind ? entry.data as InputData : undefined;
}

/** The text the tutor has written this turn, the answer still arriving included; a round's text counts once. Hidden reasoning goes round by
 * round, as on the screen (projection.ts appendAssistant), so a think tag in one round never takes the words of another. */
function replySoFar(entries: readonly EntryRecord[], answer?: Message, after = -1): string {
	const texts = entries.slice(after + 1).flatMap((entry) => (entry.model ?? []).flatMap((message) => message.role === 'assistant' ? [messageText(message)] : []));
	return [...new Set([...texts, ...(answer ? [messageText(answer)] : [])])].map((text) => splitReasoning(text).text).filter(Boolean).join('\n\n');
}

/** Where the See it note was sent back, as a message or as a card's error result. */
function seeItRetryAt(entries: readonly EntryRecord[]): number {
	return entries.findIndex((entry) => entry.model?.some((message) => (message.role === 'user' || message.role === 'toolResult') && messageText(message) === seeItRetryBody));
}

function seeItRetried(entries: readonly EntryRecord[]): boolean {
	return seeItRetryAt(entries) >= 0;
}

/** One line for the reply written after the See it note, when it finishes: its words across every round since the note. */
function logResent(entries: readonly EntryRecord[], step: InputData['step'], answer?: Message) {
	const at = seeItRetryAt(entries);
	if (at < 0) return;
	const said = replySoFar(entries, answer, at);
	logSeeItFloor({ phase: 'resent', words: wordCount(said), short: owesSeeItWords(step, said) });
}

function isTryOnceMore(entries: readonly EntryRecord[]): boolean {
	return inputData(entries[0])?.tryOnceMore === true;
}

/** The answer to a question the learner kept. Every reply to it counts as help, marked or not (room-help.ts), so it is never sent back for a mark. */
function isReturned(entries: readonly EntryRecord[]): boolean {
	return inputData(entries[0])?.step?.kind === 'asked-again';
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
	const input = entries.find((entry) => entry.kind === inputKind);
	return splitPage(input?.model?.map(messageText).join('') ?? '', inputData(input)?.page).words;
}

/** Whether `first`, the oldest message the tutor still reads, was sent into a room that starts from earlier work (engine.ts submit).
 * A stopped message keeps its entry but leaves the tutor's context, so its own mark says nothing about the one that replaced it. */
async function startsFromEarlierWork(first: Message, api: HookApi, context: Context): Promise<boolean> {
	let cursor;
	do {
		const page = await api.entries({ order: 'ascending' }, 100, cursor, context);
		const sent = page.items.find((entry) => entry.kind === inputKind && entry.model?.some((message) => message.role === 'user'
			&& message.timestamp === first.timestamp && messageText(message) === messageText(first)));
		if (sent) return inputData(sent)?.handover === true;
		cursor = page.next;
	} while (cursor);
	return false;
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
