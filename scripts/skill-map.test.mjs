import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveMap, drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { pageMap } from './page-room-fixture.mjs';

const rooms = [
	{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
	{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
	{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
	{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
];
const doors = [
	{ from: 'base-case', to: 'recursive-step' },
	{ from: 'call-stack', to: 'recursive-step' },
	{ from: 'recursive-step', to: 'write-recursion' },
];
const input = { goal: 'Write recursive functions', rooms, doors };

function map(overrides = {}) {
	const result = drawMap({ ...input, ...overrides });
	assert.equal(result.ok, true, JSON.stringify(result.problems));
	return result.value;
}

let submission = 0;
/** A stored check as recordCheck returns it; every field is the tutor's judgment except turn. */
function check(roomId, turn, fields = {}) {
	submission += 1;
	return { roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free',
		submissionId: `submission-${submission}`, callId: `call-${submission}`, early: false, turn, at: new Date(Date.UTC(2026, 10, 29, turn * 24)).toISOString(), ...fields };
}

const room = (state, id) => state.rooms.find((candidate) => candidate.id === id);
const level = (checks, reveals = [], id = 'base-case') => room(deriveMap(map(), checks, reveals), id).level;

describe('drawMap', () => {
	it('accepts a valid map as version 1 with the default target level 4', () => {
		const drawn = map();
		assert.equal(drawn.version, 1);
		assert.equal(drawn.targetLevel, 4);
	});

	for (const [name, overrides, problem] of [
		['a cycle', { doors: [...doors, { from: 'recursive-step', to: 'call-stack' }] }, /cycle/],
		['a dangling door', { doors: [...doors, { from: 'tail-calls', to: 'recursive-step' }] }, /"tail-calls", which is not a room/],
		['a duplicate id', { rooms: [...rooms, { ...rooms[0], title: 'Again' }] }, /used twice/],
		['zero goal rooms', { rooms: rooms.map(({ goal, ...rest }) => rest) }, /exactly one goal room; it has 0/],
		['two goal rooms', { rooms: rooms.map((r) => r.id === 'base-case' ? { ...r, goal: true } : r) }, /exactly one goal room; it has 2/],
		['an unreachable goal', { doors: doors.slice(0, 2) }, /"recursive-step" has no path of doors to the goal/],
		['a room that requires itself', { doors: [...doors, { from: 'base-case', to: 'base-case' }] }, /cannot require itself/],
		['fewer than four rooms', { rooms: rooms.slice(1) }, /rooms/],
		['a bad room id', { rooms: [{ ...rooms[0], id: 'Base Case' }, ...rooms.slice(1)] }, /rooms\.0\.id/],
	]) {
		it(`rejects ${name} with a reason the tutor can act on`, () => {
			const result = drawMap({ ...input, ...overrides });
			assert.equal(result.ok, false);
			assert.match(result.problems.join('\n'), problem);
		});
	}

	it('a re-draw bumps the version, keeps surviving ids, and may only replace rooms the old map had', () => {
		const first = map();
		const split = [
			{ id: 'stack-frames', title: 'Stack frames', canDo: 'Say what one call keeps', replaces: ['call-stack'] },
			{ id: 'unwinding', title: 'Unwinding', canDo: 'Trace returns back up the stack', replaces: ['call-stack'] },
		];
		const second = drawMap({ ...input, reason: 'Split the call stack in two',
			rooms: [rooms[0], ...split, rooms[2], rooms[3]],
			doors: [doors[0], { from: 'stack-frames', to: 'unwinding' }, { from: 'unwinding', to: 'recursive-step' }, doors[2]],
		}, first);
		assert.equal(second.ok, true, JSON.stringify(second.problems));
		assert.equal(second.value.version, 2);
		assert.deepEqual(second.value.rooms.map((r) => r.id),
			['base-case', 'stack-frames', 'unwinding', 'recursive-step', 'write-recursion']);
		const retried = drawMap({ ...input, reason: 'Split the call stack in two',
			rooms: [rooms[0], ...split, rooms[2], rooms[3]],
			doors: [doors[0], { from: 'stack-frames', to: 'unwinding' }, { from: 'unwinding', to: 'recursive-step' }, doors[2]],
		}, second.value);
		assert.deepEqual(retried, { ok: true, value: second.value }, 'a retried re-draw returns the map it already made');
		const bad = drawMap({ ...input, rooms: [{ ...rooms[0], replaces: ['never-existed'] }, ...rooms.slice(1)] }, first);
		assert.match(bad.problems.join('\n'), /replaces "never-existed", which is not in the previous map/);
	});
});

describe('recordCheck', () => {
	const context = { map: map(), checks: [], reveals: [], submissionId: 's-1', callId: 'call-1', turn: 5, at: '2026-11-29T00:05:00.000Z' };
	const judged = { roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' };

	it('stamps the submission, turn and time from the server', () => {
		const result = recordCheck(judged, context);
		assert.deepEqual(result.value, { ...judged, submissionId: 's-1', callId: 'call-1', turn: 5, at: '2026-11-29T00:05:00.000Z', early: false });
	});

	it('stamps a check on a room that is not open yet as early', () => {
		assert.equal(recordCheck({ ...judged, roomId: 'recursive-step' }, context).value.early, true);
		assert.equal(recordCheck(judged, context).value.early, false);
	});

	for (const field of ['turn', 'at', 'submissionId', 'callId', 'early']) {
		it(`rejects a tool input that sends ${field}`, () => {
			assert.equal(recordCheck({ ...judged, [field]: field === 'turn' ? 99 : 'x' }, context).ok, false);
		});
	}

	for (const [name, fields, problem] of [
		['an unknown room', { roomId: 'tail-calls' }, /"tail-calls" is not a room/],
		['reasoned on a free answer', { reasoned: true }, /reasoned applies only to a card/],
		['a misconception on a correct answer', { misconception: 'Thinks every loop is recursion' }, /no misconception/],
	]) {
		it(`rejects ${name}`, () => {
			const result = recordCheck({ ...judged, ...fields }, context);
			assert.equal(result.ok, false);
			assert.match(result.problems.join('\n'), problem);
		});
	}

	it('marks an answer aided when help on that room came in the asking or answering turn, whatever the input says', () => {
		for (const turn of [4, 5]) {
			const result = recordCheck(judged, { ...context, reveals: [{ roomId: 'base-case', turn }] });
			assert.equal(result.value.aided, true, `reveal at turn ${turn}`);
			assert.equal(result.value.unprompted, false);
		}
		assert.equal(recordCheck(judged, { ...context, reveals: [{ roomId: 'call-stack', turn: 5 }] }).value.aided, false);
	});

	it('an answer within a few turns of an aided answer on the same room is never unprompted', () => {
		const hinted = check('base-case', 3, { aided: true, unprompted: false });
		assert.equal(recordCheck(judged, { ...context, checks: [hinted] }).value.unprompted, false);
		assert.equal(recordCheck(judged, { ...context, checks: [{ ...hinted, roomId: 'call-stack' }] }).value.unprompted, true);
		assert.equal(recordCheck(judged, { ...context, checks: [{ ...hinted, turn: 1 }] }).value.unprompted, true);
	});

	it('makes the very next answer aided when the tutor marked a reveal without naming a room', () => {
		for (const turn of [4, 5]) {
			const result = recordCheck(judged, { ...context, reveals: [{ turn }] });
			assert.deepEqual([result.value.aided, result.value.unprompted], [true, false], `reveal at turn ${turn}`);
		}
		const older = recordCheck(judged, { ...context, reveals: [{ turn: 3 }] }).value;
		assert.deepEqual([older.aided, older.unprompted], [false, true], 'help two turns back may have been on another room');
	});

	it('records "I don\'t know" only as wrong', () => {
		assert.equal(recordCheck({ ...judged, result: 'wrong', dontKnow: true }, context).value.dontKnow, true);
		assert.match(recordCheck({ ...judged, dontKnow: true }, context).problems.join('\n'), /graded wrong/);
	});

	it('stamps the grader and model when the server names them', () => {
		const by = { grader: 'grade-test', model: 'test/model' };
		assert.deepEqual(recordCheck(judged, { ...context, by }).value.by, by);
		assert.equal('by' in recordCheck(judged, context).value, false);
		assert.equal(recordCheck({ ...judged, by }, context).ok, false, 'the model cannot send it');
	});

	it('never records a card answer or an answer after recent help as unprompted', () => {
		assert.equal(recordCheck({ ...judged, response: 'card', reasoned: true }, context).value.unprompted, false);
		const recent = recordCheck(judged, { ...context, reveals: [{ roomId: 'base-case', turn: 2 }] }).value;
		assert.deepEqual([recent.aided, recent.unprompted], [false, false]);
		assert.equal(recordCheck(judged, { ...context, reveals: [{ roomId: 'base-case', turn: 1 }] }).value.unprompted, true);
	});
});

describe('deriveMap: level evidence', () => {
	it('starts every room at 0 with no checks', () => {
		assert.deepEqual(deriveMap(map(), [], []).rooms.map((r) => r.level), [0, 0, 0, 0]);
	});

	it('placement sets a starting level by result and never above 3', () => {
		assert.equal(level([check('base-case', 1, { kind: 'placement', result: 'wrong' })]), 1);
		assert.equal(level([check('base-case', 1, { kind: 'placement', result: 'partial' })]), 2);
		assert.equal(level([check('base-case', 1, { kind: 'placement' }), check('base-case', 2, { kind: 'placement' })]), 3);
	});

	it('right answers in one sitting stop at 3; a room reaches 4 and clears only on a later day, 20 hours apart', () => {
		const sitting = (minute, fields) => check('base-case', minute, { at: new Date(Date.UTC(2026, 10, 29, 9, minute)).toISOString(), ...fields });
		const oneSitting = [sitting(1), sitting(2, { kind: 'apply' }), sitting(3, { kind: 'explain' }), sitting(4, { kind: 'predict' }), sitting(5)];
		assert.equal(level(oneSitting), 3);
		assert.equal(room(deriveMap(map(), oneSitting, []), 'base-case').cleared, false);
		const nextDay = check('base-case', 6, { at: new Date(Date.UTC(2026, 10, 30, 5, 5)).toISOString() });
		assert.equal(level([...oneSitting, nextDay]), 4);
		assert.equal(room(deriveMap(map(), [...oneSitting, nextDay], []), 'base-case').cleared, true);
		const sameEvening = check('base-case', 6, { at: new Date(Date.UTC(2026, 10, 29, 21, 5)).toISOString() });
		assert.equal(level([...oneSitting, sameEvening]), 3, 'twelve hours later is not yet a later day (PEDAGOGY.md rule 6)');
		const tooSoon = check('base-case', 6, { at: new Date(Date.UTC(2026, 10, 30, 4, 59)).toISOString() });
		assert.equal(level([...oneSitting, tooSoon]), 3, 'nineteen hours and change is not yet a later day');
	});

	it('an aided placement shows recognition, not a start at 3', () => {
		assert.equal(level([check('base-case', 1, { kind: 'placement', aided: true })]), 2);
		assert.equal(level([check('base-case', 1, { kind: 'placement', aided: true, result: 'wrong' })]), 1);
	});

	it('placement checks never count toward level 4', () => {
		const placements = [1, 2, 3, 4].map((turn) => check('base-case', turn, { kind: 'placement' }));
		assert.equal(level([...placements, check('base-case', 5)]), 3);
	});

	it('a wrong answer that knows the term reaches 1; a partial reaches 2', () => {
		assert.equal(level([check('base-case', 1, { result: 'wrong' })]), 1);
		assert.equal(level([check('base-case', 1, { result: 'partial' }), check('base-case', 2, { result: 'partial' })]), 2);
		assert.equal(level([1, 2, 3].map((turn) => check('base-case', turn, { result: 'partial' }))), 2);
	});

	it('levels move one step at a time', () => {
		assert.equal(level([check('base-case', 1)]), 1);
	});

	it('a correct answer with help reaches 3 but never 4, and a bare card pick reaches only 2', () => {
		const aided = [1, 2, 3, 4, 5, 6].map((turn) => check('base-case', turn, { aided: true }));
		assert.equal(level(aided), 3);
		const afterReveal = [2, 3, 4].map((turn) => check('base-case', turn));
		assert.equal(level(afterReveal, [{ roomId: 'base-case', turn: 1 }]), 3, 'help within the window also reaches 3');
		const picks = [1, 2, 3].map((turn) => check('base-case', turn, { response: 'card', reasoned: false, unprompted: false }));
		assert.equal(level(picks), 2);
		assert.equal(level([1, 2, 3].map((turn) => check('base-case', turn, { unprompted: false }))), 3, 'free recall reaches 3');
	});

	it('level 4 needs two counting checks, at least one an unprompted free recall', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		assert.equal(level([placed, check('base-case', 2, { kind: 'apply' })]), 3);
		assert.equal(level([placed, check('base-case', 2, { kind: 'apply' }), check('base-case', 3)]), 4);
		const prompted = [2, 3, 4].map((turn) => check('base-case', turn, { kind: 'apply', unprompted: false }));
		assert.equal(level([placed, ...prompted]), 3);
	});

	it('a card answer counts only with sound reasoning, and never as the unprompted check', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		const card = (turn, reasoned) => check('base-case', turn, { response: 'card', reasoned, unprompted: false });
		assert.equal(level([placed, card(2, false), card(3, false), check('base-case', 4)]), 3);
		assert.equal(level([placed, card(2, true), check('base-case', 3)]), 4);
		assert.equal(level([placed, card(2, true), card(3, true)]), 3);
	});

	it('a check right after a reveal on that room does not count', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		const checks = [placed, check('base-case', 4, { unprompted: false }), check('base-case', 5)];
		assert.equal(level(checks, [{ roomId: 'base-case', turn: 3 }]), 3);
		assert.equal(level(checks, [{ roomId: 'call-stack', turn: 3 }]), 4);
	});

	it('after a reveal, a check counts only once a question on another room has come between', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		const reveals = [{ roomId: 'base-case', turn: 2 }];
		const later = [check('base-case', 7, { unprompted: false }), check('base-case', 8)];
		assert.equal(level([placed, ...later], reveals), 3, 'five turns later, but nothing else came between');
		assert.equal(level([placed, check('call-stack', 4), ...later], reveals), 4);
		assert.equal(level([placed, check('call-stack', 4), check('base-case', 5, { unprompted: false }), check('base-case', 6)],
			reveals), 3, 'another room came between, but within three turns');
		assert.equal(level([placed, check('gone-room', 4), ...later], reveals), 3, 'a room no longer on the map is not another question');
	});

	// Failure case (engine audit, 2026-12-14): a learner studied one room with its lesson, came back the next day
	// and the day after, and answered its due check right from memory both times. No other room came between,
	// so neither answer counted: the map showed "on your own" marks but "Right on your own" never done.
	it('help wears off by the next sitting: a right answer on a later day counts with no other room between', () => {
		const hour = 60 * 60 * 1000;
		const start = Date.UTC(2026, 11, 14, 12);
		const at = (hours) => new Date(start + hours * hour).toISOString();
		// Turns as the store numbers them: each later conversation of the map starts a million turns on.
		const lesson = check('base-case', 1_000_000, { aided: true, unprompted: false, helpFrom: 'lesson', at: at(0) });
		const sameSitting = [check('base-case', 1_000_004, { at: at(0.1) }), check('base-case', 1_000_005, { at: at(0.2) })];
		const nextDay = check('base-case', 2_000_000, { at: at(25) });
		const dayAfter = check('base-case', 3_000_000, { at: at(50) });
		assert.equal(level([lesson, ...sameSitting]), 3, 'the same sitting still leans on the lesson');
		const state = room(deriveMap(map(), [lesson, ...sameSitting, nextDay, dayAfter], []), 'base-case');
		assert.equal(state.lastChecked, dayAfter.at, 'the later answers count');
		assert.equal(state.level, 4);
		assert.equal(state.cleared, true);
	});

	it('a hint with no room is help on the room of the answer that took it, for the turns after too', () => {
		// The tutor marks reveals without a room, so the answer right after one is stored aided; the map page passes no reveals.
		const placed = check('base-case', 1, { kind: 'placement' });
		const hinted = check('base-case', 3, { aided: true, unprompted: false });
		const after = [check('base-case', 4, { unprompted: false }), check('base-case', 5)];
		assert.equal(level([placed, hinted, ...after]), 3, 'answers one and two turns after the hint still lean on it');
		assert.equal(level([placed, check('call-stack', 3, { aided: true, unprompted: false }), ...after]), 4, 'a hint on another room');
		assert.equal(level([placed, hinted, check('call-stack', 6), check('base-case', 7, { unprompted: false }), check('base-case', 8)]), 4,
			'a question on another room came between, past the window');
	});

	it('a check that names the room of a reveal keeps that room helped, with no reveals passed', () => {
		// The map page derives from stored checks only; the grader stored the hint's room on the answer after it.
		const placed = check('base-case', 1, { kind: 'placement' });
		const elsewhere = check('call-stack', 3, { helpRoomId: 'base-case' });
		const after = [check('base-case', 4, { unprompted: false }), check('base-case', 5)];
		assert.equal(level([placed, elsewhere, ...after]), 3, 'answers just after a base-case hint lean on it');
		assert.equal(level([placed, check('call-stack', 3), ...after]), 4, 'with no hint they count');
		assert.equal(room(deriveMap(map(), [elsewhere], []), 'base-case').helped, true);
	});

		it('a failed review lowers the level one step', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		const reached = [placed, check('base-case', 2), check('base-case', 3)];
		assert.equal(level(reached), 4);
		assert.equal(level([...reached, check('base-case', 4, { result: 'wrong' })]), 3);
		assert.equal(level([...reached, check('base-case', 4, { result: 'wrong', aided: true })]), 4);
		assert.equal(level([...reached, check('base-case', 4, { result: 'wrong', response: 'card', reasoned: false, unprompted: false })]), 3,
			'a wrong card pick without help is a miss too');
	});

	it('after a miss, a recall in the same sitting restores up to 3; level 4 comes back only on a later day', () => {
		const reached = [check('base-case', 1, { kind: 'placement' }), check('base-case', 2), check('base-case', 3)];
		const miss = check('base-case', 4, { result: 'wrong' });
		const sameSitting = check('base-case', 5, { at: new Date(Date.parse(miss.at) + 60_000).toISOString() });
		assert.equal(level([...reached, miss, sameSitting]), 3);
		const sameEvening = check('base-case', 6, { at: new Date(Date.parse(miss.at) + 13 * 60 * 60 * 1000).toISOString() });
		assert.equal(level([...reached, miss, sameSitting, sameEvening]), 3, 'thirteen hours after the miss is not yet a later day');
		const nextDay = check('base-case', 6, { at: new Date(Date.parse(miss.at) + 21 * 60 * 60 * 1000).toISOString() });
		assert.equal(level([...reached, miss, sameSitting, nextDay]), 4);
	});

	it('"I don\'t know" never lowers a level or undoes earned checks', () => {
		const placed = check('base-case', 1, { kind: 'placement' });
		const reached = [placed, check('base-case', 2), check('base-case', 3)];
		const shrug = check('base-case', 4, { result: 'wrong', dontKnow: true });
		assert.equal(level([...reached, shrug]), 4);
		assert.equal(level([check('base-case', 1, { kind: 'placement', result: 'partial' }), check('base-case', 2), shrug, check('base-case', 5)]), 4,
			'the counted answer before it still counts toward the next step');
		assert.equal(level([shrug]), 1, 'on a room with no evidence it says the learner has met the idea, no more');
	});

	it('after one miss, one fresh unprompted free recall gives the level back', () => {
		const reached = [check('base-case', 1, { kind: 'placement' }), check('base-case', 2), check('base-case', 3)];
		const missed = [...reached, check('base-case', 4, { result: 'wrong' })];
		assert.equal(level([...missed, check('base-case', 5)]), 4);
		assert.equal(level([...missed, check('base-case', 5, { unprompted: false })]), 3, 'a prompted answer is not enough');
		assert.equal(level([...missed, check('base-case', 5, { response: 'card', reasoned: true, unprompted: false })]), 3);
	});

	it('two misses in a row lower two steps, and one recall does not jump back to the first level', () => {
		const reached = [check('base-case', 1, { kind: 'placement' }), check('base-case', 2), check('base-case', 3)];
		const twice = [...reached, check('base-case', 4, { result: 'wrong' }), check('base-case', 5, { result: 'wrong' })];
		assert.equal(level(twice), 2);
		assert.equal(level([...twice, check('base-case', 6)]), 3);
	});

	it('a later judgment of the same answer replaces the earlier one', () => {
		const reached = [check('base-case', 1, { kind: 'placement' }), check('base-case', 2), check('base-case', 3)];
		const corrected = { ...reached[2], callId: 'call-correction', result: 'wrong', misconception: 'Expects recursion to stop by itself',
			at: new Date(Date.UTC(2026, 10, 29, 1)).toISOString() };
		const state = room(deriveMap(map(), [...reached, corrected], []), 'base-case');
		assert.equal(state.level, 2, 'the turn-3 answer now reads as a miss at level 3');
		assert.equal(state.openMisconception, 'Expects recursion to stop by itself');
		const late = { ...reached[1], callId: 'call-late', result: 'wrong', at: new Date(Date.UTC(2026, 11, 20)).toISOString() };
		assert.equal(room(deriveMap(map(), [...reached, late], []), 'base-case').level, 3, 'graded again days later, it still comes before the turn-3 answer');
	});

	it('level 5 needs level 4 plus a correct defend and a correct teach_back', () => {
		const reached = [check('base-case', 1, { kind: 'placement' }), check('base-case', 2), check('base-case', 3)];
		assert.equal(level([...reached, check('base-case', 4, { kind: 'defend' })]), 4);
		assert.equal(level([...reached, check('base-case', 4, { kind: 'teach_back' })]), 4);
		assert.equal(level([...reached, check('base-case', 4, { kind: 'defend' }), check('base-case', 5, { kind: 'teach_back' })]), 5);
		assert.equal(level([...reached, check('base-case', 4, { kind: 'defend', aided: true }),
			check('base-case', 5, { kind: 'teach_back' })]), 4);
	});
});

