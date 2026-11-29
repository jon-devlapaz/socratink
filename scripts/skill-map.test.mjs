import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { deriveMap, drawMap, effectiveChecks, judgeCheck, revealWindowTurns } from '../src/learning/skill-map.ts';

// Synthetic learner data only.
const rooms = () => [
	{ id: 'base-case', title: 'Base case', canDo: 'Name what stops a recursion' },
	{ id: 'call-stack', title: 'Call stack', canDo: 'Trace calls on the stack' },
	{ id: 'recursive-case', title: 'Recursive case', canDo: 'Shrink the problem each call' },
	{ id: 'write-recursion', title: 'Write recursion', canDo: 'Write a recursive function', goal: true },
];
const doors = () => [
	{ from: 'base-case', to: 'recursive-case' },
	{ from: 'call-stack', to: 'recursive-case' },
	{ from: 'recursive-case', to: 'write-recursion' },
];
const input = (overrides = {}) => ({ goal: 'Understand recursion', rooms: rooms(), doors: doors(), ...overrides });
const map = () => {
	const drawn = drawMap(input(), 'map-1');
	assert.ok(drawn.ok, drawn.error);
	return drawn.value;
};

let sequence = 0;
/** One stored check on its own submission and turn. Defaults: a correct, unaided, unprompted free recall. */
const check = (roomId, overrides = {}) => {
	sequence += 1;
	return { roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free',
		submissionId: `sub-${sequence}`, turn: sequence * 10, at: new Date(Date.UTC(2026, 10, 29, 0, sequence)).toISOString(),
		...overrides };
};
const room = (derived, id) => derived.rooms.find((candidate) => candidate.id === id);
const level = (checks, id = 'base-case', help = []) => room(deriveMap(map(), checks, help), id).level;
const clear = (id) => [check(id), check(id)];

describe('draw_map', () => {
	it('[draw-map] accepts a valid map and sets version 1 and target level 4', () => {
		const drawn = drawMap(input(), 'map-1');
		assert.ok(drawn.ok);
		assert.equal(drawn.value.version, 1);
		assert.equal(drawn.value.targetLevel, 4);
		assert.equal(drawn.value.mapId, 'map-1');
	});
	for (const [name, overrides, expected] of [
		['a cycle', { doors: [...doors(), { from: 'recursive-case', to: 'base-case' }] }, /cycle/],
		['a dangling door', { doors: [...doors(), { from: 'loops', to: 'recursive-case' }] }, /unknown room "loops"/],
		['a duplicate id', { rooms: [...rooms(), { id: 'base-case', title: 'Again', canDo: 'Again' }] }, /Duplicate room id "base-case"/],
		['zero goal rooms', { rooms: rooms().map(({ goal, ...rest }) => rest) }, /exactly one goal room; this one has 0/],
		['two goal rooms', { rooms: rooms().map((item) => ({ ...item, goal: item.id === 'call-stack' || item.goal === true })) },
			/exactly one goal room; this one has 2/],
		['an unreachable goal', { doors: [{ from: 'base-case', to: 'recursive-case' }, { from: 'call-stack', to: 'recursive-case' }] },
			/cannot be reached from: base-case, call-stack, recursive-case/],
		['a self door', { doors: [...doors(), { from: 'call-stack', to: 'call-stack' }] }, /its own room/],
		['fewer than 4 rooms', { rooms: rooms().slice(1), doors: [] }, /rooms/],
		['a bad room id', { rooms: [...rooms().slice(0, 3), { id: 'Write Recursion', title: 'W', canDo: 'W', goal: true }] }, /id/],
		['replaces on a first draw', { rooms: rooms().map((item) => item.id === 'base-case' ? { ...item, replaces: ['old'] } : item) },
			/replaces "old"/],
	]) {
		it(`[draw-map] rejects ${name}`, () => {
			const drawn = drawMap(input(overrides), 'map-1');
			assert.equal(drawn.ok, false);
			assert.match(drawn.error, expected);
		});
	}
	it('[draw-map] a re-draw keeps the map id and raises the version', () => {
		const first = map();
		const next = drawMap(input({ reason: 'Split base case' }), 'ignored', first);
		assert.ok(next.ok);
		assert.equal(next.value.mapId, 'map-1');
		assert.equal(next.value.version, 2);
	});
});

