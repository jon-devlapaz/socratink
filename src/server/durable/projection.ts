import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { LiveDoc, ROOT_CONVERSATION_ID, type ContextEdit, type Cursor, type EntryRecord, type LiveState, type SubmissionRecord } from '@earendil-works/pi-durable';
import type { AssistantMessage, Message } from '@earendil-works/pi-ai';
import type { InputData, ProductMessage, ProductTool, Snapshot } from './contract.ts';
import { inputKind, markKind } from './contract.ts';
import { messageText } from './extension.ts';
import { messageRoute } from './provider.ts';
import { asksForNoText, endsOnQuestion, instructionBeforeQuestion, learnerVisibleText, onlyTutorNote, opensOnTutorNote, splitReasoning, tutorNoteRetryBody, withoutQuestionBesideCard, withoutTutorNote } from '../../learning/learner-text.ts';
import { cardHelpReveal, invitesAnotherTry } from '../../learning/mark-reveal.ts';
import { questionnaireFromReplyData } from '../../questionnaire.ts';
import { presentQuestionToolName } from '../../learning/present-question.ts';
import { revealToolName } from '../../reveal.ts';
import { helpOf, markedStep, type RoomMark } from '../../learning/short-tutor.ts';
import { holdsKey, nextQuestion, seeItRetryBody, upToNextQuestion, withRepairAsked, withWrittenEnding, writtenEnding } from '../../learning/step.ts';
import { withRevealConsent } from './reveal-consent.ts';
import { answerMark, noteReadAnswers, noteShown, wroteWords, type AnswerMark } from './late-mark.ts';
import { projectCardHints, withoutRestoredQuestion } from './card-hint.ts';
import { splitPage } from './learner-page.ts';
import type { CommittedStorage } from './storage.ts';

