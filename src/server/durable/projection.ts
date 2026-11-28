import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { LiveDoc, ROOT_CONVERSATION_ID, type Cursor, type EntryRecord, type LiveState, type SubmissionRecord } from '@earendil-works/pi-durable';
import type { AssistantMessage, Message } from '@earendil-works/pi-ai';
import type { InputData, ProductMessage, ProductTool, Snapshot } from './contract.ts';
import { inputKind } from './contract.ts';
import { messageText } from './extension.ts';
import { messageRoute } from './provider.ts';
import { asksForNoText, splitReasoning, withoutQuestionBesideCard } from '../../learning/learner-text.ts';
import { cardHelpReveal } from '../../learning/mark-reveal.ts';
import { presentQuestionRetryBodies } from '../../learning/present-question.ts';
import { revealToolName } from '../../reveal.ts';
import { withRevealConsent } from './reveal-consent.ts';
import { projectCardHints, withoutRestoredQuestion } from './card-hint.ts';
import type { CommittedStorage } from './storage.ts';

export async function readSnapshot(storage: CommittedStorage, { showEmptyHintNotice = true } = {}): Promise<Snapshot> {
	const snapshot: Snapshot = { revision: storage.revision, messages: [], submissions: [] };
	if (!await storage.conversation(ROOT_CONVERSATION_ID, context)) return snapshot;
	let cursor: Cursor | undefined;
	let assistant: ProductMessage | undefined;
	let turn: TurnState = { silenced: false, rewriting: false };
	const tools = new Map<string, ProductTool>();
	let tryOnceMore = false;
	const consentRequired = new Set<string>();
	do {
		const page = await storage.scanEntries({ conversationId: ROOT_CONVERSATION_ID, order: 'ascending' }, 100, cursor, context);
		for (const entry of page.items) {
			if (entry.kind === inputKind) {
				assistant = await beginSubmission(snapshot, storage, entry);
				if ((entry.data as InputData).revealConsent) consentRequired.add(assistant.submissionId);
				tryOnceMore = (entry.data as InputData).tryOnceMore === true;
				tools.clear();
				turn = { silenced: false, rewriting: false };
			} else if (assistant) appendEntry(assistant, entry, tools, tryOnceMore, turn);
		}
		cursor = page.next;
	} while (cursor);
	const record = await storage.findDocument({ kind: LiveDoc.definition.kind,
		scope: { kind: 'conversation', conversationId: ROOT_CONVERSATION_ID } }, 'current', context);
	const live = record ? (await storage.document(record.id, 'current', context))?.value as LiveState | undefined : undefined;
	if (assistant && live?.generation?.message) appendAssistant(assistant, live.generation.message, turn);
	for (const slot of live?.tools ?? []) {
		const tool = tools.get(slot.callId);
		if (tool && slot.output) tool.output = slot.output;
	}
	const hintCards = projectCardHints(snapshot, showEmptyHintNotice);
	labelCardHelp(snapshot);
	for (const message of snapshot.messages) {
		if (hintCards.has(message.submissionId)) continue;
		if (message.role === 'assistant' && message.data?.questionnaire?.length) message.text = withoutQuestionBesideCard(message.text);
	}
	const projected = withRevealConsent(snapshot, consentRequired);
	withoutRestoredQuestion(projected, hintCards);
	projected.messages = projected.messages.filter((message) => message.role === 'user'
		|| message.text || message.reasoning || message.tools?.length || Object.keys(message.data ?? {}).length);
	return projected;
}

/** A completed reply to the card's Hint or I don't know gave assistance, so it
 * carries that help label even when the tutor never marked it (#65). */
function labelCardHelp(snapshot: Snapshot) {
	for (const submission of snapshot.submissions) {
		if (submission.outcome !== 'completed' || !submission.cardHelp) continue;
		const reply = snapshot.messages.find((message) => message.role === 'assistant' && message.submissionId === submission.id);
		if (!reply || reply.data?.reveal?.length
			|| reply.tools?.some((tool) => tool.name === revealToolName && tool.state === 'done' && !tool.isError)) continue;
		(reply.data ??= {}).reveal = [cardHelpReveal(submission.cardHelp.kind, submission.cardHelp.target)];
	}
}