describe('record_check', () => {
	const judge = (args, help = [], turn = 10) => judgeCheck(args, map(), help, turn);
	const base = { roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' };
	it('[record-check] accepts a valid check unchanged', () => {
		assert.deepEqual(judge(base), { ok: true, value: base });
	});
	it('[record-check] rejects an unknown roomId', () => {
		assert.match(judge({ ...base, roomId: 'loops' }).error, /Unknown roomId "loops"/);
	});
	it('[record-check] rejects reasoned on a free check', () => {
		assert.match(judge({ ...base, reasoned: true }).error, /reasoned applies only to a card check/);
	});
	it('[record-check] rejects a misconception on a correct check', () => {
		assert.match(judge({ ...base, misconception: 'Thinks the base case runs first' }).error, /no misconception/);
	});
	it('[record-check] accepts a misconception on a wrong check', () => {
		assert.ok(judge({ ...base, result: 'wrong', misconception: 'Thinks the base case runs first' }).ok);
	});
	it('[record-check] forces aided after a reveal on that room, whatever the input says', () => {
		const judged = judge(base, [{ roomId: 'base-case', turn: 9 }]);
		assert.equal(judged.value.aided, true);
		assert.equal(judged.value.unprompted, false);
	});
	it('[record-check] a reveal on another room or outside the window does not force aided', () => {
		assert.equal(judge(base, [{ roomId: 'call-stack', turn: 9 }]).value.aided, false);
		assert.equal(judge(base, [{ roomId: 'base-case', turn: 10 - revealWindowTurns - 1 }]).value.aided, false);
		assert.equal(judge(base, [{ roomId: 'base-case', turn: 10 - revealWindowTurns }]).value.aided, true);
	});
	it('[record-check] forces unprompted false on a card check', () => {
		const judged = judge({ ...base, response: 'card', reasoned: true });
		assert.equal(judged.value.unprompted, false);
	});
	it('[record-check] rejects turn and at in the tool input', () => {
		assert.equal(judge({ ...base, turn: 99 }).ok, false);
		assert.equal(judge({ ...base, at: '2020-01-01T00:00:00.000Z' }).ok, false);
	});
});

describe('derived table', () => {
	it('[derived] level comes from checks; no checks is level 0', () => {
		assert.equal(level([]), 0);
		assert.equal(level([check('base-case', { result: 'partial' })]), 2);
	});
	it('[derived] cleared means level at or above the map target level', () => {
		const derived = deriveMap(map(), clear('base-case'));
		assert.equal(room(derived, 'base-case').level, 4);
		assert.equal(room(derived, 'base-case').cleared, true);
		assert.equal(room(derived, 'call-stack').cleared, false);
		assert.equal(derived.cleared, 1);
		assert.equal(derived.total, 4);
		const five = drawMap(input({ targetLevel: 5 }), 'map-5');
		assert.equal(room(deriveMap(five.value, clear('base-case')), 'base-case').cleared, false);
	});
	it('[derived] open: no doors, or every room behind its doors cleared', () => {
		const start = deriveMap(map(), []);
		assert.deepEqual(start.rooms.map((item) => item.open), [true, true, false, false]);
		const half = deriveMap(map(), clear('base-case'));
		assert.equal(room(half, 'recursive-case').open, false);
		const both = deriveMap(map(), [...clear('base-case'), ...clear('call-stack')]);
		assert.equal(room(both, 'recursive-case').open, true);
	});
	it('[derived] fogged: not open and not next to an open room', () => {
		const start = deriveMap(map(), []);
		assert.equal(room(start, 'recursive-case').fogged, false);
		assert.equal(room(start, 'write-recursion').fogged, true);
		assert.equal(room(start, 'base-case').fogged, false);
	});
	it('[derived] you are here is the room of the latest check', () => {
		assert.equal(deriveMap(map(), []).here, undefined);
		assert.equal(deriveMap(map(), [check('base-case'), check('call-stack')]).here, 'call-stack');
	});
	it('[derived] trail lists rooms in the order first checked, detours included', () => {
		const derived = deriveMap(map(), [check('call-stack'), check('base-case'), check('call-stack'), check('recursive-case')]);
		assert.deepEqual(derived.trail.map((entry) => entry.roomId), ['call-stack', 'base-case', 'recursive-case']);
	});
	it('[derived] helped: any reveal or aided check on the room', () => {
		assert.equal(room(deriveMap(map(), [check('base-case')]), 'base-case').helped, false);
		assert.equal(room(deriveMap(map(), [check('base-case', { aided: true })]), 'base-case').helped, true);
		assert.equal(room(deriveMap(map(), [], [{ roomId: 'call-stack', turn: 1 }]), 'call-stack').helped, true);
	});
	it('[derived] an aided correct answer does not raise a level past 3', () => {
		assert.equal(level([check('base-case', { aided: true }), check('base-case', { aided: true }), check('base-case', { aided: true })]), 3);
	});
	it('[derived] a card answer without sound reasoning does not count', () => {
		const free = check('base-case');
		assert.equal(level([free, check('base-case', { response: 'card', unprompted: false, reasoned: false })]), 3);
		assert.equal(level([free, check('base-case', { response: 'card', unprompted: false })]), 3);
		assert.equal(level([free, check('base-case', { response: 'card', unprompted: false, reasoned: true })]), 4);
	});
	it('[derived] a check right after a reveal on that room does not count', () => {
		const first = check('base-case');
		const second = check('base-case');
		assert.equal(level([first, second], 'base-case', [{ roomId: 'base-case', turn: second.turn - 1 }]), 3);
		assert.equal(level([first, second], 'base-case', [{ roomId: 'call-stack', turn: second.turn - 1 }]), 4);
		assert.equal(level([first, second], 'base-case', [{ roomId: 'base-case', turn: second.turn - revealWindowTurns - 1 }]), 4);
	});
	it('[derived] a failed review lowers the level by one and needs fresh evidence to rise again', () => {
		const history = [...clear('base-case'), check('base-case', { result: 'wrong' })];
		assert.equal(level(history), 3);
		history.push(check('base-case'));
		assert.equal(level(history), 3);
		history.push(check('base-case'));
		assert.equal(level(history), 4);
	});
	it('[derived] a wrong aided check does not lower a level', () => {
		assert.equal(level([...clear('base-case'), check('base-case', { result: 'wrong', aided: true })]), 4);
	});
	it('[derived] last checked is the time of the latest counting check', () => {
		const counting = check('base-case');
		const aided = check('base-case', { aided: true });
		assert.equal(room(deriveMap(map(), [counting, aided]), 'base-case').lastCheckedAt, counting.at);
		assert.equal(room(deriveMap(map(), [aided]), 'base-case').lastCheckedAt, undefined);
	});
	it('[derived] open misconception: wrong or partial with a misconception and no later correct unaided check', () => {
		const wrong = check('base-case', { result: 'wrong', misconception: 'Base case runs first' });
		assert.deepEqual(room(deriveMap(map(), [wrong]), 'base-case').openMisconceptions, ['Base case runs first']);
		assert.deepEqual(room(deriveMap(map(), [wrong, check('base-case', { aided: true })]), 'base-case').openMisconceptions,
			['Base case runs first']);
		assert.deepEqual(room(deriveMap(map(), [wrong, check('base-case')]), 'base-case').openMisconceptions, []);
	});
	it('[derived] confident error: a wrong check with confidence sure', () => {
		const derived = deriveMap(map(), [check('base-case', { result: 'wrong', confidence: 'sure' }),
			check('base-case', { result: 'wrong', confidence: 'unsure' })]);
		assert.equal(room(derived, 'base-case').confidentErrors, 1);
	});
	it('[derived] one effective check per submission and room; a correction replaces it in place', () => {
		const first = check('base-case');
		const replay = { ...first };
		const correction = { ...first, result: 'wrong' };
		assert.equal(effectiveChecks([first, replay]).length, 1);
		assert.deepEqual(effectiveChecks([first, check('call-stack'), correction]).map((item) => item.result), ['wrong', 'correct']);
		assert.equal(level([first, replay]), 3);
	});
});

describe('level evidence', () => {
	it('[level] 0: a wrong answer with no misconception shows no footing', () => {
		assert.equal(level([check('base-case', { result: 'wrong' })]), 0);
		assert.equal(level([check('base-case', { kind: 'placement', result: 'wrong' })]), 0);
	});
	it('[level] 1: a placement or a wrong answer that shows the learner knows the term', () => {
		assert.equal(level([check('base-case', { kind: 'placement', result: 'wrong', misconception: 'Mixes it with a loop' })]), 1);
		assert.equal(level([check('base-case', { result: 'wrong', misconception: 'Mixes it with a loop' })]), 1);
	});
	it('[level] 2: a correct or partial answer of any kind', () => {
		assert.equal(level([check('base-case', { result: 'partial' })]), 2);
		assert.equal(level([check('base-case', { result: 'partial', aided: true })]), 2);
		assert.equal(level([check('base-case', { response: 'card', unprompted: false })]), 2);
	});
	it('[level] 3: an aided correct answer reaches 3, not 4', () => {
		assert.equal(level([check('base-case', { aided: true })]), 3);
		assert.equal(level(Array.from({ length: 5 }, () => check('base-case', { aided: true }))), 3);
	});
	it('[level] placement never sets more than 3 and never counts toward 4', () => {
		const placements = Array.from({ length: 4 }, () => check('base-case', { kind: 'placement' }));
		assert.equal(level(placements), 3);
		assert.equal(level([...placements, check('base-case')]), 3);
		assert.equal(level([check('base-case', { kind: 'placement', result: 'partial' })]), 2);
	});
	it('[level] 4: two counting checks on separate questions, one an unprompted free recall', () => {
		assert.equal(level(clear('base-case')), 4);
		const cards = [1, 2].map(() => check('base-case', { response: 'card', unprompted: false, reasoned: true }));
		assert.equal(level(cards), 3);
		const prompted = [1, 2].map(() => check('base-case', { unprompted: false }));
		assert.equal(level(prompted), 3);
	});
	it('[level] 5 needs level 4 plus a correct defend and a correct teach_back', () => {
		const four = clear('base-case');
		assert.equal(level([...four, check('base-case', { kind: 'defend' })]), 4);
		assert.equal(level([...four, check('base-case', { kind: 'teach_back' })]), 4);
		assert.equal(level([...four, check('base-case', { kind: 'defend' }), check('base-case', { kind: 'teach_back' })]), 5);
		assert.equal(level([...four, check('base-case', { kind: 'defend', result: 'partial' }), check('base-case', { kind: 'teach_back' })]), 4);
	});
	const finals = (count, overrides = {}) => Array.from({ length: count }, () => check('write-recursion', { kind: 'final', ...overrides }));
	const others = () => [...clear('base-case'), ...clear('call-stack'), ...clear('recursive-case')];
	it('[level] the goal room opens only when every other room is cleared', () => {
		assert.equal(room(deriveMap(map(), [...clear('base-case'), ...clear('call-stack')]), 'write-recursion').open, false);
		assert.equal(room(deriveMap(map(), others()), 'write-recursion').open, true);
	});
	it('[level] the goal room clears only after every other room and all final checks pass', () => {
		const goal = (checks) => room(deriveMap(map(), checks), 'write-recursion');
		assert.equal(goal(others()).cleared, false);
		assert.equal(goal([...others(), ...finals(3)]).cleared, false);
		assert.equal(goal([...others(), ...finals(4)]).cleared, true);
		assert.equal(goal([...others(), ...finals(2), ...finals(1, { result: 'wrong' }), ...finals(1)]).cleared, false);
		assert.equal(goal([...others(), ...finals(3), ...finals(1, { aided: true })]).cleared, false);
		const early = goal([...finals(4), ...others()]);
		assert.equal(early.cleared, false);
		assert.equal(early.early, true);
	});
});

describe('early rooms', () => {
	it('[early] a room checked before its door opens is marked early and opens nothing', () => {
		const derived = deriveMap(map(), [...clear('recursive-case'), check('base-case')]);
		const visited = room(derived, 'recursive-case');
		assert.equal(visited.early, true);
		assert.equal(visited.level, 0);
		assert.equal(visited.cleared, false);
		assert.equal(room(derived, 'write-recursion').open, false);
		assert.deepEqual(derived.trail.slice(0, 2), [{ roomId: 'recursive-case', early: true }, { roomId: 'base-case', early: false }]);
	});
	it('[early] the same room checked after its door opens is not early and counts', () => {
		const derived = deriveMap(map(), [...clear('base-case'), ...clear('call-stack'), ...clear('recursive-case')]);
		assert.equal(room(derived, 'recursive-case').early, false);
		assert.equal(room(derived, 'recursive-case').cleared, true);
	});
});
