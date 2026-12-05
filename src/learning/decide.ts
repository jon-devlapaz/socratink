/** Code chooses the tutor's next move from the event log and the map; the tutor model only writes the words.
 * Built beat by beat against evals/loop/stories.ts. Done: the learner's own move wins, a re-check comes due
 * three learner answers after teaching (as nextStep in step.ts), and a session opens with the most overdue
 * room's unaided check. Still red: the miss ladder (slice 2). */

type Grade = 'right' | 'miss' | 'no-idea' | 'side';
type LoopEvent =
	| { kind: 'session-start'; at: string }
	| { kind: 'answer'; room: string; grade: Grade; at: string }
	| { kind: 'help'; room: string; press: 'hint' | 'just-tell-me' | 'try-once-more' }
	| { kind: 'hinted'; room: string }
	| { kind: 'taught'; room: string; at: string };
export type LoopState = { now: string; due: readonly { room: string; at: string }[]; events: readonly LoopEvent[]; room?: string };
export type Move =
	| { kind: 'ask' | 'hint' | 'teach' | 'use-it' | 'recheck'; room: string }
	| { kind: 'learner-led' };

const recheckAfter = 3;

export function decide(state: LoopState): Move {
	const last = state.events.at(-1);
	// Recalling it is what makes it last, so a check that is due comes before anything new (Cepeda et al. 2008).
	if (last?.kind === 'session-start') {
		const now = Date.parse(state.now);
		const overdue = state.due.filter((check) => Date.parse(check.at) <= now).sort((a, b) => Date.parse(a.at) - Date.parse(b.at))[0];
		if (overdue) return { kind: 'recheck', room: overdue.room };
	}
	if (last?.kind === 'help') return { kind: 'learner-led' };
	const taughtAt = state.events.findLastIndex((event) => event.kind === 'taught');
	if (taughtAt >= 0) {
		const taught = state.events[taughtAt] as Extract<LoopEvent, { kind: 'taught' }>;
		const answersSince = state.events.slice(taughtAt + 1).filter((event) => event.kind === 'answer').length;
		if (answersSince >= recheckAfter) return { kind: 'recheck', room: taught.room };
	}
	const room = state.room ?? [...state.events].reverse().find((event) => 'room' in event)?.room ?? '';
	return { kind: 'ask', room: (room as string) };
}
