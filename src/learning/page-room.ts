import { lineOnPage } from './page-goals.ts';
import type { StepInput, StepState } from './step.ts';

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
	last?: StepState['submissions'][number]; begun: boolean }): string | undefined {
	if (begun || text.trim().length > maxGoalText) return undefined;
	if (pageText !== undefined) return goalLine === undefined ? undefined : lineOnPage(pageText, goalLine);
	const lost = last?.outcome === 'aborted' || last?.outcome === 'failed';
	return lost && last.text !== undefined && squeezed(last.text) === squeezed(text) ? last.goalLine : undefined;
}

/** Whether the reply to this message ends on the goal's explain question: once, on the first message the learner writes
 * after two replies. A card press chooses how the last reply goes on, so the question waits for the next message. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	if (input.cardHelp || input.seeIt || input.tryOnceMore || !goalMessage(state)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	return completed.length >= 2 && !completed.some(({ step }) => step?.kind === 'room-ask');
}
