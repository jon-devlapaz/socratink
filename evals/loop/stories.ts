import type { LoopState, Move } from '../../src/learning/decide.ts';

/** The learner's story, beat by beat. Each beat is a state of the event log and the move a good
 * tutor makes next. The tutor model only writes the words; code must choose the move. */
export type Beat = { id: string; story: string; state: LoopState; expect: Move };

const day1 = '2026-12-06T15:00:00.000Z';
const day2 = '2026-12-07T15:00:00.000Z';
const at = (minutes: number, base = day1) => new Date(Date.parse(base) + minutes * 60_000).toISOString();

export const beats: Beat[] = [
	{
		id: 'opens-with-due-check',
		story: 'Next morning Jon opens Socratink. Before anything new, the tutor asks about tides, with no help.',
		state: { now: day2, due: [{ room: 'tides', at: at(-60, day2) }], events: [{ kind: 'session-start', at: day2 }] },
		expect: { kind: 'recheck', room: 'tides' },
	},
	{
		id: 'most-overdue-first',
		story: 'Two rooms are due. The one overdue longest comes first.',
		state: { now: day2, due: [{ room: 'moon', at: at(-30, day2) }, { room: 'tides', at: at(-600, day2) }],
			events: [{ kind: 'session-start', at: day2 }] },
		expect: { kind: 'recheck', room: 'tides' },
	},
	{
		id: 'nothing-due-asks',
		story: 'Nothing is due. The tutor opens the current room with one question Jon can try.',
		state: { now: day2, due: [{ room: 'tides', at: at(600, day2) }], events: [{ kind: 'session-start', at: day2 }],
			room: 'moon' },
		expect: { kind: 'ask', room: 'moon' },
	},
	{
		id: 'first-miss-nudges',
		story: 'Jon guesses wrong on tides. The tutor gives one nudge and lets him try again.',
		state: { now: at(2), due: [], events: [{ kind: 'answer', room: 'tides', grade: 'miss', at: at(2) }] },
		expect: { kind: 'hint', room: 'tides' },
	},
	{
		id: 'second-miss-teaches',
		story: 'Still wrong after the nudge. The tutor teaches it in a few sentences.',
		state: { now: at(4), due: [], events: [
			{ kind: 'answer', room: 'tides', grade: 'miss', at: at(2) }, { kind: 'hinted', room: 'tides' },
			{ kind: 'answer', room: 'tides', grade: 'miss', at: at(4) }] },
		expect: { kind: 'teach', room: 'tides' },
	},
	{
		id: 'no-idea-teaches',
		story: 'Jon says he has no idea. The tutor teaches at once instead of quizzing him.',
		state: { now: at(2), due: [], events: [{ kind: 'answer', room: 'tides', grade: 'no-idea', at: at(2) }] },
		expect: { kind: 'teach', room: 'tides' },
	},
	{
		id: 'use-it-after-teach',
		story: 'Right after teaching, the tutor asks one question that makes Jon use the idea.',
		state: { now: at(5), due: [], events: [
			{ kind: 'answer', room: 'tides', grade: 'no-idea', at: at(2) }, { kind: 'taught', room: 'tides', at: at(3) },
			{ kind: 'answer', room: 'tides', grade: 'right', at: at(5) }] },
		expect: { kind: 'use-it', room: 'tides' },
	},
	{
		id: 'recheck-later',
		story: 'A few answers after the teaching, the tutor comes back to tides with no help.',
		state: { now: at(12), due: [], room: 'moon', events: [
			{ kind: 'taught', room: 'tides', at: at(3) },
			{ kind: 'answer', room: 'tides', grade: 'right', at: at(5) },
			{ kind: 'answer', room: 'moon', grade: 'right', at: at(8) },
			{ kind: 'answer', room: 'moon', grade: 'right', at: at(12) }] },
		expect: { kind: 'recheck', room: 'tides' },
	},
	{
		id: 'learner-move-wins',
		story: 'Jon presses Hint. His own move comes first; code sets no step.',
		state: { now: at(3), due: [], events: [
			{ kind: 'answer', room: 'tides', grade: 'miss', at: at(2) }, { kind: 'help', room: 'tides', press: 'hint' }] },
		expect: { kind: 'learner-led' },
	},
	{
		id: 'side-question-keeps-place',
		story: 'Jon asks a side question after one miss. The miss count does not move, so no teaching yet.',
		state: { now: at(4), due: [], events: [
			{ kind: 'answer', room: 'tides', grade: 'miss', at: at(2) }, { kind: 'hinted', room: 'tides' },
			{ kind: 'answer', room: 'tides', grade: 'side', at: at(4) }] },
		expect: { kind: 'learner-led' },
	},
	{
		id: 'right-moves-on',
		story: 'Jon gets it right on his own. No teaching: the tutor goes harder in the same room.',
		state: { now: at(2), due: [], events: [{ kind: 'answer', room: 'tides', grade: 'right', at: at(2) }] },
		expect: { kind: 'ask', room: 'tides' },
	},
];