describe('deriveMap: room states', () => {
	const independent = (id, from, fields = {}) => [check(id, from, { kind: 'placement', ...fields }), check(id, from + 1, fields),
		check(id, from + 2, fields)];

	it('rooms without doors are open, rooms behind uncleared doors are not, and fog lies past the frontier', () => {
		const state = deriveMap(map(), [], []);
		assert.deepEqual(state.rooms.map((r) => [r.id, r.open, r.fogged]), [
			['base-case', true, false], ['call-stack', true, false],
			['recursive-step', false, false], ['write-recursion', false, true],
		]);
	});

	// Failure case: every door gated its room, so a room that an earlier room only makes easier stayed shut and an
	// answer there counted as early (map audit, 2026-12-15: 9 of 31 curated doors help but are not needed).
	it('a soft door suggests an order and does not shut its room; a hard door, or one with no kind, does', () => {
		const soft = map({ doors: [{ from: 'base-case', to: 'recursive-step', kind: 'hard', why: 'The step must reach the base case.' },
			{ from: 'call-stack', to: 'recursive-step', kind: 'soft', why: 'Tracing calls helps, but the step can be learned first.' },
			{ from: 'recursive-step', to: 'write-recursion' }] });
		const cleared = [check('base-case', 0), check('base-case', 1), check('base-case', 2), check('base-case', 3)];
		assert.equal(room(deriveMap(soft, [], []), 'recursive-step').open, false, 'its hard door is still shut');
		assert.equal(room(deriveMap(soft, cleared, []), 'recursive-step').open, true, 'the soft door from Call stack does not hold it shut');
		assert.equal(room(deriveMap(map(), cleared, []), 'recursive-step').open, false, 'a door with no kind is hard');
	});

	it('clearing every room behind a door opens it', () => {
		const state = deriveMap(map(), [...independent('base-case', 1), ...independent('call-stack', 4)], []);
		assert.deepEqual(state.rooms.map((r) => r.cleared), [true, true, false, false]);
		assert.equal(room(state, 'recursive-step').open, true);
		assert.equal(room(state, 'write-recursion').fogged, false);
		assert.equal(state.clearedCount, 2);
	});

	it('a target level of 5 keeps a level-4 room uncleared', () => {
		assert.equal(room(deriveMap(map({ targetLevel: 5 }), independent('base-case', 1), []), 'base-case').cleared, false);
	});

	it('a room checked before its door opens keeps the level it earns but stays shut and opens nothing', () => {
		const state = deriveMap(map(), [check('base-case', 1), ...independent('recursive-step', 2, { early: true })], []);
		assert.deepEqual(state.trail, [{ roomId: 'base-case', early: false }, { roomId: 'recursive-step', early: true }]);
		assert.deepEqual([room(state, 'recursive-step').level, room(state, 'recursive-step').open, room(state, 'recursive-step').cleared],
			[4, false, false]);
		assert.equal(room(state, 'write-recursion').open, false);
		assert.equal(state.here, 'recursive-step');
		const later = deriveMap(map(), [...independent('recursive-step', 1, { early: true }), ...independent('base-case', 4),
			...independent('call-stack', 7)], []);
		assert.equal(room(later, 'recursive-step').cleared, true, 'it clears once its doors open');
		assert.equal(room(later, 'write-recursion').open, true);
	});

	// Failure case: the goal room cleared only on a final check that nothing in the app asked, so no library or drafted map
	// could be finished, and its card promised that check (map spike, 2026-12-27).
	it('the goal room opens only when every other room is cleared, and clears by the same rule as they do', () => {
		const others = [...independent('base-case', 1), ...independent('call-stack', 4), ...independent('recursive-step', 7)];
		const goal = (checks) => room(deriveMap(map(), checks, []), 'write-recursion');
		assert.equal(goal(others.slice(0, 6)).open, false);
		assert.deepEqual([goal(others).open, goal(others).cleared], [true, false]);
		assert.equal(goal([...others, ...independent('write-recursion', 10)]).cleared, true);
		assert.equal(deriveMap(map(), [...others, ...independent('write-recursion', 10)], []).clearedCount, 4, 'the map can be finished');
		assert.equal(goal([...others, ...independent('write-recursion', 10, { aided: true })]).cleared, false, 'answers with help do not clear it');
		const oneDay = independent('write-recursion', 10, { at: new Date(Date.UTC(2026, 11, 9)).toISOString() });
		assert.equal(goal([...others, ...oneDay]).cleared, false, 'answers in one sitting do not clear it');
		const early = independent('write-recursion', 1, { early: true });
		const rest = others.map((each) => ({ ...each, turn: each.turn + 4 }));
		assert.equal(goal([...early, ...rest.slice(0, 6)]).cleared, false, 'its own answers do not clear it before the other rooms do');
		assert.equal(goal([...early, ...rest]).cleared, true, 'they count once the other rooms are cleared');
		// Audit of this change, 2026-12-27: the map went from 4 of 4 cleared back to 2 on one miss in the first room.
		const missed = deriveMap(map(), [...early, ...rest, check('base-case', 20, { result: 'wrong' })], []);
		assert.deepEqual(missed.rooms.filter((each) => !each.cleared).map((each) => each.id), ['base-case'], 'a later miss in one room un-clears only that room');
	});

	// Astra's audit of PR 719, 2026-12-27: the four faults below, each from a run of real answers.
	it('an ordinary room answered early stays cleared when a room before it is missed later', () => {
		const checks = [...independent('recursive-step', 1, { early: true }), ...independent('base-case', 4), ...independent('call-stack', 7),
			check('base-case', 10, { result: 'wrong' })];
		assert.deepEqual(deriveMap(map(), checks, []).rooms.filter((each) => each.cleared).map((each) => each.id), ['call-stack', 'recursive-step']);
	});

	it('a room that loses its own clear waits on the rooms before it again', () => {
		const before = [...independent('recursive-step', 1, { early: true }), ...independent('base-case', 4), ...independent('call-stack', 7),
			check('base-case', 10, { result: 'wrong' }), check('recursive-step', 11, { result: 'wrong', early: true }), check('recursive-step', 12, { early: true })];
		const waiting = room(deriveMap(map(), before, []), 'recursive-step');
		assert.deepEqual([waiting.level, waiting.open, waiting.cleared], [4, false, false], 'it keeps the level and not the clear');
		assert.equal(room(deriveMap(map(), [...before, check('base-case', 13)], []), 'recursive-step').cleared, true, 'and clears once they do');
	});

	it('a clear is judged in the order the answers were given, not the order the chats were opened', () => {
		// Each room in its own chat, as the store joins them: a chat opened earlier keeps the lower turns, whenever it is answered.
		const chat = (id, index, days, fields = {}) => days.map((day) => check(id, index * 1000 + day, { at: new Date(Date.UTC(2026, 10, day)).toISOString(), ...fields }));
		const all = [...chat('write-recursion', 0, [1, 2, 3, 4], { early: true }), ...chat('base-case', 1, [5, 6, 7, 8]),
			...chat('call-stack', 2, [9, 10, 11, 12]), ...chat('recursive-step', 3, [13, 14, 15, 16])];
		assert.equal(deriveMap(map(), all, []).clearedCount, 4);
		const missed = deriveMap(map(), [...all, ...chat('base-case', 1, [17], { result: 'wrong' })], []);
		assert.deepEqual(missed.rooms.filter((each) => !each.cleared).map((each) => each.id), ['base-case']);
		assert.equal(missed.here, 'recursive-step', 'where the learner is stays with the chat opened last');
	});

	// Astra's recheck of PR 719: the miss kept its place, but its later grading time made an answer an hour after it read as days apart.
	it('a grade corrected days later gives no later-day credit to an answer given the same day', () => {
		const at = (day, hour = 0) => ({ at: new Date(Date.UTC(2026, 10, day, hour)).toISOString() });
		const inNewerChat = [1, 2, 3, 4].map((day) => check('base-case', 1000 + day, at(day)));
		const midnight = check('base-case', 1005, { result: 'partial', ...at(5) });
		const anHourLater = check('base-case', 1, at(5, 1));
		const corrected = { ...midnight, callId: 'call-corrected', result: 'wrong', ...at(7) };
		const state = room(deriveMap(map(), [...inNewerChat, midnight, anHourLater, corrected], []), 'base-case');
		assert.deepEqual([state.level, state.cleared], [3, false]);
	});

	it('a room cleared while open stays cleared when a re-draw adds a door to it', () => {
		const checks = [...independent('base-case', 1), ...independent('call-stack', 4)];
		const second = drawMap({ ...input, reason: 'Found a prerequisite',
			rooms: [...rooms, { id: 'functions', title: 'Functions', canDo: 'Call a function and use its result' }],
			doors: [...doors, { from: 'functions', to: 'base-case' }] }, map()).value;
		const state = deriveMap(second, checks, []);
		assert.deepEqual([room(state, 'base-case').level, room(state, 'base-case').cleared], [4, true]);
		assert.equal(room(state, 'recursive-step').open, true, 'what it opened stays open');
		assert.equal(room(state, 'write-recursion').open, false, 'the goal still needs the new room');
		const early = deriveMap(second, [...independent('base-case', 1, { early: true }), ...independent('call-stack', 4)], []);
		assert.equal(room(early, 'base-case').cleared, false, 'checks made before its door opened still open nothing');
	});

	it('help shows on a room after a reveal or an aided check', () => {
		const state = deriveMap(map(), [check('call-stack', 2, { aided: true })], [{ roomId: 'base-case', turn: 1 }]);
		assert.deepEqual(state.rooms.map((r) => r.helped), [true, true, false, false]);
	});

	it('the trail lists rooms in the order first checked and here is the latest room', () => {
		const state = deriveMap(map(), [check('call-stack', 1), check('base-case', 2), check('call-stack', 3)], []);
		assert.deepEqual(state.trail.map((visit) => visit.roomId), ['call-stack', 'base-case']);
		assert.equal(state.here, 'call-stack');
	});

	it('last checked is the time of the latest counting check', () => {
		const counted = check('base-case', 1);
		const state = deriveMap(map(), [counted, check('base-case', 2, { aided: true })], []);
		assert.equal(room(state, 'base-case').lastChecked, counted.at);
	});

	it('an open misconception and a confident error stay until a later correct unaided answer', () => {
		const wrong = check('base-case', 1, { result: 'wrong', confidence: 'sure', misconception: 'Expects recursion to stop by itself' });
		const open = room(deriveMap(map(), [wrong, check('base-case', 2, { aided: true })], []), 'base-case');
		assert.deepEqual([open.openMisconception, open.confidentError], ['Expects recursion to stop by itself', true]);
		const fixed = room(deriveMap(map(), [wrong, check('base-case', 2)], []), 'base-case');
		assert.deepEqual([fixed.openMisconception, fixed.confidentError], [undefined, false]);
		const unsure = room(deriveMap(map(), [check('base-case', 1, { result: 'wrong', confidence: 'unsure' })], []), 'base-case');
		assert.equal(unsure.confidentError, false);
	});

	it('checks on a room a re-draw removed stay out of the derived map', () => {
		const second = drawMap({ ...input, rooms: [rooms[0], { ...rooms[1], id: 'stack-frames', replaces: ['call-stack'] }, rooms[2], rooms[3]],
			doors: [doors[0], { from: 'stack-frames', to: 'recursive-step' }, doors[2]] }, map()).value;
		const state = deriveMap(second, [check('call-stack', 1), check('base-case', 2)], []);
		assert.deepEqual(state.trail.map((visit) => visit.roomId), ['base-case']);
	});
});