async function beginSubmission(snapshot: Snapshot, storage: CommittedStorage, entry: EntryRecord): Promise<ProductMessage> {
	const data = entry.data as InputData;
	const record = await storage.submissionByRequest(ROOT_CONVERSATION_ID, data.requestId, context);
	if (!record) throw new Error('Input has no durable submission.');
	const submissionId = String(record.id);
	const text = entry.model?.map(messageText).join('') ?? '';
	snapshot.submissions.push({ id: submissionId, text, ...settlement(record),
		...(data.cardHelp ? { cardHelp: data.cardHelp } : {}),
		...(data.cardAnswer ? { cardAnswer: data.cardAnswer } : {}),
		...(data.hintCardFrom ? { hintCardFrom: data.hintCardFrom } : {}),
		...(data.tryOnceMore ? { tryOnceMore: true } : {}) });
	snapshot.messages.push({ role: 'user', submissionId, text,
		...(data.cardHelp && { metadata: { cardHelp: { kind: data.cardHelp.kind, sourceId: data.cardHelp.sourceId } } }),
		...(data.cardAnswer && { metadata: { cardAnswer: data.cardAnswer } }) });
	const assistant: ProductMessage = { role: 'assistant', submissionId, text: '' };
	snapshot.messages.push(assistant);
	return assistant;
}

/** What a correction inside one submission does to the replies after it. */
type TurnState = { silenced: boolean; rewriting: boolean };

function appendEntry(assistant: ProductMessage, entry: EntryRecord, tools: Map<string, ProductTool>, tryOnceMore: boolean, turn: TurnState) {
	for (const message of entry.model ?? []) {
		if (message.role === 'user' && asksForNoText(messageText(message))) turn.silenced = true;
		if (message.role === 'user' && messageText(message) === presentQuestionRetryBodies.twoQuestions) turn.rewriting = true;
		if (message.role === 'assistant') {
			// Each attempt replaces the previous candidate. Only the final question can be shown.
			if (tryOnceMore && !turn.silenced) {
				assistant.text = '';
				delete assistant.reasoning;
				delete assistant.tools;
				delete assistant.data;
				delete assistant.metadata;
				tools.clear();
			}
			appendAssistant(assistant, message, turn);
			for (const call of message.content.filter((block) => block.type === 'toolCall')) {
				const tool: ProductTool = { id: `${entry.id}:${call.id}`, name: call.name, input: call.arguments, state: 'running' };
				(assistant.tools ??= []).push(tool);
				tools.set(call.id, tool);
			}
		}
		if (message.role === 'toolResult') appendResult(assistant, message, tools);
	}
}

function appendResult(assistant: ProductMessage, message: Extract<Message, { role: 'toolResult' }>, tools: Map<string, ProductTool>) {
	const tool = tools.get(message.toolCallId);
	if (tool) Object.assign(tool, { state: 'done', output: messageText(message), isError: message.isError });
	if (message.isError || !message.details) return;
	for (const [name, values] of Object.entries(message.details)) {
		if (Array.isArray(values)) (assistant.data ??= {})[name] = [...(assistant.data?.[name] ?? []), ...values];
	}
}

function appendAssistant(target: ProductMessage, message: AssistantMessage, turn: TurnState) {
	const split = splitReasoning(messageText(message));
	const text = turn.silenced ? '' : split.text;
	const inline = turn.silenced ? [split.text, split.reasoning].filter(Boolean).join('\n\n') : split.reasoning;
	// A reply rewritten to ask one question replaces the reply it corrects (#163).
	// An empty rewrite keeps the original, so the learner still gets a question.
	if (text && turn.rewriting) target.text = '';
	if (text) turn.rewriting = false;
	const reasoning = [...message.content.flatMap((block) => block.type === 'thinking' && !block.redacted ? [block.thinking] : []), inline]
		.filter(Boolean).join('\n\n');
	if (text) target.text += `${target.text ? '\n\n' : ''}${text}`;
	if (reasoning) target.reasoning = `${target.reasoning ? `${target.reasoning}\n\n` : ''}${reasoning}`;
	const route = messageRoute(message);
	if (route) target.metadata = { socratink: route };
}

function settlement(record: SubmissionRecord): { outcome?: 'completed' | 'failed' | 'aborted'; error?: string } {
	if (record.status === 'done') return { outcome: 'completed' };
	if (record.status !== 'unanswered') return {};
	return record.reason === 'aborted' ? { outcome: 'aborted' }
		: { outcome: 'failed', error: 'Your message is saved. Try again.' };
}
