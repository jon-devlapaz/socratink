import type { Mark } from '../../learning/step.ts';
import type { Grade } from '../../learning/skill-map-grader.ts';

/** The longest a reply to a later check waits for its mark. The slowest of 45 took over 4 s (experiments/2026-12-16-grade-first.md). */
const markAheadMs = 8_000;

const maxKept = 500;

/** How the wait for a mark ended: `marked`; `none` (the marker found no answer in the message); `failed`; or `late`. */
export type MarkAhead = { status: 'marked' | 'none' | 'failed' | 'late'; ms: number };

/** A written later check gets one verdict. Its answer is marked before the tutor's reply, the reply is told that mark, and the
 * same mark is stored after it. Two calls that each judged the answer could tell a learner that it holds while the map says
 * partly there.
 * A mark is kept until it is stored, so a catch-up after a failed save stores the mark the learner was told. The marks live in this
 * process only: a turn started again elsewhere is marked again before its new reply. */
export function marksAhead(limitMs = markAheadMs) {
	type Turn = { made: Promise<Grade | 'failed' | undefined>; told: Promise<Mark | undefined>; ahead?: MarkAhead };
	const turns = new Map<string, Turn>();
	/** The mark, when it is ready in time. The first wait decides for the whole turn: a tool round or a provider retry never waits
	 * again, and is never told a mark that an earlier request of the turn was not. */
	async function wait(turn: Turn): Promise<Mark | undefined> {
		const started = Date.now();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<'late'>((resolve) => { timer = setTimeout(resolve, limitMs, 'late'); });
		const read = await Promise.race([turn.made, late]).finally(() => clearTimeout(timer));
		const check = typeof read === 'object' && read.ok && 'check' in read ? read.check : undefined;
		turn.ahead = { status: typeof read === 'string' ? read : check ? 'marked' : read && !read.ok ? 'failed' : 'none', ms: Date.now() - started };
		return check && { result: check.result, ...(check.misconception ? { misconception: check.misconception } : {}), ...(check.dontKnow ? { dontKnow: true } : {}) };
	}
	return {
		markFor(key: string, make: () => Promise<Grade | undefined>): Promise<Mark | undefined> {
			const known = turns.get(key);
			if (known) return known.told;
			const turn: Turn = { made: make().catch(() => 'failed' as const), told: Promise.resolve(undefined) };
			turn.told = wait(turn);
			turns.set(key, turn);
			// A mark that can never be stored must not stay for good.
			if (turns.size > maxKept) turns.delete(turns.keys().next().value!);
			return turn.told;
		},
		get: (key: string) => turns.get(key),
		drop: (key: string) => { turns.delete(key); },
	};
}
