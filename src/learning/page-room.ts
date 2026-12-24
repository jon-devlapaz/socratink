import type { StepInput, StepState } from './step.ts';

/** The goal a chat works toward, from the learner's own page: the first message whose reply completed, and the page line
 * stored with it. A goal message that failed or that Cancel stopped was taken back, so it never names the room. */
export function goalMessage(state: { submissions: StepState['submissions'] }): { goal: string; line: string } | undefined {
	const first = state.submissions.find(({ outcome }) => outcome === 'completed');
	return first?.text !== undefined && first.goalLine ? { goal: first.text.trim(), line: first.goalLine } : undefined;
}

/** Whether the reply to this message ends on the goal's explain question: once, on the first message the learner writes
 * after two replies. A card press chooses how the last reply goes on, so the question waits for the next message. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	if (input.cardHelp || input.seeIt || input.tryOnceMore || !goalMessage(state)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	return completed.length >= 2 && !completed.some(({ step }) => step?.kind === 'room-ask');
}