export async function readSnapshot(storage: CommittedStorage, { showEmptyHintNotice = true, forCredit = false } = {}): Promise<Snapshot> {
	const snapshot: Snapshot = { revision: storage.revision, messages: [], submissions: [] };
	if (!await storage.conversation(ROOT_CONVERSATION_ID, context)) return snapshot;
	let cursor: Cursor | undefined;
	let assistant: ProductMessage | undefined;
	let silenced = false;
	const tools = new Map<string, ProductTool>();
	let tryOnceMore = false;
	const consentRequired = new Set<string>();
	const marks = new Map<string, AnswerMark>();
	let wrote = false;
	const said = new Map<string, string[]>();
	const anyMark = new Set<string>();
	const says = (id: string, message: Message) => { if (message.role === 'assistant') said.set(id, [...(said.get(id) ?? []), messageText(message)]); };
	do {
		const page = await storage.scanEntries({ conversationId: ROOT_CONVERSATION_ID, order: 'ascending' }, 100, cursor, context);
		for (const entry of page.items) {
			if (entry.kind === inputKind) {
				assistant = await beginSubmission(snapshot, storage, entry);
				if ((entry.data as InputData).revealConsent) consentRequired.add(assistant.submissionId);
				tryOnceMore = (entry.data as InputData).tryOnceMore === true;
				tools.clear();
				silenced = false;
				wrote = false;
			} else if (entry.kind === markKind) {
				// The first one stands, so a second server can never change what the tutor was told.
				snapshot.submissions.at(-1)!.mark ??= entry.data as RoomMark;
			} else if (assistant) {
				silenced = appendEntry(assistant, entry, tools, tryOnceMore, silenced);
				const mark = marks.has(assistant.submissionId) ? undefined : answerMark(entry, wrote, assistant);
				if (mark) marks.set(assistant.submissionId, mark);
				wrote ||= wroteWords(entry);
				if (!forCredit) continue;
				if (!silenced) for (const message of entry.model ?? []) says(assistant.submissionId, message);
				if (assistant.tools?.some((tool) => tool.name === revealToolName)) anyMark.add(assistant.submissionId);
			}
		}
		cursor = page.next;
	} while (cursor);
	const record = await storage.findDocument({ kind: LiveDoc.definition.kind,
		scope: { kind: 'conversation', conversationId: ROOT_CONVERSATION_ID } }, 'current', context);
	const live = record ? (await storage.document(record.id, 'current', context))?.value as LiveState | undefined : undefined;
	if (assistant && live?.generation?.message) {
		appendAssistant(assistant, live.generation.message, silenced);
		if (forCredit && !silenced) says(assistant.submissionId, live.generation.message);
	}
	for (const slot of live?.tools ?? []) {
		const tool = tools.get(slot.callId);
		if (tool && slot.output) tool.output = slot.output;
	}
	settleShortTurns(snapshot);
	// The short tutor's help is marked by code, and the page shows that reply while it runs.
	for (const { submissionId, tools: used } of snapshot.messages) if (used?.some((tool) => tool.name === revealToolName)) anyMark.add(submissionId);
	// Before anything reads a reply, so chat, stream, journal and practice cards all get the same words. The stored record keeps the note.
	const keyed = new Map(snapshot.submissions.filter(({ step, short }) => !short && holdsKey(step)).map((entry) => [entry.id, entry]));
	const opened = new Set<ProductMessage>();
	for (const message of snapshot.messages) {
		const submission = keyed.get(message.submissionId);
		if (!submission || message.role !== 'assistant') continue;
		const raw = message.text;
		message.text = withoutTutorNote(raw, !submission.outcome);
		if (submission.outcome && message.text !== raw && opensOnTutorNote(raw)) opened.add(message);
	}
	withoutTutorOpening(snapshot);
	const hintCards = projectCardHints(snapshot, showEmptyHintNotice);
	labelGivenHelp(snapshot);
	for (const submission of snapshot.submissions) {
		if (submission.outcome === 'completed' && submission.step) submission.step = withRepairAsked(submission.step,
			snapshot.messages.find((message) => message.role === 'assistant' && message.submissionId === submission.id));
	}
	withoutCardBesideWrittenQuestion(snapshot, hintCards);
	// Not where the reply ends on the next written question (below): a line after the tutor's own copy of it was held back, and the move would show it.
	const settled = new Set(snapshot.submissions.filter(({ outcome, step, short }) => outcome && !short && (!nextQuestion(step) || nextQuestion(step) !== writtenEnding(step))).map(({ id }) => id));
	for (const message of snapshot.messages) {
		if (hintCards.has(message.submissionId)) continue;
		if (message.role === 'assistant' && message.data?.questionnaire?.length) message.text = withoutQuestionBesideCard(message.text);
		// Only once settled: a live reply only appends, so moving text while it streams would repeat it.
		else if (message.role === 'assistant' && settled.has(message.submissionId)) message.text = instructionBeforeQuestion(message.text);
	}
	const projected = withRevealConsent(snapshot, consentRequired);
	noteReadAnswers(projected, marks);
	if (forCredit) noteShown(projected, marks, said, anyMark);
	// Only for a reply that was shown: one behind a See it card is another message by now, and was no help.
	for (const message of projected.messages) {
		const submission = opened.has(message) && projected.submissions.find(({ id }) => id === message.submissionId);
		if (submission) submission.openedOnNote = true;
	}
	// After the Try once more check, which reads the tutor's own words.
	// A scripted room: code shows the next written question, or the room's ending, under the finished reply, and
	// labels a question the tutor asks after the written ones ran out (step.ts). Until it has finished, it stops at the next question.
	for (const submission of projected.submissions) {
		if (!submission.step) continue;
		const reply = projected.messages.find((message) => message.role === 'assistant' && message.submissionId === submission.id);
		if (reply) reply.text = submission.outcome === 'completed' ? withWrittenEnding(reply.text, submission.step, Boolean(reply.data?.questionnaire?.length))
			: upToNextQuestion(reply.text, submission.step);
	}
	withoutRestoredQuestion(projected, hintCards);
	// The chat's goal is set by its first finished reply (page-room.ts goalMessage). Sent with a page and stored with no line of it, for whatever
	// reason, it gets no written question.
	const begun = projected.submissions.find(({ outcome }) => outcome === 'completed');
	const unchecked = begun?.page && !begun.goalLine && !begun.step && projected.messages.find((message) => message.role === 'assistant' && message.submissionId === begun.id);
	if (unchecked) unchecked.metadata = { ...unchecked.metadata, noLine: true };
	projected.messages = projected.messages.filter((message) => message.role === 'user'
		|| message.text || message.reasoning || message.tools?.length || Object.keys(message.data ?? {}).length);
	return projected;
}

