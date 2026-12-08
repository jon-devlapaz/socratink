/** The voice gauntlet's run, in pure code (experiments/2026-12-08-voice-gauntlet.md, Amendment 1). Five
 * listeners ask in turn; the learner explains. Code, never a model, decides each next move from graded
 * answers. A run holds verdicts and times only, never learner text, and writes no map checks.
 *
 * Grind and climb: a run opens with one listener already beaten, the one passed longest ago (a later-day
 * re-check, PEDAGOGY.md rule 6), then climbs from the first listener not yet beaten. A miss gets Teach, then
 * one new question from another angle (rule 3). That answer is help (rule 5): it never beats a listener.
 * A missed returner loses its pass and the run goes on; a miss in the climb ends the run. */
import { spacedClearMs } from './skill-map.ts';

export const listeners = [
	{ id: 'child', kind: 'recall' },
	{ id: 'friend', kind: 'explain' },
	{ id: 'student', kind: 'apply' },
	{ id: 'colleague', kind: 'defend' },
	{ id: 'expert', kind: 'teach_back' },
] as const;

export type Arm = 'spoken' | 'typed';

/** When each listener was last beaten, in ms since the epoch, by listener index. A listener absent here is
 * not beaten. This is all a learner's progress: the next run is built from it. */
export type Carry = Readonly<Record<number, number>>;

/** One graded answer. `points` holds the grader's yes or no for each key point of the question asked. */
export type GradedAnswer = { points: readonly boolean[]; misconception: boolean };

type Verdict = { listener: number; returning: boolean; afterTeach: boolean; passed: boolean };

export type Run = Readonly<{
	/** Listener indexes in order: the returner first, if any, then the climb. */
	queue: readonly number[];
	/** The position in `queue` now asking. */
	at: number;
	/** The returner's index, or -1 when no listener is beaten yet. */
	returner: number;
	/** The question now asked is the new question after Teach. */
	retry: boolean;
	carry: Carry;
	verdicts: readonly Verdict[];
	ended: boolean;
}>;

export type Move =
	| { kind: 'ask'; listener: number; returning: boolean; retry: boolean }
	| { kind: 'teach'; listener: number; missed: readonly number[]; misconception: boolean }
	| { kind: 'helped'; listener: number; passed: boolean; last: boolean }
	| { kind: 'passed'; listener: number; last: boolean }
	| { kind: 'end'; verdicts: readonly Verdict[]; carry: Carry; next: number };

const beaten = (carry: Carry, index: number) => typeof carry[index] === 'number';

/** Gold (Jon 2026-12-08): all five listeners beaten, with the oldest and newest pass at least spacedClearMs
 * apart, so one sitting is never enough. A missed returner loses its pass, so gold fades until it is beaten again. */
export function isGold(carry: Carry): boolean {
	const times = listeners.map((_, index) => carry[index]);
	if (!times.every((at) => typeof at === 'number')) return false;
	return Math.max(...times) - Math.min(...times) >= spacedClearMs;
}

/** The first listener not yet beaten, where the next climb starts, or -1 when all five are beaten. */
export function nextClimb(carry: Carry): number {
	return listeners.findIndex((_, index) => !beaten(carry, index));
}

export function startRun(carry: Carry): { run: Run; move: Move } {
	const done = listeners.map((_, index) => index).filter((index) => beaten(carry, index))
		.sort((a, b) => carry[a]! - carry[b]! || a - b);
	const climb = listeners.map((_, index) => index).filter((index) => !beaten(carry, index));
	const returner = done[0] ?? -1;
	const queue = returner >= 0 ? [returner, ...climb] : climb;
	const run: Run = { queue, at: 0, returner, retry: false, carry, verdicts: [], ended: false };
	return { run, move: ask(run) };
}

function ask(run: Run): Move {
	const listener = run.queue[run.at]!;
	return { kind: 'ask', listener, returning: listener === run.returner, retry: run.retry };
}

/** A pass needs every key point and no misconception. */
function passes(answer: { points: readonly boolean[]; misconception: boolean }): boolean {
	return answer.points.length > 0 && answer.points.every(Boolean) && !answer.misconception;
}

/** The next run and move after one answer. `now` stamps a pass. */
export function gauntletStep(run: Run, answer: GradedAnswer, now: number): { run: Run; move: Move } {
	if (run.ended) throw new Error('The run has ended.');
	const listener = run.queue[run.at]!;
	const returning = listener === run.returner;
	const last = run.at + 1 >= run.queue.length;
	const passed = passes(answer);
	if (run.retry) {
		const verdicts = [...run.verdicts, { listener, returning, afterTeach: true, passed }];
		// Only a missed returner goes on to the climb; a miss in the climb ends the run after its new question.
		const goesOn = returning && !last;
		return { run: { ...run, verdicts, retry: false, ended: !goesOn },
			move: { kind: 'helped', listener, passed, last: !goesOn } };
	}
	const verdicts = [...run.verdicts, { listener, returning, afterTeach: false, passed }];
	if (passed) {
		return { run: { ...run, verdicts, carry: { ...run.carry, [listener]: now }, ended: last },
			move: { kind: 'passed', listener, last } };
	}
	const carry = { ...run.carry };
	if (returning) delete carry[listener];
	const missed = answer.points.flatMap((hit, index) => hit ? [] : [index]);
	return { run: { ...run, verdicts, carry, retry: true },
		move: { kind: 'teach', listener, missed, misconception: answer.misconception } };
}

/** The move that follows `passed`, `teach` or `helped`: the next question, or the end of the run. */
export function proceed(run: Run): { run: Run; move: Move } {
	if (run.retry) return { run, move: ask(run) };
	if (run.ended) return { run, move: { kind: 'end', verdicts: run.verdicts, carry: run.carry, next: nextClimb(run.carry) } };
	const next = { ...run, at: run.at + 1 };
	return { run: next, move: ask(next) };
}

/** The coin that puts a due room in the spoken or typed arm, so the learner never chooses. Stable for the
 * same room and day (FNV-1a over both), so a test can pin it and a reload cannot re-roll it. */
export function assignArm(roomId: string, dueDay: string): Arm {
	let hash = 0x811c9dc5;
	for (const char of `${roomId}|${dueDay}`) {
		hash ^= char.codePointAt(0)!;
		hash = Math.imul(hash, 0x01000193) >>> 0;
	}
	return hash % 2 === 0 ? 'spoken' : 'typed';
}
