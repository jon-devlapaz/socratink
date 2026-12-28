import { writtenDue, type Mark } from '../../learning/step.ts';
import type { Check } from '../../learning/skill-map.ts';
import type { Snapshot } from './contract.ts';

/** The longest a reply to a later check waits for its mark. The slowest of 45 took over 4 s (experiments/2026-12-16-grade-first.md). */
const markAheadMs = 8_000;

/** How the wait for a mark ended. `none`: no mark was stored. `late`: it was not stored in time. `failed`: it could not be read back. */
export type MarkAhead = { status: 'marked' | 'none' | 'late' | 'failed'; ms: number };

const sameWords = (one: string, other: string) => one.replace(/\s+/gu, ' ').trim() === other.replace(/\s+/gu, ' ').trim();

/** The stored mark of the later check that the running message answers. The first answer sent is the one that counts, so a message sent
 * again after a reply that failed or was stopped has that mark only when its words are the same. */
export function storedMark(state: Snapshot, checks: readonly Check[]): Mark | undefined {
	const pending = state.submissions.find((entry) => !entry.outcome);
	const due = writtenDue(pending?.step);
	const check = due && checks.find((entry) => entry.roomId === due.roomId && entry.later === due.later && entry.kind !== 'placement');
	const answer = check && state.submissions.find((entry) => entry.id === check.submissionId);
	if (!check || !answer || !sameWords(answer.text, pending!.text)) return undefined;
	return { result: check.result, ...(check.misconception ? { misconception: check.misconception } : {}), ...(check.dontKnow ? { dontKnow: true } : {}) };
}

/** Waits for `marking`, which stores the mark, and reads the stored one back. A written later check gets one verdict: the row in the
 * database, which the map shows and the tutor explains. A mark that was not stored in time is never told. */
export async function waitForMark(marking: Promise<void>, read: () => Promise<Mark | undefined>, limitMs = markAheadMs): Promise<{ mark?: Mark; ahead: MarkAhead }> {
	const started = Date.now();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<'late'>((resolve) => { timer = setTimeout(resolve, limitMs, 'late'); });
	const ended = await Promise.race([marking.then(read).catch(() => 'failed' as const), late]).finally(() => clearTimeout(timer));
	const ms = Date.now() - started;
	return typeof ended === 'string' ? { ahead: { status: ended, ms } } : { ...(ended ? { mark: ended } : {}), ahead: { status: ended ? 'marked' : 'none', ms } };
}
