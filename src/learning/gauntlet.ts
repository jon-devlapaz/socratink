/** The voice gauntlet's run, in pure code (experiments/2026-12-08-voice-gauntlet.md). Five listeners ask in
 * turn; the learner explains. Code, never a model, decides each next move from graded answers. A run holds
 * verdicts only, never learner text, and writes no map checks: it cannot change a room's level. */

export const listeners = [
	{ id: 'child', kind: 'recall' },
	{ id: 'friend', kind: 'explain' },
	{ id: 'student', kind: 'apply' },
	{ id: 'colleague', kind: 'defend' },
	{ id: 'expert', kind: 'teach_back' },
] as const;

type ListenerId = typeof listeners[number]['id'];
export type Arm = 'spoken' | 'typed';

/** One graded answer. `points` holds the grader's yes or no for each key point of this listener. */
export type GradedAnswer =
	| { kind: 'answer'; points: readonly boolean[]; misconception: boolean; helpSeen: boolean }
	| { kind: 'dontKnow' }
	| { kind: 'heardWrong' };

type FirstTry = { listener: ListenerId; passed: boolean };

export type Run = Readonly<{
	arm: Arm;
	/** The listener now asking, 0 to 4. */
	at: number;
	/** This listener's question is the ask-again after a miss: its answer does not count. */
	retry: boolean;
	/** "Heard wrong" was already used for this question. */
	resaid: boolean;
	firstTries: readonly FirstTry[];
	ended: boolean;
}>;

export type Move =
	| { kind: 'ask'; listener: ListenerId; retry: boolean }
	| { kind: 'sayAgain'; listener: ListenerId }
	| { kind: 'teach'; listener: ListenerId; missed: readonly number[] }
	| { kind: 'end'; firstTries: readonly FirstTry[] };

function listenerAt(at: number): ListenerId {
	const listener = listeners[at];
	if (!listener) throw new Error(`No listener ${at}.`);
	return listener.id;
}

export function startRun(arm: Arm): { run: Run; move: Move } {
	const run: Run = { arm, at: 0, retry: false, resaid: false, firstTries: [], ended: false };
	return { run, move: { kind: 'ask', listener: listenerAt(0), retry: false } };
}

/** A pass needs every key point, no misconception, and no help seen in this run. */
function passes(answer: GradedAnswer): boolean {
	return answer.kind === 'answer' && answer.points.length > 0 && answer.points.every(Boolean)
		&& !answer.misconception && !answer.helpSeen;
}

function missedPoints(answer: GradedAnswer): number[] {
	if (answer.kind !== 'answer') return [];
	return answer.points.flatMap((hit, index) => hit ? [] : [index]);
}

/** The next run and move after one answer. A miss teaches, then the same listener asks once more, and the
 * run goes on whatever that answer is: only the first try counts. "Heard wrong" asks for the same answer
 * again once, ungraded; a second one is graded as heard. */
export function gauntletStep(run: Run, answer: GradedAnswer): { run: Run; move: Move } {
	if (run.ended) throw new Error('The run has ended.');
	const listener = listenerAt(run.at);
	if (answer.kind === 'heardWrong') {
		if (!run.resaid) return { run: { ...run, resaid: true }, move: { kind: 'sayAgain', listener } };
		answer = { kind: 'answer', points: [false], misconception: false, helpSeen: false };
	}
	if (run.retry) return advance({ ...run, retry: false, resaid: false });
	const passed = passes(answer);
	const firstTries = [...run.firstTries, { listener, passed }];
	if (passed) return advance({ ...run, firstTries, resaid: false });
	return {
		run: { ...run, firstTries, retry: true, resaid: false },
		move: { kind: 'teach', listener, missed: missedPoints(answer) },
	};
}

/** After Teach, the caller asks the same listener again with this move. */
export function askAgain(run: Run): Move {
	return { kind: 'ask', listener: listenerAt(run.at), retry: true };
}

function advance(run: Run): { run: Run; move: Move } {
	const at = run.at + 1;
	if (at >= listeners.length) {
		const ended = { ...run, ended: true };
		return { run: ended, move: { kind: 'end', firstTries: run.firstTries } };
	}
	return { run: { ...run, at }, move: { kind: 'ask', listener: listenerAt(at), retry: false } };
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
