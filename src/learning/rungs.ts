import { helpedFor } from './help.ts';
import { latestJudgments, spacedClearMs, type Check } from './skill-map.ts';

/** How far up the spaced-check ladder each room got, counted from stored checks. Read-only: nothing here
 * sets a due date. It counts the rung that check-schedule.ts climbs under `fair` (1 = next check a day on, 2 = a week,
 * 3 = a month) under two rules side by side, so `pnpm north-star` shows how often a rung is lost:
 *
 * - `now`, the rule check-schedule.ts used until 2026-12-07 (kept to show what it lost): any right unaided
 *   answer at least 12 hours after the last counted one climbs, placement answers and bare card picks
 *   included, and any miss or help resets, even minutes after a climb in the same sitting.
 * - `fair`, the rule check-schedule.ts uses (repetition ladder slice 2): placement answers and bare card
 *   picks neither climb nor reset, and once a rung climbs in a sitting, later answers in that sitting do not move it.
 *
 * Counts only, never learner text. */
export type Rule = 'now' | 'fair';

export type RoomRungs = {
	/** The rung the room stands on after its last answer. */
	rung: number;
	/** The highest rung the room ever reached. */
	top: number;
	climbs: number;
	resets: number;
	/** Resets that came in the same sitting as a climb, after it: the rung was earned and lost within hours. */
	resetsAfterClimb: number;
};

type Answer = Pick<Check, 'at' | 'result' | 'aided' | 'seenHelp' | 'kind' | 'response' | 'reasoned'>;

const ownHelp = (answer: Answer) => helpedFor('schedule', answer);
/** An answer that can be a rep: the learner's own words, not a placement question or a bare card pick. */
const canBeRep = (answer: Answer) => answer.kind !== 'placement' && (answer.response === 'free' || answer.reasoned === true);

/** `helped` is the one verdict on help (`helpInForce` in skill-map.ts) where the caller has the map's checks; alone, an answer's own help. */
export function roomRungs<A extends Answer>(answers: readonly A[], rule: Rule, helped: (answer: A) => boolean = ownHelp): RoomRungs {
	const inOrder = [...answers].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	const count: RoomRungs = { rung: 0, top: 0, climbs: 0, resets: 0, resetsAfterClimb: 0 };
	let climbedAt: number | undefined;
	for (const answer of inOrder) {
		const time = Date.parse(answer.at);
		const sittingOfClimb = climbedAt !== undefined && time - climbedAt < spacedClearMs;
		if (rule === 'fair' && (!canBeRep(answer) || sittingOfClimb)) continue;
		if (answer.result !== 'correct' || helped(answer)) {
			if (count.rung > 0) {
				count.resets += 1;
				if (sittingOfClimb) count.resetsAfterClimb += 1;
			}
			count.rung = 0;
			climbedAt = undefined;
		} else if (!sittingOfClimb) {
			count.rung += 1;
			count.climbs += 1;
			count.top = Math.max(count.top, count.rung);
			climbedAt = time;
		}
	}
	return count;
}

export type LadderCount = {
	/** Rooms with at least one helped answer: the ideas the tutor taught. */
	rooms: number;
	/** Of those, rooms that ever reached rung 1 (a day), rung 2 (a week), and rung 3 or more (a month). */
	day: number;
	week: number;
	month: number;
	climbs: number;
	resets: number;
	resetsAfterClimb: number;
};

/** `checks` are every stored check of one map. A later judgment of the same submission and room replaces the earlier one, as on the map.
 * Stored rows from several conversations have no shared turn order, so this count reads each answer's own help only; the
 * schedule on the map also reads help that still holds from an earlier answer (`helpInForce`). */
export function ladder(checks: readonly Check[], rule: Rule): LadderCount {
	const byRoom = new Map<string, Check[]>();
	for (const check of latestJudgments(checks)) byRoom.set(check.roomId, [...(byRoom.get(check.roomId) ?? []), check]);
	const count: LadderCount = { rooms: 0, day: 0, week: 0, month: 0, climbs: 0, resets: 0, resetsAfterClimb: 0 };
	for (const answers of byRoom.values()) {
		if (!answers.some(ownHelp)) continue;
		const room = roomRungs(answers, rule);
		count.rooms += 1;
		if (room.top >= 1) count.day += 1;
		if (room.top >= 2) count.week += 1;
		if (room.top >= 3) count.month += 1;
		count.climbs += room.climbs;
		count.resets += room.resets;
		count.resetsAfterClimb += room.resetsAfterClimb;
	}
	return count;
}