/** The short tutor calls no tools: its answer's mark decides what the reply leaves open, and code records the reply's help as the mark_reveal call it stands
 * for, from the first word shown, so the page, the journal and credit read it as they read the other tutor's. */
function settleShortTurns(snapshot: Snapshot) {
	for (const submission of snapshot.submissions) {
		if (!submission.short || !submission.step) continue;
		submission.step = markedStep(submission.step, submission.mark);
		const reply = snapshot.messages.find((message) => message.role === 'assistant' && message.submissionId === submission.id);
		const help = helpOf(submission);
		if (!help || !reply?.text.trim()) continue;
		reply.tools = [{ id: `${submission.id}:help`, name: revealToolName, input: help, state: 'done' }];
		reply.data = { reveal: [help] };
	}
}

/** Code writes the whole reply that opens a typed topic's room (step.ts withWrittenEnding), so the learner never reads the
 * tutor's own words, marks or cards there. They used to show while the reply ran and then go, and the answer after an
 * explanation in them was stored as the learner's own work (Fable's audit of PR 707, 2026-12-27). A stopped or failed
 * opening shows nothing. */
function withoutTutorOpening(snapshot: Snapshot) {
	const openings = new Set(snapshot.submissions.filter(({ step }) => step?.kind === 'curated-start' && writtenEnding(step)).map((entry) => entry.id));
	for (const message of snapshot.messages) {
		if (message.role !== 'assistant' || !openings.has(message.submissionId)) continue;
		message.text = '';
		delete message.reasoning;
		delete message.tools;
		delete message.data;
	}
}

/** Socratink shows the written question under a room reply, and the tutor is told to ask none. A question card it adds
 * anyway would take a sentence of that question and leave the rest in the text (prod practice walk, 2026-12-19), or
 * ask a second question. So the card goes, with the call that made it; a card question that is part of the written
 * question goes back after the text, so the split copy reads as one copy, which withWrittenEnding then drops. A card
 * from a hint press is Socratink's own and stays, as does a quiz card. */
export function withoutCardBesideWrittenQuestion(snapshot: Snapshot, hintCards: ReadonlyMap<string, unknown>) {
	for (const submission of snapshot.submissions) {
		const ending = submission.outcome === 'completed' && !hintCards.has(submission.id) ? writtenEnding(submission.step) : undefined;
		if (!ending) continue;
		const reply = snapshot.messages.find((message) => message.role === 'assistant' && message.submissionId === submission.id);
		// A failed call goes too: it shows the card's choices, which can hold the written question's answer.
		if (reply?.tools) reply.tools = reply.tools.filter((tool) => tool.name !== presentQuestionToolName);
		const card = reply && questionnaireFromReplyData(reply.data);
		if (!reply?.data || card?.kind !== 'question') continue;
		const partOfEnding = card.items.map((item) => item.prompt).filter((prompt) => squeezed(ending).includes(squeezed(prompt)));
		reply.text = [reply.text.trimEnd(), ...partOfEnding].filter(Boolean).join('\n\n');
		delete reply.data.questionnaire;
	}
}

const squeezed = (text: string) => text.replace(/\s+/gu, ' ').trim().toLowerCase();

/** Help that the words show and the tutor never marked. A completed reply to the card's Hint or I don't know gave assistance, so it
 * carries that help label (#65). So does a reply that asks for another try at a library room's written question: the hint mark is what
 * keeps the question open (step.ts withRepairAsked). Without it "Try that part once more" showed above the room's end (prod, 2026-12-27). */
export function labelGivenHelp(snapshot: Snapshot) {
	for (const [index, { id, outcome, cardHelp, step, short }] of snapshot.submissions.entries()) {
		if (short) continue;
		const offered = (step?.kind === 'room-start' || step?.kind === 'room-next') && step.repair === 'offer' && !movedOn(step, snapshot.submissions.slice(index + 1));
		if (outcome !== 'completed' || (!cardHelp && !offered)) continue;
		const reply = snapshot.messages.find((message) => message.role === 'assistant' && message.submissionId === id);
		if (!reply || reply.data?.reveal?.length
			|| reply.tools?.some((tool) => tool.name === revealToolName && tool.state === 'done' && !tool.isError)) continue;
		if (cardHelp) (reply.data ??= {}).reveal = [cardHelpReveal(cardHelp.kind, cardHelp.target)];
		else if (invitesAnotherTry(learnerVisibleText(reply.text))) (reply.data ??= {}).reveal = [{ kind: 'hint' }];
	}
}

