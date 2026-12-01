import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { mapSummary, mapTitle, mapView } from '../src/learning/skill-map-view.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { layoutMap } from '../src/ui/skill-map-layout.ts';

// base-case and call-stack -> recursive-step -> write-recursion (goal); trace-tree hangs off recursive-step too.
const drawn = drawMap({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'trace-tree', title: 'Trace a tree walk', canDo: 'Follow a recursion over a tree' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [
		{ from: 'base-case', to: 'recursive-step' },
		{ from: 'call-stack', to: 'recursive-step' },
		{ from: 'recursive-step', to: 'trace-tree' },
		{ from: 'trace-tree', to: 'write-recursion' },
	],
});
assert.equal(drawn.ok, true);
const map = drawn.value;

function checksFor(answers) {
	const checks = [];
	answers.forEach((fields, turn) => {
		const result = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
			{ map, checks, reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn, at: new Date(Date.UTC(2026, 10, 30, 0, turn)).toISOString() });
		assert.equal(result.ok, true, JSON.stringify(result.problems));
		checks.push(result.value);
	});
	return checks;
}

const room = (view, id) => view.rooms.find((each) => each.id === id);

test('a new map names open rooms and the goal, and hides fogged rooms', () => {
	const view = mapView(map, []);
	assert.equal(view.clearedCount, 0);
	assert.deepEqual(view.rooms.map((each) => [each.id, each.state]), [
		['base-case', 'open'], ['call-stack', 'open'], ['recursive-step', 'later'], ['trace-tree', 'fogged'], ['write-recursion', 'fogged'],
	]);
	assert.equal(room(view, 'trace-tree').title, undefined, 'a fogged room keeps its name hidden');
	assert.equal(room(view, 'trace-tree').level, undefined, 'and its level');
	assert.equal(room(view, 'write-recursion').title, 'Write a recursion', 'the goal stays named');
	assert.equal(room(view, 'recursive-step').title, 'Recursive step', 'a room suggested later, next to an open one, is named');
});

test('cleared rooms, the trail, help and you-are-here come from the checks', () => {
	const view = mapView(map, checksFor([
		// Practice raises a level one step per check, so four counting answers reach level 4.
		{ roomId: 'base-case' },
		{ roomId: 'base-case', kind: 'apply', unprompted: false },
		{ roomId: 'base-case', kind: 'explain' },
		{ roomId: 'base-case', kind: 'predict' },
		{ roomId: 'call-stack', aided: true },
	]));
	assert.equal(room(view, 'base-case').state, 'cleared');
	assert.equal(room(view, 'base-case').level, 4);
	assert.equal(room(view, 'call-stack').state, 'open');
	assert.equal(room(view, 'call-stack').helped, true);
	assert.equal(room(view, 'call-stack').here, true);
	assert.equal(room(view, 'base-case').here, false);
	assert.deepEqual(view.rooms.filter((each) => each.visited).map((each) => each.id), ['base-case', 'call-stack']);
	assert.equal(view.clearedCount, 1);
});

test('a fogged room the learner already answered in is named, and still opens nothing', () => {
	const view = mapView(map, checksFor([{ roomId: 'trace-tree' }]));
	assert.equal(room(view, 'trace-tree').state, 'later');
	assert.equal(room(view, 'trace-tree').title, 'Trace a tree walk');
	assert.equal(room(view, 'write-recursion').state, 'fogged');
});

test('the layout puts the goal alone on top and foundations on the bottom row', () => {
	const layout = layoutMap(mapView(map, []));
	const row = Object.fromEntries(layout.rooms.map((each) => [each.id, each.row]));
	assert.equal(layout.rows, 4);
	assert.deepEqual(row, { 'write-recursion': 0, 'trace-tree': 1, 'recursive-step': 2, 'base-case': 3, 'call-stack': 3 });
	const bottom = layout.rooms.filter((each) => each.row === 3).map((each) => each.x);
	assert.ok(bottom.every((x) => x > 0 && x < 100) && bottom[0] < bottom[1], 'two rooms share a row, spread across it');
});

test('GET :id/map returns null with judging off or before a map, and the view after', async () => {
	const conversationId = 'guest_11111111-1111-4111-8111-111111111111:conv';
	const get = async (store) => {
		const app = new Hono();
		mountSkillMapRoute(app, store);
		const response = await app.request(`/${encodeURIComponent(conversationId)}/map`);
		assert.equal(response.headers.get('Cache-Control'), 'no-store');
		return response.json();
	};
	assert.deepEqual(await get(undefined), { map: null, off: true }, 'judging off: the page stops asking');
	const store = createSqliteSkillMapStore(':memory:');
	try {
		assert.deepEqual(await get(store), { map: null });
		await store.saveMap(conversationId, map);
		for (const check of checksFor([{ roomId: 'base-case' }])) await store.recordCheck(conversationId, check);
		const { map: view } = await get(store);
		assert.equal(view.goal, 'Write recursive functions');
		assert.equal(room(view, 'base-case').here, true);
		assert.equal(room(view, 'trace-tree').title, undefined);
	} finally {
		await store.close();
	}
});

test('the title is the goal room\'s name, and the summary counts checked rooms, not only cleared ones', () => {
	const fresh = mapView(map, []);
	assert.equal(mapTitle(fresh), 'Write a recursion', 'the short room name, not the goal sentence');
	assert.equal(mapSummary(fresh), '0 of 5 rooms cleared. 2 doors are open.');
	const once = mapView(map, checksFor([{ roomId: 'base-case' }]));
	assert.equal(mapSummary(once), '0 of 5 rooms cleared. 1 more checked. 2 doors are open.', 'one answer shows on the page');
	const view = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack' }]));
	assert.match(mapSummary(view), /^0 of 5 rooms cleared\. 2 more checked\./);
});