describe('deriveMap: what is left to clear a room', () => {
	const toClear = (checks, id = 'base-case', overrides = {}) => room(deriveMap(map(overrides), checks, []), id).toClear;
	const steps = (state) => state.steps.map(({ step, done }) => `${step}${done ? '' : ' (not yet)'}`);

	it('names the rules that clear a room, met or not, and is absent once the room clears', () => {
		assert.deepEqual(steps(toClear([])), ['own (not yet)', 'recall (not yet)', 'laterDay (not yet)']);
		assert.deepEqual(steps(toClear([check('base-case', 1, { aided: true })])), ['own (not yet)', 'recall (not yet)', 'laterDay (not yet)'],
			'an answer with help meets no rule');
		assert.deepEqual(steps(toClear([check('base-case', 1, { kind: 'apply', unprompted: false })])), ['own', 'recall (not yet)', 'laterDay (not yet)']);
		const sameDay = [check('base-case', 1), { ...check('base-case', 2), at: new Date(Date.UTC(2026, 10, 30, 5)).toISOString() }];
		assert.deepEqual(steps(toClear(sameDay)), ['own', 'recall', 'laterDay (not yet)'], 'two answers in one sitting are not a later day');
		assert.equal(toClear([check('base-case', 1), check('base-case', 2), check('base-case', 3), check('base-case', 4)]), undefined);
	});

	it('with every rule met, counts the right answers left: each raises the room one step', () => {
		assert.deepEqual(toClear([check('base-case', 1), check('base-case', 2)]),
			{ steps: [{ step: 'own', done: true }, { step: 'recall', done: true }, { step: 'laterDay', done: true }], answersLeft: 2 });
		assert.equal(toClear([check('base-case', 1), check('base-case', 2), check('base-case', 3)]).answersLeft, 1);
		assert.deepEqual(steps(toClear([check('base-case', 1, { kind: 'placement' })])), ['own (not yet)', 'recall (not yet)', 'laterDay (not yet)'],
			'a placement sets a start, and meets no rule');
	});

	it('a failed review without help starts the rules again, as it does the counting', () => {
		const missed = [check('base-case', 1), check('base-case', 2), check('base-case', 3, { result: 'wrong' })];
		assert.deepEqual(steps(toClear(missed)), ['own (not yet)', 'recall (not yet)', 'laterDay (not yet)']);
	});

	// Each answer to a page room is in its own chat, a day after the last; the first always has help.
	const dayOne = { aided: true, unprompted: false };
	const kinds = { own: {}, miss: { result: 'wrong' }, partly: { result: 'partial' }, helped: dayOne, told: { ...dayOne, result: 'wrong', dontKnow: true }, unsure: { result: 'wrong', dontKnow: true } };
	const page = (...days) => deriveMap(pageMap(), [dayOne, ...days].map((fields, day) => ({ ...check('page-1', day, { kind: 'explain', ...fields }), turn: day * 1000 })), []).rooms[0];

	it('a page room counts what is left from its first pass, before the later-day rule is met', () => {
		const left = (...days) => page(...days).toClear?.answersLeft;
		assert.equal(left(), undefined, 'day one');
		assert.equal(left(kinds.own), 2);
		assert.equal(left(kinds.own, kinds.own), 1);
		assert.equal(page(kinds.own, kinds.own, kinds.own).cleared, true);
		assert.equal(left(kinds.own, kinds.miss), undefined, 'a miss starts the rules again');
		assert.equal(left(kinds.own, kinds.told), 2, 'a give-up undoes nothing');
		assert.equal(left({ unprompted: false }), undefined, 'the memory rule is not met');
		assert.equal(toClear([check('base-case', 1)]).answersLeft, undefined, 'a drafted or library room is as it was');
	});

	it('the count a page room shows is the number of answers on their own that clear it, after any answers', () => {
		let seen = 0;
		const walk = (days) => {
			const { toClear: state } = page(...days);
			if (state?.answersLeft !== undefined) {
				let needed = 0;
				while (!page(...days, ...Array(needed).fill(kinds.own)).cleared) needed += 1;
				assert.equal(state.answersLeft, needed, JSON.stringify(days));
				seen += 1;
			}
			if (days.length < 4) for (const kind of Object.values(kinds)) walk([...days, kind]);
		};
		walk([]);
		assert.ok(seen > 100, `${seen} states show a count`);
	});

	it('a room with its answers, behind an uncleared door, waits on the rooms before it', () => {
		const early = [1, 2, 3, 4].map((turn) => check('recursive-step', turn, { early: true }));
		assert.equal(toClear(early, 'recursive-step').waitsOnDoors, true);
	});

	it('a target of 5 adds defending and teaching it back', () => {
		assert.deepEqual(steps(toClear([check('base-case', 1, { kind: 'defend' })], 'base-case', { targetLevel: 5 })),
			['own', 'recall', 'laterDay (not yet)', 'defend', 'teach (not yet)']);
	});

	it('the goal room names the same rules as any other room', () => {
		assert.deepEqual(steps(toClear([], 'write-recursion')), ['own (not yet)', 'recall (not yet)', 'laterDay (not yet)']);
		const early = (count) => toClear(Array.from({ length: count }, (_, at) => check('write-recursion', at + 1, { early: true })), 'write-recursion');
		assert.equal(early(4).waitsOnDoors, true);
		assert.deepEqual([early(3).answersLeft, early(3).waitsOnDoors], [1, true], 'one more answer does not clear it alone');
		assert.equal(early(1).waitsOnDoors, true);
	});
});
