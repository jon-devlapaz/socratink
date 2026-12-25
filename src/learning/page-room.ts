import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { lineOnPage } from './page-goals.ts';
import { isNonAnswer, saysDontKnow } from './skill-map-grader.ts';
import { asksHelp, noAttempt, showsConsentCard, type StepInput, type StepState } from './step.ts';

type Sent = StepState['submissions'][number];

/** The goal a chat works toward, from the learner's own page: the first message whose reply completed, and the page line
 * stored with it. A goal message that failed or that Cancel stopped was taken back, so it never names the room.
 * Line breaks and control characters become a space: the room, its question, the tutor note and the grader prompt all take
 * the goal from here, so it cannot start a line of its own there and pass for the key. The message itself stays as sent. */
export function goalMessage(state: { submissions: StepState['submissions'] }): { goal: string; line: string } | undefined {
	const first = state.submissions.find(({ outcome }) => outcome === 'completed');
	return first?.text !== undefined && first.goalLine ? { goal: first.text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim(), line: first.goalLine } : undefined;
}

/** The longest goal, in characters, that a one-room map takes (skill-map.ts drawPageRoom). */
const maxGoalText = 200;
const squeezed = (text: string) => text.replace(/\s+/gu, ' ').trim();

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

/** After this many empty-handed messages in a row the next reply brings the explain question, so every learner reaches a room. */
const maxHeld = 3;

/** The message brings no attempt, and code can tell: a hint request, a steering key, "I don't know", "just tell me", a bare "ok". */
function emptyHanded(input: StepInput): boolean {
	return asksHelp(input) || noAttempt(input) || saysDontKnow(input.text) || isNonAnswer(input.text);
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

/** Whether the reply to this message ends on the goal's explain question: once, on the first attempt after the goal and one
 * more attempt. An empty-handed message is taught first: it neither brings the question nor counts, until `maxHeld` of them
 * in a row. A card press chooses how the last reply goes on, so it neither brings the question nor counts either way. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	if (input.cardHelp || input.seeIt || input.tryOnceMore || !beforeExplain(state)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	let attempts = 0;
	let held = 0;
	for (const [at, sent] of completed.entries()) {
		// The first is the goal.
		if (at === 0 || cardPress(state, sent, completed[at - 1])) continue;
		if (sent.text !== undefined && emptyHanded({ text: sent.text })) held += 1;
		else { attempts += 1; held = 0; }
	}
	return held >= maxHeld || (attempts > 0 && !emptyHanded(input));
}
