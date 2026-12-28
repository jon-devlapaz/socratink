import type { Mark } from '../../learning/step.ts';
import type { Grade } from '../../learning/skill-map-grader.ts';

/** The longest a reply to a later check waits for its mark. The slowest of 45 took over 4 s (experiments/2026-12-16-grade-first.md). */
const markAheadMs = 8_000;

/** How the wait for a mark ended: `marked`; `none` (the marker found no answer in the message); `failed`; or `late`. */
export type MarkAhead = { status: 'marked' | 'none' | 'failed' | 'late'; ms: number };

/** A written later check gets one verdict. Its answer is marked before the tutor's reply, the reply is told that mark, and the
 * same mark is stored after it. Two calls that each judged the answer could tell a learner that it holds while the map says
 * partly there. The marks live in this process only: a turn started again elsewhere is marked again before its new reply. */
export function marksAhead(limitMs = markAheadMs) {
	const grades = new Map<string, { made: Promise<Grade | 'failed' | undefined>; ahead?: MarkAhead }>();
	return {
		/** The mark, when it is ready in time. A tool round or a provider retry asks again and gets the same one. */
		async markFor(key: string, make: () => Promise<Grade | undefined>): Promise<Mark | undefined> {
			const started = Date.now();
			let entry = grades.get(key);
			if (!entry) {
				entry = { made: make().catch(() => 'failed' as const) };
				grades.set(key, entry);
			}
			let timer: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<'late'>((resolve) => { timer = setTimeout(resolve, limitMs, 'late'); });
			// The first wait decides for the whole turn, so no later request of it is told a mark that an earlier one was not.
			const read = await Promise.race([entry.made, late]).finally(() => clearTimeout(timer));
			const check = typeof read === 'object' && read.ok && 'check' in read ? read.check : undefined;
			entry.ahead ??= { status: typeof read === 'string' ? read : check ? 'marked' : read && !read.ok ? 'failed' : 'none', ms: Date.now() - started };
			if (entry.ahead.status !== 'marked') return undefined;
			return check && { result: check.result, ...(check.misconception ? { misconception: check.misconception } : {}), ...(check.dontKnow ? { dontKnow: true } : {}) };
		},
		/** The grade made for this turn, for the pass that stores it. */
		take(key: string) {
			const entry = grades.get(key);
			grades.delete(key);
			return entry;
		},
	};
}
