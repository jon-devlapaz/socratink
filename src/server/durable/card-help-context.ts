import type { Context } from '@earendil-works/chord/context';
import { contentText, type Message, type UserMessage } from '@earendil-works/pi-ai';
import type { Cursor, EntryId, EntryRecord, HookApi } from '@earendil-works/pi-durable';
import { questionnaireAnswerPrefix, type QuestionnaireHelp } from '../../questionnaire.ts';
import { mapUseNote } from '../../learning/map-use.ts';
import { noteArm } from '../../learning/note-arm.ts';
import { earlierQuestion, stepNote } from '../../learning/step.ts';
import { inputKind, type InputData } from './contract.ts';

const buttons: Record<QuestionnaireHelp, string> = { hint: 'Hint', unknown: "I don't know" };

function messageKey(message: UserMessage): string {
	return `${message.timestamp}:${contentText(message.content, '')}`;
}

/** What code recorded with an earlier learner message: a card button, and its part in a written question. */
type Earlier = { help?: QuestionnaireHelp; question?: string };

async function earlierInputs(api: HookApi, context: Context, inputId: EntryId, candidates: ReadonlyMap<string, number>) {
	const found = new Map<string, Earlier>();
	const remaining = new Set(candidates.keys());
	let cursor: Cursor | undefined;
	do {
		const page = await api.entries({ order: 'descending', maxEntryId: inputId }, 100, cursor, context);
		for (const entry of page.items) {
			if (entry.id === inputId || entry.kind !== inputKind) continue;
			const user = entry.model?.find((message) => message.role === 'user');
			if (!user) continue;
			const key = messageKey(user);
			if (!remaining.delete(key)) continue;
			const { cardHelp, step } = entry.data as InputData;
			const question = step && earlierQuestion(step);
			if (cardHelp || question) found.set(key, { ...(cardHelp ? { help: cardHelp.kind } : {}), ...(question ? { question } : {}) });
			if (remaining.size === 0) return found;
		}
		cursor = page.next;
	} while (cursor);
	return found;
}

/** Each owner handles one submission. Tool rounds and provider retries reuse its immutable earlier actions. */
export function createCardHelpContext() {
	let cached: { inputId: EntryId; earlier: Map<string, Earlier> } | undefined;
	return async (messages: readonly Message[], input: EntryRecord | undefined, api: HookApi, context: Context) => {
		if (input?.kind !== inputKind) return;
		const users = messages.filter((message) => message.role === 'user');
		const current = input.model?.find((message) => message.role === 'user');
		const currentKey = current && messageKey(current);
		const currentIndex = currentKey ? users.findLastIndex((message) => messageKey(message) === currentKey) : -1;
		const prior = currentIndex >= 0 ? users.slice(0, currentIndex) : users;
		const positions = new Map<string, number>();
		const cards = new Set<string>();
		for (const [index, user] of prior.entries()) {
			const key = messageKey(user);
			if (contentText(user.content, '').startsWith(questionnaireAnswerPrefix)) cards.add(key);
			// Two indistinguishable input records cannot establish which one was the action, or which question it answered.
			positions.set(key, positions.has(key) ? 0 : index + 1);
		}
		const notes: string[] = [];
		if (positions.size) {
			if (cached?.inputId !== input.id) cached = { inputId: input.id, earlier: await earlierInputs(api, context, input.id, positions) };
			for (const [key, position] of positions) {
				const earlier = cached.earlier.get(key);
				if (!position || !earlier) continue;
				if (earlier.help && cards.has(key)) notes.push(`Earlier user message ${position}: the learner pressed ${buttons[earlier.help]}.`);
				// The written questions of a room show outside the tutor's messages, and a turn's note is not kept: this pairs
				// each earlier message with its question again, so no later reply judges it against the current one.
				if (earlier.question && noteArm() === 'pairing') notes.push(`Earlier user message ${position} ${earlier.question}`);
			}
		}
		const help = (input.data as InputData).cardHelp;
		if (help) notes.push(`For the current learner submission, use this recorded control action. Socratink card action: the learner pressed ${buttons[help.kind]}.`);
		// The provider folds later system messages into the leading one, so the step note
		// goes with the other notes instead of beside the learner's message.
		const step = (input.data as InputData).step;
		if (step) notes.push(stepNote(step));
		const use = (input.data as InputData).use;
		if (use) notes.push(mapUseNote(use));
		// Arm `inline`: the pairing sits on the earlier message itself, where the learner saw the question, not in a note.
		const inline = new Map<UserMessage, string>();
		if (noteArm() === 'inline') for (const user of prior) {
			const key = messageKey(user);
			const question = positions.get(key) ? cached?.earlier.get(key)?.question : undefined;
			if (question) inline.set(user, `[Socratink note, not the learner's words: this message ${question}]\n${contentText(user.content, '')}`);
		}
		if (!notes.length && !inline.size) return;
		const paired = messages.map((message) => message.role === 'user' && inline.has(message) ? { ...message, content: inline.get(message)! } : message);
		if (!notes.length) return { messages: paired };
		const position = paired[0]?.role === 'system' ? 1 : 0;
		const note: Message = { role: 'system', content: notes.join('\n'), timestamp: current?.timestamp ?? Date.now() };
		return { messages: [...paired.slice(0, position), note, ...paired.slice(position)] };
	};
}