/** Whether the chat went past this answer's question. Chats stored before code read the invitation did, and stay as they were. */
function movedOn(step: { next?: { question: string } }, later: Snapshot['submissions']): boolean {
	for (const { step: after } of later) {
		if (after?.kind === 'room-over') return true;
		if (after?.kind === 'room-next' || after?.kind === 'room-help') return after.open.question === step.next?.question;
	}
	return false;
}

async function beginSubmission(snapshot: Snapshot, storage: CommittedStorage, entry: EntryRecord): Promise<ProductMessage> {
	const data = entry.data as InputData;
	const record = await storage.submissionByRequest(ROOT_CONVERSATION_ID, data.requestId, context);
	if (!record) throw new Error('Input has no durable submission.');
	const submissionId = String(record.id);
	const { lead, words: text } = splitPage(entry.model?.map(messageText).join('') ?? '', data.page);
	const at = entry.model?.[0]?.timestamp;
	snapshot.submissions.push({ id: submissionId, text, ...settlement(record), ...(at === undefined ? {} : { at }),
		...(data.cardHelp ? { cardHelp: data.cardHelp } : {}),
		...(data.cardAnswer ? { cardAnswer: data.cardAnswer } : {}),
		...(data.confidence ? { confidence: data.confidence } : {}),
		...(data.hintCardFrom ? { hintCardFrom: data.hintCardFrom } : {}),
		...(data.step ? { step: data.step } : {}),
		...(data.short ? { short: true } : {}),
		...(data.page ? { page: { id: data.page.id, name: data.page.name, lead } } : {}),
		...(data.goalLine ? { goalLine: data.goalLine } : {}),
		...(data.pick ? { pick: true } : {}),
		...(data.tryOnceMore ? { tryOnceMore: true } : {}) });
	snapshot.messages.push({ role: 'user', submissionId, text,
		...((data.cardHelp || data.cardAnswer || data.confidence || data.page) && { metadata: {
			...(data.cardHelp && { cardHelp: { kind: data.cardHelp.kind, sourceId: data.cardHelp.sourceId } }),
			...(data.cardAnswer && { cardAnswer: data.cardAnswer }),
			...(data.confidence && { confidence: data.confidence }),
			...(data.page && { page: { id: data.page.id, name: data.page.name } }) } }) });
	const assistant: ProductMessage = { role: 'assistant', submissionId, text: '' };
	snapshot.messages.push(assistant);
	return assistant;
}

/** The entries of one learner turn whose round the learner never saw because it only asked again (appendAssistant).
 * The engine leaves them out of the tutor's next request, so the tutor reads the question the learner answered. */
export function hiddenQuestionRounds(turn: readonly EntryRecord[]): EntryRecord['id'][] {
	const scratch: ProductMessage = { role: 'assistant', submissionId: '', text: '' };
	const hidden: EntryRecord['id'][] = [];
	let silenced = false;
	for (const entry of turn) {
		if (entry.kind !== inputKind) silenced = appendEntry(scratch, entry, new Map(), false, silenced, () => hidden.push(entry.id));
	}
	return hidden;
}

/** The edits that leave the tutor's notes to itself out of its next request, so it does not take a note for something it told the
 * learner. A round that is only a note goes whole, and so does the correction that asked again: the learner saw neither. */
