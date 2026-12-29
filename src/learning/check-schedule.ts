import { roomRungs } from './rungs.ts';
import type { Check } from './skill-map.ts';

/** When a room should next be checked without help, set by code from stored answers, never by a model.
 * Each spaced right answer on the learner's own widens the gap: a day, a week, then a month, because the
 * best gap grows with how long the idea should last (Cepeda et al. 2008). A miss, or help the grader or
 * code saw, starts again at a day. The rung is the fair rule in rungs.ts: the first answer that counts in
 * a sitting is the rep, so a later helped answer that sitting does not take back a rung just earned, and
 * placement answers and bare card picks neither climb nor reset. The gap runs from the last answer of any kind.
 * A room the learner was only placed in has no check to come: a spaced check goes back to what they studied,
 * and such a room still opens on its lesson or first question (room-start.ts). */

const hour = 60 * 60 * 1000;
/** A room the learner kept has its first check a day after the press, also when they answered long before it. */
export const firstCheckAt = (kept: string): string => new Date(Date.parse(kept) + 24 * hour).toISOString();
const gaps = [24 * hour, 24 * hour, 7 * 24 * hour, 30 * 24 * hour];

type Answer = Pick<Check, 'at' | 'result' | 'aided' | 'seenHelp' | 'kind' | 'response' | 'reasoned'>;

export function nextCheckAt<A extends Answer>(answers: readonly A[], helped?: (answer: A) => boolean): string | undefined {
	const last = answers.map((answer) => Date.parse(answer.at)).sort((a, b) => a - b).at(-1);
	if (last === undefined || answers.every((answer) => answer.kind === 'placement')) return undefined;
	const { rung } = roomRungs(answers, 'fair', helped);
	return new Date(last + gaps[Math.min(rung, gaps.length - 1)]!).toISOString();
}
