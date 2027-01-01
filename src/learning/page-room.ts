import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { lineOnPage } from './page-goals.ts';
import { onlyAsksToBeTold } from './give-up.ts';
import { asksForAnswer } from './mark-reveal.ts';
import { asksOwnQuestion, isNonAnswer, saysDontKnow } from './skill-map-grader.ts';
import { asksHelp, noAttempt, showsConsentCard, type GuessStep, type StepInput, type StepState } from './step.ts';

type Sent = StepState['submissions'][number];

/** The goal a chat works toward, from the learner's own page: the first message whose reply completed, and the page line
 * stored with it. With no page, the line is the key Socratink wrote (`written`). A goal message that failed or that Cancel stopped was taken back, so it never names the room.
 * Line breaks and control characters become a space: the room, its question, the tutor note and the grader prompt all take
 * the goal from here, so it cannot start a line of its own there and pass for the key. The message itself stays as sent. */
export function goalMessage(state: { submissions: StepState['submissions'] }): { goal: string; line: string; written?: true } | undefined {
	const first = state.submissions.find(({ outcome }) => outcome === 'completed');
	return first?.text !== undefined && first.goalLine ? { goal: goalWords(first.text), line: first.goalLine, ...(first.written ? { written: true as const } : {}) } : undefined;
}
export const goalWords = (text: string) => text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();

/** The longest goal, in characters, that a one-room map takes (skill-map.ts drawPageRoom). */
export const maxGoalText = 200;
export const squeezed = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The page line to store with this message, if its words are a goal that rests on one. The browser's line counts only when
 * the page in the same request holds it. The words of a stopped or failed message sent again keep that message's line, as
 * its page goes on too; with another page they keep none. Once a reply completed (`begun`) the chat's goal is set. */
export function keptGoalLine({ pageText, goalLine, text, last, begun }: { pageText?: string; goalLine?: string; text: string;
	last?: Sent; begun: boolean }): string | undefined {
	if (begun || text.trim().length > maxGoalText) return undefined;
	if (pageText !== undefined) return goalLine === undefined ? undefined : lineOnPage(pageText, goalLine);
	const lost = last?.outcome === 'aborted' || last?.outcome === 'failed';
	return lost && last.text !== undefined && squeezed(last.text) === squeezed(text) ? last.goalLine : undefined;
}

/** After this many empty-handed messages in a row the next reply brings the explain question, and after this many messages with
 * the teaching owed the next reply teaches, so every learner reaches a room. */
const maxHeld = 3;

/** The whole message says that the learner does not know: "I don't know", "still no idea", or "nothing" and "not much" said
 * the same way. "No" is not one: it can be the right answer to a yes-or-no question. */
function noFooting(text: string): boolean {
	const words = text.replace(/\bstill\b/iu, '');
	return saysDontKnow(words) || saysDontKnow(words.replace(/\b(?:nothing(?: really)?|not (?:much|a lot|really))\b/iu, 'idk'));
}

/** The message ends on a request to be told ("idk, what's the answer?"). */
export function asksToBeTold(text: string): boolean {
	return asksForAnswer(text) || onlyAsksToBeTold(text) || /\b(?:what is it|what(?:['’]?s| is) the answer|can you tell me)(?:[\s\p{P}]+(?:please|sorry|honestly|at all|tbh|anymore|this one|here|yet))*[\s\p{P}]*$/iu.test(text);
}

const givesUp = /\b(?:i give up|i(?:['’]?m| am) stuck)\b/iu;

/** The message brings no attempt, and code can tell: a hint request, a steering key, "I don't know", "just tell me", a bare "ok". */
function emptyHanded(input: StepInput): boolean {
	return asksHelp(input) || noAttempt(input) || (input.short && asksToBeTold(input.text)) || noFooting(input.text) || isNonAnswer(input.text);
}

/** A stored card press: Hint, I don't know, Try once more, or See it, which is known by the card on the reply before it. */
function cardPress(state: StepState, sent: Sent, before: Sent | undefined): boolean {
	return Boolean(sent.cardHelp || sent.tryOnceMore) || (sent.text?.startsWith(questionnaireAnswerPrefix) === true
		&& showsConsentCard(state.messages.find((message) => message.role === 'assistant' && message.submissionId === before?.id)));
}

/** The chat works toward a goal from the learner's page, and no reply has asked its explain question yet. */
export function beforeExplain(state: StepState): boolean {
	return goalMessage(state) !== undefined && !state.submissions.some(({ step, outcome }) => step?.kind === 'room-ask' && outcome === 'completed');
}

const pressed = (input: StepInput) => Boolean(input.cardHelp || input.seeIt || input.tryOnceMore);

/** The learner was asked for a guess, and the teaching owed after it has not come yet. */
function teachingOwed(state: StepState): boolean {
	const moves = state.submissions.flatMap(({ step, outcome }) => step?.kind === 'room-guess' && outcome === 'completed' ? [step.move] : []);
	return beforeExplain(state) && moves.includes('ask') && !moves.includes('teach');
}

/** The teaching a learner is owed once they were asked for a guess: it comes once, on their next message that is not a card
 * press, a hint request, a steering key or a question of their own. Code does not judge whether the message holds a guess.
 * Once `maxHeld` messages that are not card presses went by without it, it comes on the next such message, whatever that says. */
function teachesNow(state: StepState, input: StepInput): boolean {
	if (pressed(input) || !teachingOwed(state)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	const askedAt = completed.findIndex(({ step }) => step?.kind === 'room-guess' && step.move === 'ask');
	const waited = completed.filter((sent, at) => at > askedAt && !cardPress(state, sent, completed[at - 1])).length;
	return waited >= maxHeld || !asksHelp(input)
		&& (asksToBeTold(input.text) || !asksOwnQuestion(input.text) && !input.text.startsWith(questionnaireAnswerPrefix));
}

/** What a learner who does not know gets before the explain question: once in a chat they are asked for a one-line guess, then
 * taught. One who asks to be told, gives up or is stuck is taught at once by the tutor's standing rules. */
export function guessStep(state: StepState, input: StepInput): GuessStep | undefined {
	// The short tutor reads only what the learner saw, so on See it ask it to teach the withheld explanation now.
	if ((input.short && input.seeIt && beforeExplain(state)) || teachesNow(state, input)) return { kind: 'room-guess', move: 'teach' };
	const plain = !pressed(input) && noFooting(input.text) && !asksToBeTold(input.text) && !givesUp.test(input.text);
	return plain && beforeExplain(state) && !asksExplain(state, input)
		&& !state.submissions.some(({ step, outcome }) => step?.kind === 'room-guess' && outcome === 'completed') ? { kind: 'room-guess', move: 'ask' } : undefined;
}

/** Whether the reply to this message ends on the goal's explain question: once, on the first attempt after the goal and one
 * more attempt. An empty-handed message is taught first: it neither brings the question nor counts, until `maxHeld` of them
 * in a row. A card press chooses how the last reply goes on, so it neither brings the question nor counts either way.
 * Teaching owed after a guess was asked for comes before the question, once: until it came, no message brings the question. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	if (pressed(input) || !beforeExplain(state) || teachingOwed(state)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	let attempts = 0;
	let held = 0;
	for (const [at, sent] of completed.entries()) {
		// The first is the goal.
		if (at === 0 || cardPress(state, sent, completed[at - 1])) continue;
		if (sent.text !== undefined && emptyHanded({ text: sent.text, short: input.short })) held += 1;
		else { attempts += 1; held = 0; }
	}
	return held >= maxHeld || (attempts > 0 && !emptyHanded(input));
}
