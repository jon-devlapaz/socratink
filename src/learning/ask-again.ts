import { asksForAnswer, asksForHint, saysNoIdea } from './mark-reveal.ts';

/** A learner keeps one of their own questions, and it comes back once, days later, to be answered from memory (Jon, 2026-12-29).
 * Practice only: nothing here is graded, and no map or room is made. */
const againAfterDays = 3;
export const maxAgainLength = 300;
/** A question that waits: the learner's words, and when they kept it. */
export type WaitingQuestion = { id: string; question: string; at: string };

const lead = /^(?:(?:wait|so|ok|okay|but|and|hmm+|oh|um+|well|then|also|now)\b[\s,.…-]*)+/iu;
const asks = /^(?:why|how|what|when|where|who|whose|which|is|are|was|were|do|does|did|can|could|would|will|should|has|have)(?:['’]\w+)?\s/iu;

/** The question of the learner's own in a message: its last one, in their words. None in a request for help, or in a guess that only ends in a question mark. */
export function ownQuestion(text: string): string | undefined {
	if (asksForHint(text) || asksForAnswer(text) || saysNoIdea(text)) return undefined;
	const sentences = text.split(/(?<=[.!?])\s+|\n+/u).map((sentence) => sentence.trim().replace(lead, '')).filter(Boolean);
	const asked = sentences.findLast((sentence) => sentence.endsWith('?') && isQuestion(sentence));
	// Many people type a question with no mark. Then it must be the whole message.
	return asked ?? (sentences.length === 1 && isQuestion(sentences[0]!) ? sentences[0] : undefined);
}
const isQuestion = (sentence: string) => asks.test(sentence) && sentence.split(/\s+/u).length >= 3 && sentence.length <= maxAgainLength;

/** Whether a question kept at `at` is back: from the third day after it, by the calendar where this runs. So it runs in the learner's browser. */
export function returnsToday(at: string, now: number): boolean {
	const kept = new Date(at);
	return now >= new Date(kept.getFullYear(), kept.getMonth(), kept.getDate() + againAfterDays).getTime();
}

const chatPrefix = 'again-';
/** The chat a kept question comes back in, one for each question, so an answer there says it has returned. */
export const againChatName = (id: string) => `${chatPrefix}${id}`;
/** The kept question a chat is for, by the chat's own name. */
export function againId(conversationId: string): string | undefined {
	const name = conversationId.slice(conversationId.indexOf(':') + 1);
	return name.startsWith(chatPrefix) ? name.slice(chatPrefix.length) || undefined : undefined;
}
