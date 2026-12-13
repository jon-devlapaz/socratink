import { helpedFor } from './help.ts';
import { latestJudgments, type Check } from './skill-map.ts';

/** The north star as a count over one map's stored checks: of the rooms where the learner
 * got help, how many did they later get right with no help. Outcomes only, never learner text. */
export type TaughtThenRight = {
	/** Rooms with at least one helped answer. */
	helped: number;
	/** Helped rooms with an unhelped correct answer afterwards, before `laterAfterMs` had passed. */
	rightSameSitting: number;
	/** Helped rooms the learner tried again unhelped once `laterAfterMs` had passed. */
	triedLater: number;
	/** Of those, rooms where the first such try was correct. */
	rightLater: number;
};

const twelveHours = 12 * 60 * 60 * 1000;

/** Whose view of help counts: `graded`, the stored `aided` (the grader's judgment plus the tutor's marks),
 * or `seen`, code's own (seen-help.ts), falling back to `aided` on checks stored before it existed. */
export type HelpView = 'graded' | 'seen';

// The seen audit compares raw signals, independent of helpOf. Older checks lack seenHelp.
const helpedIn = (view: HelpView) => (check: Check): boolean => view === 'seen'
	? check.seenHelp ?? check.aided
	: helpedFor('northStarGraded', check);

/** An answer that can count as the learner's own: no help, not a diagnostic, and not a bare card pick. */
function unhelped(check: Check, helped: (check: Check) => boolean): boolean {
	return !helped(check) && check.kind !== 'placement' && (check.response === 'free' || check.reasoned === true);
}

/** `checks` are every stored check of one map, its practice conversations included. A later
 * judgment of the same submission and room replaces the earlier one, as on the map. */
export function taughtThenRight(checks: readonly Check[], laterAfterMs = twelveHours, view: HelpView = 'graded'): TaughtThenRight {
	const helped = helpedIn(view);
	const byRoom = new Map<string, Check[]>();
	for (const check of latestJudgments(checks)) byRoom.set(check.roomId, [...(byRoom.get(check.roomId) ?? []), check]);
	const count: TaughtThenRight = { helped: 0, rightSameSitting: 0, triedLater: 0, rightLater: 0 };
	for (const room of byRoom.values()) {
		const ordered = room.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
		const help = ordered.find(helped);
		if (!help) continue;
		count.helped += 1;
		const helpedAt = Date.parse(help.at);
		const own = ordered.filter((check) => unhelped(check, helped) && Date.parse(check.at) > helpedAt);
		const isLater = (check: Check) => Date.parse(check.at) - helpedAt >= laterAfterMs;
		if (own.some((check) => !isLater(check) && check.result === 'correct')) count.rightSameSitting += 1;
		const firstLater = own.find(isLater);
		if (!firstLater) continue;
		count.triedLater += 1;
		if (firstLater.result === 'correct') count.rightLater += 1;
	}
	return count;
}