export function tutorNoteEdits(turn: readonly EntryRecord[], hidden: readonly EntryRecord['id'][]): ContextEdit[] {
	if (turn[0]?.kind !== inputKind || !holdsKey((turn[0].data as InputData).step)) return [];
	return turn.flatMap((entry): ContextEdit[] => {
		const before = entry.model ?? [];
		if (hidden.includes(entry.id)) return [];
		const messages = before.flatMap((message): Message[] => {
			if (message.role === 'user' && messageText(message) === tutorNoteRetryBody) return [];
			if (message.role !== 'assistant') return [message];
			const said = splitReasoning(messageText(message)).text;
			const text = onlyTutorNote(said) ? '' : withoutTutorNote(said);
			if (text === said) return [message];
			const others = message.content.filter((block) => block.type !== 'text');
			if (!text && !others.some((block) => block.type === 'toolCall')) return [];
			const at = message.content.findIndex((block) => block.type === 'text');
			return [{ ...message, content: [...others.slice(0, at), ...(text ? [{ type: 'text' as const, text }] : []), ...others.slice(at)] }];
		});
		if (messages.length === before.length && messages.every((message, index) => message === before[index])) return [];
		return [messages.length ? { action: 'replace', target: entry.id, messages } : { action: 'omit', target: entry.id }];
	});
}

function appendEntry(assistant: ProductMessage, entry: EntryRecord, tools: Map<string, ProductTool>, tryOnceMore: boolean, silenced: boolean,
	onHidden?: () => void): boolean {
	for (const message of entry.model ?? []) {
		if (message.role === 'user' && asksForNoText(messageText(message))) silenced = true;
		// A See it reply sent back for saying too little: the explanation written next replaces its words (step.ts owesSeeItWords).
		if ((message.role === 'user' || message.role === 'toolResult') && messageText(message) === seeItRetryBody) assistant.text = '';
		if (message.role === 'assistant') {
			// Each attempt replaces the previous candidate. Only the final question can be shown.
			if (tryOnceMore && !silenced) {
				assistant.text = '';
				delete assistant.reasoning;
				delete assistant.tools;
				delete assistant.data;
				delete assistant.metadata;
				tools.clear();
			}
			if (appendAssistant(assistant, message, silenced, true)) onHidden?.();
			for (const call of message.content.filter((block) => block.type === 'toolCall')) {
				const tool: ProductTool = { id: `${entry.id}:${call.id}`, name: call.name, input: call.arguments, state: 'running' };
				(assistant.tools ??= []).push(tool);
				tools.set(call.id, tool);
			}
		}
		if (message.role === 'toolResult') appendResult(assistant, message, tools);
	}
	return silenced;
}

function appendResult(assistant: ProductMessage, message: Extract<Message, { role: 'toolResult' }>, tools: Map<string, ProductTool>) {
	const tool = tools.get(message.toolCallId);
	if (tool) Object.assign(tool, { state: 'done', output: messageText(message), isError: message.isError });
	if (message.isError || !message.details) return;
	for (const [name, values] of Object.entries(message.details)) {
		if (Array.isArray(values)) (assistant.data ??= {})[name] = [...(assistant.data?.[name] ?? []), ...values];
	}
}

/** Returns true when the round was hidden as a question asked again. */
function appendAssistant(target: ProductMessage, message: AssistantMessage, silenced: boolean, complete = false): boolean {
	const split = splitReasoning(messageText(message));
	// A finished round that only asks again, after text that already ends on its question, asks twice (Opus, prod 2026-12-15).
	const repeat = complete && endsOnQuestion(target.text) && !withoutQuestionBesideCard(split.text);
	const text = silenced || repeat ? '' : split.text;
	const inline = silenced ? [split.text, split.reasoning].filter(Boolean).join('\n\n') : split.reasoning;
	const reasoning = [...message.content.flatMap((block) => block.type === 'thinking' && !block.redacted ? [block.thinking] : []), inline]
		.filter(Boolean).join('\n\n');
	if (text) target.text += `${target.text ? '\n\n' : ''}${text}`;
	if (reasoning) target.reasoning = `${target.reasoning ? `${target.reasoning}\n\n` : ''}${reasoning}`;
	const route = messageRoute(message);
	if (route) target.metadata = { socratink: route };
	return repeat && !silenced && split.text.trim().length > 0;
}

function settlement(record: SubmissionRecord): { outcome?: 'completed' | 'failed' | 'aborted'; error?: string } {
	if (record.status === 'done') return { outcome: 'completed' };
	if (record.status !== 'unanswered') return {};
	return record.reason === 'aborted' ? { outcome: 'aborted' }
		: { outcome: 'failed', error: 'Your message is saved. Try again.' };
}
