import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { nextCheckAt } from '../src/learning/check-schedule.ts';
import { curatedForMap, isCurated } from '../src/learning/curated-maps.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { deriveMap, drawMap, drawPageRoom, pageRoomOf, recordCheck } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { pageGoal, pageLine, pageMap, pageText, sentinel } from './page-room-fixture.mjs';

const hour = 60 * 60 * 1000;
const started = Date.UTC(2026, 11, 1, 9);
const later = (hours) => new Date(started + hours * hour).toISOString();
const judged = { roomId: 'page-1', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' };

/** Answers on the lone room, each `[hours after the first, fields]`, recorded in turn as the server records them. */
function answered(map, answers) {
	const checks = [];
	for (const [hours, fields] of answers) {
		const turn = checks.length + 1;
		const result = recordCheck({ ...judged, ...fields }, { map, checks, reveals: [], submissionId: `s-${turn}`, callId: `c-${turn}`, turn, at: later(hours) });
		assert.equal(result.ok, true, JSON.stringify(result.problems));
		checks.push(result.value);
	}
	return checks;
}

const loneRoom = (map, checks) => deriveMap(map, checks, []).rooms[0];
const ownStep = (room) => room.toClear.steps.find((each) => each.step === 'own').done;

describe('a one-room map from goal words', () => {
	it('a goal and its line draw one room that keeps the exact goal words', () => {
		const goal = 'Explain why a cell placed in fresh water swells while one in brine shrinks.';
		assert.equal(goal.length, 75);
		const question = explainQuestion(goal);
		const drawn = drawPageRoom({ goal, question, line: pageLine });
		assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
		const map = drawn.value;
		assert.equal(map.rooms.length, 1);
		assert.equal(map.rooms[0].goal, undefined);
		assert.equal(map.rooms[0].canDo, goal);
		assert.ok(map.rooms[0].title.length <= 60);
		assert.ok(map.rooms[0].title.endsWith('…'));
		assert.deepEqual([map.goal, map.doors, map.version, map.targetLevel], [goal, [], 1, 4]);
		assert.deepEqual(map.pageRooms, [{ roomId: 'page-1', question, line: pageLine }]);
	});

	it('a short goal is the room title whole, and the longest goal still fits the room', () => {
		assert.equal(pageMap().rooms[0].title, pageGoal);
		const longest = pageMap({ goal: 'g'.repeat(200) });
		assert.deepEqual([longest.goal.length, longest.rooms[0].title.length, longest.rooms[0].canDo.length], [200, 60, 140]);
		assert.ok(longest.rooms[0].canDo.endsWith('…'));
	});

	it('a goal exactly as long as the room title or its aim stays whole there', () => {
		assert.equal(pageMap({ goal: 'g'.repeat(60) }).rooms[0].title, 'g'.repeat(60));
		assert.equal(pageMap({ goal: 'g'.repeat(140) }).rooms[0].canDo, 'g'.repeat(140));
	});

	it('the stored key cannot close a quote or start a new line', () => {
		const { line } = pageMap({ line: 'The page says "water moves"\n toward the salty side\0 of the wall.' }).pageRooms[0];
		assert.equal(line, 'The page says \'water moves\' toward the salty side of the wall.');
	});

	it('refuses goal words or a line that are empty, too short or too long', () => {
		for (const [name, overrides, problem] of [
			['an empty goal', { goal: '  ' }, /goal/],
			['a long goal', { goal: 'g'.repeat(201) }, /goal/],
			['a short line', { line: 'l'.repeat(19) }, /line/],
			['a line that is short once cleaned', { line: `${'l'.repeat(19)}\0\0` }, /line/],
			['a long line', { line: 'l'.repeat(601) }, /line/],
		]) {
			const drawn = drawPageRoom({ goal: pageGoal, question: explainQuestion(pageGoal), line: pageLine, ...overrides });
			assert.equal(drawn.ok, false, name);
			assert.match(drawn.problems.join('\n'), problem, name);
		}
		for (const length of [20, 600]) assert.equal(pageMap({ line: 'l'.repeat(length) }).pageRooms[0].line.length, length);
	});

	it('the page room is found by its id, or as the first, only while its room is on the map', () => {
		const map = pageMap();
		const found = { roomId: 'page-1', title: pageGoal, question: explainQuestion(pageGoal), line: pageLine };
		assert.deepEqual(pageRoomOf(map), found);
		assert.deepEqual(pageRoomOf(map, 'page-1'), found);
		assert.equal(pageRoomOf(map, 'page-2'), undefined);
		assert.equal(pageRoomOf({ ...map, rooms: [{ ...map.rooms[0], id: 'other' }] }), undefined);
		const { pageRooms, ...drafted } = map;
		assert.equal(pageRoomOf(drafted), undefined);
		assert.equal(pageRoomOf(undefined), undefined);
	});

	it('a map with no goal room derives and takes a check', () => {
		const map = pageMap();
		const state = deriveMap(map, [], []);
		assert.deepEqual(state.rooms.map((room) => [room.id, room.open, room.cleared, room.goal]), [['page-1', true, false, false]]);
		assert.equal(answered(map, [[0, {}]])[0].early, false);
		const final = recordCheck({ ...judged, kind: 'final', covers: 'page-1' }, { map, checks: [], reveals: [], submissionId: 's', callId: 'c', turn: 1, at: later(0) });
		assert.equal(final.ok, false);
	});

	it('the lone room clears by the ordinary rule', () => {
		const map = pageMap();
		const right = answered(map, [[0, {}]]);
		assert.equal(nextCheckAt(right), later(24));
		assert.equal(ownStep(loneRoom(map, right)), true);
		const helped = answered(map, [[0, { aided: true, unprompted: false }]]);
		assert.equal(nextCheckAt(helped), later(24));
		assert.equal(ownStep(loneRoom(map, helped)), false);
		assert.equal(nextCheckAt(answered(map, [[0, { result: 'wrong' }]])), later(24));
		assert.equal(loneRoom(map, answered(map, [[0, {}], [21, {}]])).cleared, false);
		assert.equal(loneRoom(map, answered(map, [[0, {}], [24, {}], [48, {}], [72, {}]])).cleared, true);
	});

	it('the line stays on the server', () => {
		const map = pageMap();
		assert.ok(JSON.stringify(map).includes(sentinel));
		assert.equal(pageText.split(sentinel).length, 2);
		const sent = JSON.stringify(mapView(map, answered(map, [[0, {}]])));
		assert.ok(!sent.includes(sentinel));
		assert.ok(!sent.includes('pageRooms'));
	});

	it('a stored page map comes back whole', async () => {
		const store = createSqliteSkillMapStore(':memory:');
		const map = pageMap();
		assert.equal(await store.saveMap('learner:page', map), true);
		assert.deepEqual(await store.latestMap('learner:page', ['learner']), map);
	});

	it('the explain question is the goal words in one fixed frame', () => {
		assert.equal(explainQuestion('Explain why a cell swells.'), 'Give it your best try, in your own words: Explain why a cell swells.');
		assert.equal(explainQuestion(' Explain why a cell swells '), 'Give it your best try, in your own words: Explain why a cell swells.');
	});

	it('a goal typed as a question or with an exclamation mark ends on one full stop', () => {
		for (const end of ['?', '!', '?!', ' ? ', '...', '?.']) {
			assert.equal(explainQuestion(`Why does a cell swell${end}`), 'Give it your best try, in your own words: Why does a cell swell.');
		}
		assert.equal(explainQuestion('Why? Explain the swelling'), 'Give it your best try, in your own words: Why? Explain the swelling.');
	});

	it('is never taken for a library map', () => {
		assert.equal(isCurated(pageMap()), false);
		assert.equal(curatedForMap(pageMap()), undefined);
	});
});

describe('the model drafter cannot make a page room', () => {
	const rooms = ['one', 'two', 'three', 'four'].map((id) => ({ id, title: id, canDo: `Do ${id}`, ...(id === 'four' && { goal: true }) }));
	const drafted = { goal: pageGoal, rooms, doors: ['one', 'two', 'three'].map((from) => ({ from, to: 'four' })) };

	it('drawMap still refuses fewer than four rooms', () => {
		assert.equal(drawMap(drafted).ok, true);
		assert.equal(drawMap({ ...drafted, rooms: rooms.slice(3), doors: [] }).ok, false);
	});

	it('drawMap refuses an input that carries pageRooms', () => {
		const drawn = drawMap({ ...drafted, pageRooms: [{ roomId: 'four', question: 'Why?', line: pageLine }] });
		assert.equal(drawn.ok, false);
		assert.match(drawn.problems.join('\n'), /pageRooms/);
	});
});
