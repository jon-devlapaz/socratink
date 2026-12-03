import type { Check } from './skill-map.ts';

/** When a room should next be checked without help, set by code from stored answers, never by a model.
 * Each spaced right answer on the learner's own widens the gap: a day, a week, then a month, because the
 * best gap grows with how long the idea should last (Cepeda et al. 2008). A miss, or help the grader or
 * code saw, starts again at a day. Two right answers in one sitting count once, as clearing does. */

const hour = 60 * 60 * 1000;
const gaps = [24 * hour, 24 * hour, 7 * 24 * hour, 30 * 24 * hour];
const sameSittingMs = 12 * hour;

type Answer = Pick<Check, 'at' | 'result' | 'aided' | 'seenHelp'>;

export function nextCheckAt(answers: readonly Answer[]): string | undefined {
	const inOrder = [...answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	let held = 0;
	let counted: number | undefined;
	for (const answer of inOrder) {
		const time = Date.parse(answer.at);
		if (answer.result !== 'correct' || answer.aided || answer.seenHelp) {
			held = 0;
			counted = undefined;
		} else if (counted === undefined || time - counted >= sameSittingMs) {
			held += 1;
			counted = time;
		}
	}
	const last = inOrder.at(-1);
	return last && new Date(Date.parse(last.at) + gaps[Math.min(held, gaps.length - 1)]!).toISOString();
}
