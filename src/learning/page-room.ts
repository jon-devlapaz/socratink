import { lineOnPage } from './page-goals.ts';
import type { StepInput, StepState } from './step.ts';

type Sent = StepState['submissions'][number];

/** The goal a chat works toward, from the learner's own page: the first message whose reply completed, and the page line
 * stored with it. A goal message that failed or that Cancel stopped was taken back, so it never names the room.
 * Line breaks and control characters become a space: the room, its question, the tutor note and the grader prompt all take
 * the goal from here, so it cannot start a line of its own there and pass for the key. The message itself stays as sent. */
export function goalMessage(state: { submissions: StepState['submissions'] }): { goal: string; line: string } | undefined {
	const first = state.submissions.find(({ outcome }) => outcome === 'completed');
	return first?.text !== undefined && first.goalLine ? { goal: goalWords(first.text), line: first.goalLine } : undefined;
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

/** The chat works toward a goal from the learner's page, and no reply has asked its explain question yet. */
export function beforeExplain(state: StepState): boolean {
	return goalMessage(state) !== undefined && !state.submissions.some(({ step, outcome }) => step?.kind === 'room-ask' && outcome === 'completed');
}

/** Whether the reply to this message ends on the goal's explain question. A page chat asks it at once, under the reply to the goal itself
 * (Jon, 2027-01-01: the first try shows what the learner knows). This covers a chat from before that, whose explain question is still to come,
 * and a goal whose reply failed: any message but a card press, which chooses how the last reply goes on, brings it. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	return !(input.cardHelp || input.seeIt || input.tryOnceMore) && beforeExplain(state);
}
