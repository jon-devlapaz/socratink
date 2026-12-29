import { asksForAnswer, asksForHint, saysNoIdea } from './mark-reveal.ts';

/** A learner keeps one of their own questions, and it comes back once, days later, to be answered from memory (Jon, 2026-12-29).
 * Practice only: nothing here is graded, and no map or room is made. */
const againAfterDays = 3;
export const maxAgainLength = 300;
/** A question that waits: the learner's words, when they kept it, the day it comes back (backOn), and the message it was kept from. */
export type WaitingQuestion = { id: string; question: string; at: string; back: string; conversationId: string; submissionId: string };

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

const day = (at: Date) => at.toLocaleDateString('sv-SE');
/** The day a question kept now comes back, such as "2027-01-01": the third day after, by the calendar where Save was pressed. So it runs in the learner's browser. */
export function backOn(now: number): string {
	const kept = new Date(now);
	return day(new Date(kept.getFullYear(), kept.getMonth(), kept.getDate() + againAfterDays));
}
/** Whether that day has come where the learner is now. */
export const returnsToday = (back: string, now: number) => day(new Date(now)) >= back;
/** Whether a browser may name that day: the server's own third day, or the one before or after it, for the learner's time zone. */
export const mayReturnOn = (back: unknown, now: number): back is string => typeof back === 'string'
	&& [-1, 0, 1].some((off) => new Date(now + (againAfterDays + off) * 86_400_000).toISOString().slice(0, 10) === back);

const chatPrefix = 'again-';
/** The chat a kept question comes back in, one for each time it was kept, so an answer there says it has returned. */
export const againChatName = (id: string) => `${chatPrefix}${id}`;
/** The kept question a chat is for, by the chat's own name. */
export function againId(conversationId: string): string | undefined {
	const name = conversationId.slice(conversationId.indexOf(':') + 1);
	return name.startsWith(chatPrefix) ? name.slice(chatPrefix.length) || undefined : undefined;
}
