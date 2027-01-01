import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { curatedById } from '../src/learning/curated-maps.ts';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { checkQuestion, checkTimeWords, practiceLine, clearStepWords, evidenceSentence, listingOf, roomCount, mapNews, mapProgress, myMapsParts, otherMaps, railAfterRead, railAfterSend, readyToCheck, mapSummary, mapTitle, mapView, nextCheckWords, practiceOpener, previewRooms, roomGroups, startRoom, toClearLine } from '../src/learning/skill-map-view.ts';
import { appConfig } from '../src/config/app.config.ts';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { createRateLimiter } from '../src/server/rate-limit.ts';
import { mintSessionUserId, writeSessionCookie } from '../src/server/session.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { mountMapListRoute, mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { pageLine, pageMap } from './page-room-fixture.mjs';
import { freeX, layoutMap, legendKeys, placeRooms, routeDoor } from '../src/ui/skill-map-layout.ts';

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
			{ map, checks, reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn, at: new Date(Date.UTC(2026, 10, 30, turn * 12)).toISOString() });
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
	assert.equal(room(view, 'trace-tree').marks, undefined, 'and its answers');
	assert.deepEqual(room(view, 'base-case').marks, [], 'an open room with no answers has no marks yet');
	assert.equal(room(view, 'write-recursion').title, 'Write a recursion', 'the goal stays named');
	assert.equal(room(view, 'recursive-step').title, 'Recursive step', 'a room suggested later, next to an open one, is named');
});

// Map cards build, step 7 (2026-12-15): the map card's back face lists every room the learner can see, grouped by what
// to do there, in this order. A fogged room has no name, so the back counts those; the goal stays named. Failure cases
// (Emil critique of the jam boards): open rooms and cleared rooms that are not due were left off the list.
test('All rooms groups the rooms by what to do there: here, ready to check, open, later, unexplored, then cleared', () => {
	const ids = (groups) => groups.map(({ key, rooms, hidden }) => [key, rooms.map((each) => each.id), ...(hidden ? [hidden] : [])]);
	assert.deepEqual(ids(roomGroups(mapView(map, []), Date.UTC(2026, 11, 2))), [
		['open', ['base-case', 'call-stack']], ['later', ['recursive-step']], ['fogged', ['write-recursion'], 1]]);
	const answered = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'base-case', kind: 'apply', unprompted: false },
		{ roomId: 'base-case', kind: 'explain' }, { roomId: 'base-case', kind: 'predict' }, { roomId: 'call-stack', aided: true }]));
	assert.deepEqual(ids(roomGroups(answered, Date.UTC(2026, 11, 2))), [
		['here', ['call-stack']], ['later', ['recursive-step']], ['fogged', ['write-recursion'], 1], ['cleared', ['base-case']]]);
	// Once base-case's check comes round it is ready to check; the room the learner is in stays "here" though due too.
	assert.deepEqual(ids(roomGroups(answered, Date.UTC(2027, 0, 1))), [
		['here', ['call-stack']], ['due', ['base-case']], ['later', ['recursive-step']], ['fogged', ['write-recursion'], 1]]);
	// Every room is on the back once: named in its group, or counted among the unexplored.
	const groups = roomGroups(answered, Date.UTC(2027, 0, 1));
	assert.equal(groups.reduce((sum, { rooms, hidden = 0 }) => sum + rooms.length + hidden, 0), map.rooms.length);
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
	assert.deepEqual(room(view, 'base-case').marks, ['own', 'own', 'own', 'own']);
	assert.equal(room(view, 'base-case').lastTried, '2026-12-01T12:00:00.000Z');
	assert.deepEqual(room(view, 'call-stack').marks, ['helped']);
	assert.ok(view.rooms.every((each) => !('level' in each)), 'the page shows no levels until the grader is proven');
	assert.equal(room(view, 'call-stack').state, 'open');
	assert.equal(room(view, 'call-stack').helped, true);
	assert.equal(room(view, 'call-stack').here, true);
	assert.equal(room(view, 'base-case').here, false);
	assert.deepEqual(view.rooms.filter((each) => each.visited).map((each) => each.id), ['base-case', 'call-stack']);
	assert.equal(view.clearedCount, 1);
});

test('answers that lean on a hint do not clear the room, though the page has no reveals to read', () => {
	const practice = [{ roomId: 'base-case' }, { roomId: 'base-case', kind: 'apply', unprompted: false },
		{ roomId: 'base-case', kind: 'explain' }, { roomId: 'base-case', kind: 'predict' }];
	assert.equal(room(mapView(map, checksFor(practice)), 'base-case').state, 'cleared');
	// The tutor's hint names no room, so the answer right after it is stored aided, and the help stays on base-case.
	const hinted = mapView(map, checksFor([{ roomId: 'base-case', aided: true }, ...practice]));
	assert.equal(room(hinted, 'base-case').state, 'open');
	assert.equal(hinted.clearedCount, 0);
});

test('a room the learner already answered in is never suggested later (#392)', () => {
	const view = mapView(map, checksFor([{ roomId: 'recursive-step' }, { roomId: 'base-case' }]));
	assert.equal(room(view, 'recursive-step').here, false, 'not hidden by the you-are-here mark');
	assert.equal(room(view, 'recursive-step').state, 'open');
});

test('a fogged room the learner already answered in is named, and still opens nothing', () => {
	const view = mapView(map, checksFor([{ roomId: 'trace-tree' }]));
	assert.equal(room(view, 'trace-tree').state, 'open', 'answered, so not suggested later (#392)');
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

test('a room alone in its row sits in the middle, name right; two face out from 40% and 60%; three or more share the row, names under', () => {
	const room = (id) => ({ id });
	const doors = [['a', 'goal'], ['b', 'goal'], ['c', 'a'], ['d', 'a'], ['e', 'b']].map(([from, to]) => ({ from, to }));
	const places = Object.fromEntries(placeRooms({ rooms: ['goal', 'a', 'b', 'c', 'd', 'e'].map(room), doors }).map((place) => [place.id, place]));
	assert.deepEqual([places.goal.x, places.goal.side, places.goal.count], [50, 'right', 1]);
	assert.deepEqual([places.a, places.b].map((place) => [place.x, place.side]), [[40, 'left'], [60, 'right']]);
	assert.deepEqual(['c', 'd', 'e'].map((id) => [Math.round(places[id].x), places[id].side, places[id].count]), [[17, 'below', 3], [50, 'below', 3], [83, 'below', 3]]);
});

test('a door leaves the upper stone straight down past its own name, turns in the strip, and enters the lower stone from above', () => {
	// Rows in pixels: the stones' centre line, how far the tallest name reaches below it, and what the rooms cover.
	const rows = [{ y: 28, below: 40, spans: [[130, 170]] }, { y: 120, below: 30, spans: [[0, 80]] }];
	// Down from 68 (the upper row's names end) to 106 (the lower stone's top), turning at the strip's middle, 87.
	assert.equal(routeDoor(rows, 300, { row: 0, x: 150 }, { row: 1, x: 40 }), 'M 150 28 L 150 68 C 150 87 40 87 40 106 L 40 120');
});

// Map cards build, 2026-12-14: on Engineering AI agents the door from Context window to Retrieval ran under
// Workflow or agent, a room it does not enter, because doors went straight from stone to stone.
test('a door crosses a row it skips at a free gap, never under a room it does not enter', () => {
	const rows = [{ y: 28, below: 20, spans: [[120, 180]] }, { y: 100, below: 40, spans: [[110, 200]] }, { y: 210, below: 20, spans: [[130, 170]] }];
	const path = routeDoor(rows, 300, { row: 0, x: 150 }, { row: 2, x: 150 });
	const crossing = [...path.matchAll(/L ([\d.]+) ([\d.]+)/gu)].map(([, x, y]) => ({ x: Number(x), y: Number(y) }))
		.filter(({ y }) => y > rows[1].y - 14 && y <= rows[1].y + rows[1].below);
	assert.ok(crossing.length > 0, path);
	for (const { x } of crossing) assert.ok(x <= 110 - 8 || x >= 200 + 8, `crosses the skipped row at ${x}, clear of the room there (${path})`);
	// A gap too narrow to choose a point in is crossed at its middle.
	assert.equal(freeX([[0, 100], [130, 300]], 300, 120), 115);
	// The nearest gap wins, and the door keeps 10px from its edges.
	assert.equal(freeX([[100, 200]], 300, 150), 82);
	assert.equal(freeX([[100, 200]], 300, 40), 40);
});

test('the legend keys only the marks the map draws, where you are first', () => {
	const room = (id, state, extra = {}) => ({ id, state, here: false, visited: false, helped: false, title: id, ...extra });
	const doors = [{ from: 'a', to: 'b' }, { from: 'b', to: 'c' }, { from: 'c', to: 'd' }];
	// A new map: one open door, the rest waiting. No Here, Cleared, help or trail yet.
	assert.deepEqual(legendKeys({ rooms: [room('a', 'open'), room('b', 'later'), room('c', 'fogged', { title: undefined }), room('d', 'later')], doors }, new Set()),
		['open', 'later', 'fogged']);
	// The room the learner is in draws as the bullseye, so it is no key for "open".
	assert.deepEqual(legendKeys({ rooms: [room('a', 'open', { here: true }), room('b', 'later'), room('c', 'later'), room('d', 'later')], doors }, new Set()),
		['here', 'later']);
	// Further on: every mark is drawn, so every key shows, in reading order.
	assert.deepEqual(legendKeys({ rooms: [room('a', 'cleared', { visited: true }), room('b', 'open', { visited: true, here: true, helped: true }),
		room('c', 'open'), room('d', 'fogged', { title: undefined })], doors }, new Set(['a'])),
	['here', 'due', 'open', 'cleared', 'fogged', 'help', 'trail']);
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
		assert.equal(mapTitle(view), 'Write a recursion', 'a map the tutor drew, never renamed, keeps its goal room\'s name');
		assert.deepEqual([view.course, view.field, view.hook], [undefined, undefined, undefined], 'a drafted map has no course, field or question');
	} finally {
		await store.close();
	}
});

test('the title is the goal room\'s name, and the summary names the room in play, then the count once a room clears', () => {
	const fresh = mapView(map, []);
	assert.equal(mapTitle(fresh), 'Write a recursion', 'the short room name, not the goal sentence');
	const sameDay = Date.UTC(2026, 10, 30, 1);
	assert.equal(mapSummary(fresh, sameDay), 'Start with Base case.');
	const once = mapView(map, checksFor([{ roomId: 'base-case' }]));
	assert.equal(mapSummary(once, sameDay), 'Working on Base case.', 'no "0 of 5" before anything clears');
	const cleared = mapView(map, checksFor(['recall', 'apply', 'explain', 'predict'].map((kind) => ({ roomId: 'base-case', kind }))));
	assert.equal(room(cleared, 'base-case').state, 'cleared');
	assert.match(mapSummary(cleared, sameDay), /1 of 5 rooms cleared\.$/);
});

test('each answered room carries its next check, and a room that is due leads the summary', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack', result: 'wrong' }]));
	assert.equal(room(view, 'base-case').nextCheckAt, '2026-12-01T00:00:00.000Z', 'a day after the answer');
	assert.equal(room(view, 'call-stack').nextCheckAt, '2026-12-01T12:00:00.000Z');
	assert.equal(room(view, 'recursive-step').nextCheckAt, undefined, 'no answers, no date');
	assert.equal(mapSummary(view, Date.UTC(2026, 10, 30, 13)), 'Working on Call stack.', 'nothing due yet');
	assert.equal(mapSummary(view, Date.UTC(2026, 11, 1, 1)), 'Ready to check: Base case. Try it without help.');
	assert.equal(mapSummary(view, Date.UTC(2026, 11, 2)), 'Ready to check: Base case and Call stack. Try them without help.');
});

test('the map opens on a room that is due for a check, else on the room the learner is in', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack', result: 'wrong' }]));
	assert.equal(startRoom(view, Date.UTC(2026, 10, 30, 13)), 'call-stack', 'nothing due: here');
	assert.equal(startRoom(view, Date.UTC(2026, 11, 1, 1)), 'base-case', 'base-case is due, though the learner is in call-stack');
	const bothDue = Date.UTC(2026, 11, 2);
	assert.equal(startRoom(view, bothDue), 'base-case', 'normal opens use map order');
	assert.equal(startRoom(view, bothDue, 'call-stack'), 'call-stack', 'the offered room is still due');
	assert.equal(startRoom(view, bothDue, 'missing'), 'base-case');
	assert.equal(startRoom(view, Date.UTC(2026, 11, 1, 1), 'call-stack'), 'base-case', 'the offered room is not due');
	// A map with no answers yet opens on its first open room, the room the shelf's "Start with" named before
	// the map page took it over (map consolidation, 2026-12-11).
	assert.equal(startRoom(mapView(map, []), 0), 'base-case');
});

test('GET :id/map counts a signed-in visit from the guest-drawn home too, using the session\'s ids (Astra, Alpha 1)', async () => {
	const guest = 'guest_55555555-5555-4555-8555-555555555555';
	const user = 'user_66666666-6666-4666-8666-666666666666';
	const home = `${guest}:home`;
	const visit = `${user}:visit`;
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store, async () => [], undefined, async () => [user, guest]);
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map?whole=1`)).json()).map;
	try {
		await store.saveMap(home, map);
		const [first] = checksFor([{ roomId: 'base-case' }]);
		await store.recordCheck(home, first);
		await store.linkMap(visit, home, 'base-case');
		const [, second] = checksFor([{ roomId: 'base-case' }, { roomId: 'base-case', result: 'wrong' }]);
		await store.recordCheck(visit, { ...second, submissionId: 'v1' });
		const states = (view) => view.rooms.map((each) => [each.id, each.state, each.marks ?? [], each.nextCheckAt ?? null]);
		assert.deepEqual(states(await get(home)), states(await get(visit)), 'one learner, one map, whichever conversation opens it');
	} finally {
		await store.close();
	}
});

test('POST :id/map/link starts a new conversation on a room of the learner\'s map, and GET shows that map', async () => {
	const owner = 'guest_11111111-1111-4111-8111-111111111111';
	const home = `${owner}:home`;
	const practice = `${owner}:practice`;
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store);
	const link = (id, body) => app.request(`/${encodeURIComponent(id)}/map/link`, { method: 'POST', body: JSON.stringify(body),
		headers: { 'Content-Type': 'application/json' } });
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map;
	try {
		await store.saveMap(home, map);
		for (const check of checksFor([{ roomId: 'base-case' }])) await store.recordCheck(home, check);
		assert.equal((await link(practice, { from: home, roomId: 'not-a-room' })).status, 400);
		assert.equal((await link(practice, { from: 'guest_22222222-2222-4222-8222-222222222222:theirs', roomId: 'base-case' })).status, 400,
			'only a map of the same learner');
		assert.equal((await link(practice, { roomId: 'base-case' })).status, 400);
		assert.equal((await link(home, { from: home, roomId: 'base-case' })).status, 400, 'not onto itself');
		assert.equal(await get(practice), null, 'before the link the new conversation has no map');
		const linked = await link(practice, { from: home, roomId: 'call-stack' });
		assert.equal(linked.status, 200);
		assert.equal((await link(practice, { from: home, roomId: 'call-stack' })).status, 200,
			'the same link again is a success: a slow request sent twice still opens the room (Home desk, prod 2026-12-14)');
		assert.equal((await link(practice, { from: home, roomId: 'base-case' })).status, 409, 'a conversation keeps its first link');
		const view = await get(practice);
		assert.equal(view.goal, 'Write recursive functions');
		assert.equal(room(view, 'base-case').visited, true, 'the earlier conversation\'s answer shows');
		// One map in both conversations; only "here" differs: the practice conversation is in the room it opened at.
		const strip = (view) => ({ ...view, rooms: view.rooms.map(({ here, ...rest }) => rest) });
		assert.deepEqual(strip(await get(practice)), strip(await get(home)), 'both conversations show one map');
		assert.deepEqual(view.rooms.filter((entry) => entry.here).map((entry) => entry.id), ['call-stack'], 'the practice conversation is in its room');
		assert.deepEqual((await get(home)).rooms.filter((entry) => entry.here).map((entry) => entry.id), ['base-case'], 'the map\'s own conversation is unchanged');
	} finally {
		await store.close();
	}
	const off = new Hono();
	mountSkillMapRoute(off, undefined);
	assert.equal((await off.request(`/${encodeURIComponent(practice)}/map/link`, { method: 'POST', body: '{}' })).status, 404);
});

test('a conversation begun at a room of a map is in that room until it has its own answer', async () => {
	const owner = 'guest_33333333-3333-4333-8333-333333333333';
	const home = `${owner}:recursion`;
	const begun = `${owner}:begun`;
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store);
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map;
	const curatedMap = { ...curatedById('recursion').map, goal: 'My own recursion' };
	try {
		await store.saveMap(home, curatedMap);
		// Placement answered base-case then call-stack; the learner chose recursive-step.
		for (const [turn, roomId] of ['base-case', 'call-stack'].entries()) {
			const check = recordCheck({ roomId, kind: 'placement', unprompted: false, aided: false, result: 'correct', response: 'free' },
				{ map: curatedMap, checks: await store.mapChecks(home, [owner]), reveals: [], submissionId: `p${turn}`, callId: `p${turn}`, turn,
					at: new Date(Date.UTC(2026, 11, 5, turn)).toISOString() });
			assert.equal(check.ok, true, JSON.stringify(check.problems));
			await store.recordCheck(home, check.value);
		}
		await store.linkMap(begun, home, 'recursive-step');
		assert.deepEqual((await get(begun)).rooms.filter((entry) => entry.here).map((entry) => entry.id), ['recursive-step']);
		assert.deepEqual((await get(home)).rooms.filter((entry) => entry.here).map((entry) => entry.id), ['call-stack'], 'the map\'s own conversation is unchanged');
		// Both conversations name the map's own id, so the map page can rename or archive the map from either.
		assert.deepEqual([(await get(begun)).id, (await get(home)).id], [home, home]);
		await store.saveMapName(home, { title: 'Recursion for my exam', archived: false });
		assert.equal(mapTitle(await get(begun)), 'Recursion for my exam');
	} finally {
		await store.close();
	}
});

test('the map opened as itself, from Your maps, Home or the switcher, puts the learner where its card does', async () => {
	// Final dogfood of the map cards (2026-12-15): after placement ended on Call stack and the learner chose "Start with
	// Recursive step", the card on Your maps and the map opened from it said Call stack, while the room's own map said Recursive step.
	const owner = 'guest_55555555-5555-4555-8555-555555555555';
	const home = `${owner}:recursion`;
	const begun = `${owner}:begun`;
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store);
	const hereOf = async (id, query = '') => (await (await app.request(`/${encodeURIComponent(id)}/map${query}`)).json()).map.rooms
		.filter((entry) => entry.here).map((entry) => entry.id);
	const curatedMap = { ...curatedById('recursion').map, goal: 'My own recursion' };
	try {
		await store.saveMap(home, curatedMap);
		// As on the walk: Base case solid, Recursive step partly there, then "I don't know yet" on Call stack.
		for (const [turn, [roomId, result]] of [['base-case', 'correct'], ['recursive-step', 'partial'], ['call-stack', 'wrong']].entries()) {
			const check = recordCheck({ roomId, kind: 'placement', unprompted: false, aided: false, result, response: 'free' },
				{ map: curatedMap, checks: await store.mapChecks(home, [owner]), reveals: [], submissionId: `p${turn}`, callId: `p${turn}`, turn,
					at: new Date(Date.UTC(2026, 11, 5, turn)).toISOString() });
			assert.equal(check.ok, true, JSON.stringify(check.problems));
			await store.recordCheck(home, check.value);
		}
		await store.linkMap(begun, home, 'recursive-step');
		assert.deepEqual(await hereOf(home, '?whole=1'), ['recursive-step'], 'the map itself: the room the learner started');
		assert.deepEqual((await store.listMaps([owner]))[0].next, { id: 'recursive-step', title: 'Recursive step',
			canDo: room(mapView(curatedMap, []), 'recursive-step').canDo, here: true }, 'as its card on Your maps says');
		assert.deepEqual(await hereOf(begun), ['recursive-step'], 'as the room\'s own map says');
		assert.deepEqual(await hereOf(home), ['call-stack'], 'the map\'s own conversation is unchanged');
	} finally {
		await store.close();
	}
});

test('a conversation opened at a room of a drafted map is in that room until it has its own answer', async () => {
	// On prod (2026-12-14) Home's Start the check opened a due room of a drafted map, and the map marked the room of
	// the map's latest answer instead of the room the question was about.
	const owner = 'guest_44444444-4444-4444-8444-444444444444';
	const home = `${owner}:drafted`;
	const opened = `${owner}:opened`;
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store);
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map;
	const hereOf = async (id) => (await get(id)).rooms.filter((entry) => entry.here).map((entry) => entry.id);
	try {
		await store.saveMap(home, map);
		for (const check of checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack' }])) await store.recordCheck(home, check);
		await store.linkMap(opened, home, 'base-case');
		assert.deepEqual(await hereOf(opened), ['base-case'], 'the opened room, not the latest answer\'s room');
		assert.deepEqual(await hereOf(home), ['call-stack'], 'the map\'s own conversation is unchanged');
		const answer = recordCheck({ roomId: 'recursive-step', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
			{ map, checks: await store.mapChecks(home, [owner]), reveals: [], submissionId: 'o0', callId: 'o0', turn: 0,
				at: new Date(Date.UTC(2026, 11, 14)).toISOString() });
		assert.equal(answer.ok, true, JSON.stringify(answer.problems));
		await store.recordCheck(opened, answer.value);
		assert.deepEqual(await hereOf(opened), ['recursive-step'], 'once the learner answers here, here follows that answer');
	} finally {
		await store.close();
	}
});

test('the practice opener names the room, the map and what the learner wants to do, in their voice', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }]));
	assert.equal(practiceOpener(view, room(view, 'call-stack')),
		'I want to practice "Call stack" from my map for Write a recursion. By the end I want to trace the calls a recursion makes.');
	assert.match(practiceOpener(view, { title: 'SQL joins', canDo: 'SQL joins two tables.' }), /I want to SQL joins two tables\.$/, 'an acronym keeps its case');
});

test('GET /api/maps lists only the session learner\'s maps and their guest aliases, and 404s with maps off', async () => {
	const secret = 'synthetic-map-list-secret-0123456789abcdef';
	const authDb = createSqliteAuthDb(':memory:');
	const store = createSqliteSkillMapStore(':memory:');
	const appWith = (mapStore) => {
		const app = new Hono();
		app.post(appConfig.sessionPath, async (c) => c.json({ userId: await mintSessionUserId(c, secret, {}, authDb) }));
		// Test-only stand-in for the OAuth signup: the guest id becomes an account.
		app.post('/test/register', async (c) => {
			const { userId } = await c.req.json();
			await authDb.createUser(userId, `${userId}@example.com`);
			await writeSessionCookie(c, userId, secret, {}, 'registered');
			return c.json({});
		});
		mountMapListRoute(app, { secret, rateLimiter: createRateLimiter({ windowMs: 1_000, max: 120 }), authDb, store: mapStore });
		return app;
	};
	const app = appWith(store);
	const guest = async () => {
		const response = await app.request(appConfig.sessionPath, { method: 'POST' });
		return { userId: (await response.json()).userId, cookie: response.headers.get('set-cookie').split(';')[0] };
	};
	const list = (target, learner) => target.request(appConfig.mapsPath, { headers: learner ? { cookie: learner.cookie } : {} });
	try {
		const [learner, earlier, stranger] = [await guest(), await guest(), await guest()];
		// A map left by the one-card trial (skill-map-route.ts), even one that is not archived: a visit from here could earn a check.
		await store.saveMap(`${learner.userId}:one-card`, map, new Date(Date.UTC(2026, 11, 4)));
		await store.saveMap(`${learner.userId}:mine`, map, new Date(Date.UTC(2026, 11, 1)));
		await store.saveMap(`${earlier.userId}:before`, map, new Date(Date.UTC(2026, 11, 2)));
		await store.saveMap(`${stranger.userId}:theirs`, map, new Date(Date.UTC(2026, 11, 3)));
		const mine = await list(app, learner);
		assert.equal(mine.status, 200);
		assert.equal(mine.headers.get('Cache-Control'), 'no-store');
		assert.deepEqual((await mine.json()).maps, [{ id: `${learner.userId}:mine`, title: 'Write a recursion', cleared: 0, rooms: 5, due: [],
			lastActiveAt: new Date(Date.UTC(2026, 11, 1)).toISOString(), shape: listingOf(mapView(map, []), 0).shape,
			start: listingOf(mapView(map, []), 0).start, next: listingOf(mapView(map, []), 0).next }], 'another learner\'s map is never listed');
		const registered = await app.request('/test/register', { method: 'POST', body: JSON.stringify({ userId: learner.userId }) });
		learner.cookie = registered.headers.get('set-cookie').split(';')[0];
		await authDb.createAlias(earlier.userId, learner.userId);
		assert.deepEqual((await (await list(app, learner)).json()).maps.map((row) => row.id),
			[`${earlier.userId}:before`, `${learner.userId}:mine`], 'a guest alias\'s map joins the list');
		assert.equal((await list(app, undefined)).status, 401);
		assert.equal((await list(appWith(undefined), learner)).status, 404, 'maps off');
	} finally {
		await store.close();
		await authDb.close();
	}
});

test('after sign-in, Practice this room works on a map drawn as a guest, and only for that learner\'s aliases', async () => {
	const guest = 'guest_11111111-1111-4111-8111-111111111111';
	const learner = 'guest_33333333-3333-4333-8333-333333333333';
	const guestMap = `${guest}:home`;
	const practice = `${learner}:practice`;
	const store = createSqliteSkillMapStore(':memory:');
	const appFor = (aliases) => {
		const app = new Hono();
		mountSkillMapRoute(app, store, async (userId) => userId === learner ? aliases : []);
		return app;
	};
	const link = (app, body) => app.request(`/${encodeURIComponent(practice)}/map/link`, { method: 'POST', body: JSON.stringify(body),
		headers: { 'Content-Type': 'application/json' } });
	try {
		await store.saveMap(guestMap, map);
		for (const check of checksFor([{ roomId: 'base-case' }])) await store.recordCheck(guestMap, check);
		assert.equal((await link(appFor([]), { from: guestMap, roomId: 'call-stack' })).status, 400, 'not without the alias');
		assert.equal((await link(appFor([guest]), { from: guestMap, roomId: 'call-stack' })).status, 200);
		const view = (await (await appFor([guest]).request(`/${encodeURIComponent(practice)}/map`)).json()).map;
		assert.equal(view?.goal, 'Write recursive functions', 'the practice conversation shows the guest map');
		assert.equal(room(view, 'base-case').visited, true, 'with the answer given as a guest');
	} finally {
		await store.close();
	}
});

// /card.html is gone, but its learners' maps stay stored. An ordinary visit to one could earn a check from practice.
test('no visit starts on a map left by the one-card trial', async () => {
	const learner = 'learner-card';
	const [trial, visit] = [`${learner}:one-card`, `${learner}:fresh`];
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountSkillMapRoute(app, store);
	const link = (from) => app.request(`/${encodeURIComponent(visit)}/map/link`, { method: 'POST', body: JSON.stringify({ from, roomId: 'base-case' }),
		headers: { 'Content-Type': 'application/json' } });
	try {
		for (const home of [trial, `${learner}:mine`]) await store.saveMap(home, map);
		await store.linkMap(`${trial}-1`, trial, 'base-case', new Date(), 'practice');
		for (const from of [trial, `${trial}-1`]) assert.equal((await link(from)).status, 400, from);
		assert.equal(await store.linkMode(visit, [learner]), undefined);
		assert.equal((await link(`${learner}:mine`)).status, 200, 'the same visit to an ordinary map starts');
	} finally {
		await store.close();
	}
});

// Prod walk, 2026-12-19: two wrong answers after the reading and a full answer read "2 with help" on the map, as if
// they were right with help. A miss after help says the miss first, and keeps the help (Jon's pick).
test('a wrong or partly right answer after help says so, and keeps the help', () => {
	const view = mapView(map, checksFor([
		{ roomId: 'base-case', result: 'wrong', aided: true, unprompted: false },
		{ roomId: 'base-case', result: 'partial', aided: true, unprompted: false },
		{ roomId: 'base-case', aided: true, unprompted: false },
	]));
	assert.deepEqual(room(view, 'base-case').marks, ['notYetHelped', 'partlyHelped', 'helped']);
	assert.equal(evidenceSentence(room(view, 'base-case').marks),
		'3 answers: 1 partly there, with help; 1 with help; 1 not there yet, with help.', 'a semicolon keeps each count apart');
	assert.equal(evidenceSentence(['notYetHelped'], true), '1 answer: 1 not there yet, after the reading.');
});

// Someone who says they don't know gave no answer, so nothing may say how close their answer was (live check, 2026-12-29).
test('after "I don\'t know yet" the map says so, helped or not, and never "not there yet"', () => {
	const gave = { roomId: 'base-case', result: 'wrong', dontKnow: true };
	const before = mapView(map, []);
	for (const aided of [true, false]) {
		const after = mapView(map, checksFor([{ ...gave, aided }]));
		assert.deepEqual(room(after, 'base-case').marks, ['unknown']);
		assert.deepEqual(mapNews(before, after), { roomId: 'base-case', text: 'Last answer: didn’t know yet' });
	}
	const both = mapView(map, checksFor([{ roomId: 'base-case' }, { ...gave, aided: true }]));
	assert.equal(evidenceSentence(room(both, 'base-case').marks), '2 answers: 1 on your own, 1 didn’t know yet.');
	assert.deepEqual(room(mapView(map, checksFor([{ ...gave, kind: 'placement' }])), 'base-case').marks, ['placedNew'], 'a starting question keeps its own words');
});

test('a room shows one mark per standing answer, in plain words', () => {
	const view = mapView(map, checksFor([
		{ roomId: 'base-case' },
		{ roomId: 'base-case', result: 'partial', unprompted: false },
		{ roomId: 'base-case', result: 'wrong', unprompted: false },
		{ roomId: 'base-case', aided: true, unprompted: false },
	]));
	assert.deepEqual(room(view, 'base-case').marks, ['own', 'partly', 'notYet', 'helped']);
	assert.equal(evidenceSentence(room(view, 'base-case').marks), '4 answers: 1 on your own, 1 partly there, 1 with help, 1 not there yet.');
	assert.equal(evidenceSentence(['own']), '1 answer: 1 on your own.');
	assert.equal(evidenceSentence([]), 'No answers here yet.');
});

test('a right card pick with no sound reason earns no credit, so it never reads "on your own"', () => {
	const view = mapView(map, checksFor([
		{ roomId: 'base-case', response: 'card', unprompted: false },
		{ roomId: 'base-case', response: 'card', reasoned: false, unprompted: false },
	]));
	assert.equal(room(view, 'base-case').toClear.steps.find((each) => each.step === 'own').done, false);
	assert.deepEqual(room(view, 'base-case').marks, ['picked', 'picked']);
	assert.equal(evidenceSentence(room(view, 'base-case').marks), '2 answers: 2 picked right.');
	const reasoned = mapView(map, checksFor([{ roomId: 'base-case', response: 'card', reasoned: true, unprompted: false }]));
	assert.equal(room(reasoned, 'base-case').toClear.steps.find((each) => each.step === 'own').done, true);
	assert.deepEqual(room(reasoned, 'base-case').marks, ['own']);
});

test('map news names a fresh answer mark, or a cleared room, on its room', () => {
	const answers = [
		{ roomId: 'base-case' },
		{ roomId: 'base-case', kind: 'apply', unprompted: false },
		{ roomId: 'base-case', kind: 'explain' },
		{ roomId: 'call-stack', aided: true },
	];
	const views = [0, 1, 3, 4].map((count) => mapView(map, checksFor(answers.slice(0, count))));
	assert.equal(mapNews(views[0], views[0]), undefined, 'nothing changed, nothing to say');
	assert.deepEqual(mapNews(views[0], views[1]), { roomId: 'base-case', text: 'Last answer: on your own' });
	assert.deepEqual(mapNews(views[2], views[3]), { roomId: 'call-stack', text: 'Last answer: with help' });
	const cleared = mapView(map, checksFor([...answers.slice(0, 3), { roomId: 'base-case', kind: 'predict' }]));
	assert.equal(room(cleared, 'base-case').state, 'cleared');
	assert.deepEqual(mapNews(views[2], cleared), { roomId: 'base-case', text: 'Cleared' }, 'a cleared room wins over its new mark');
	const both = mapView(map, checksFor([...answers.slice(0, 3), { roomId: 'base-case', kind: 'predict' },
		...['recall', 'apply', 'explain', 'predict'].map((kind) => ({ roomId: 'call-stack', kind }))]));
	const before = mapView(map, checksFor([...answers.slice(0, 3), { roomId: 'base-case', kind: 'predict' },
		...['recall', 'apply', 'explain'].map((kind) => ({ roomId: 'call-stack', kind }))]));
	assert.deepEqual(mapNews(before, both), { roomId: 'call-stack', text: 'Cleared' });
});

test('rail news belongs to one answer: the next answer takes it down until its own mark lands', () => {
	const answers = [{ roomId: 'call-stack', aided: true }, { roomId: 'call-stack' }];
	const [none, helped, own] = [0, 1, 2].map((count) => mapView(map, checksFor(answers.slice(0, count))));
	const shown = railAfterRead(railAfterRead(undefined, none), helped);
	assert.deepEqual(shown.news, { roomId: 'call-stack', text: 'Last answer: with help' });
	assert.equal(railAfterRead(shown, helped), shown, 'a read that finds nothing new keeps the rail as it is');
	// The judge grades an answer only after its reply settles, and can take a minute, so reads after a send can find nothing new.
	const sent = railAfterSend(shown);
	assert.equal(sent.news, undefined, 'a new answer takes the last answer\'s mark off the rail');
	assert.equal(sent.view, helped);
	const moved = mapView(map, checksFor(answers.slice(0, 1)), 'base-case');
	assert.equal(railAfterRead(sent, moved).news, undefined, 'a changed map with no new mark says nothing about the new answer');
	// The answer right after help does not count as the learner's own, so its mark says so (audit, 2026-12-15).
	assert.deepEqual(railAfterRead(railAfterRead(sent, moved), own).news, { roomId: 'call-stack', text: 'Last answer: with help' });
	// Without a send, a later read with no new mark keeps the news: it is still about the latest answer.
	assert.deepEqual(railAfterRead(shown, moved).news, shown.news);
	assert.equal(railAfterSend(undefined), undefined, 'no map yet, nothing to take down');
});

test('a room whose only help was its reading says "after the reading" in its counts and its news', () => {
	const read = (answers) => checksFor(answers).map((check) => check.aided ? { ...check, helpFrom: 'reading' } : check);
	const before = mapView(map, read([{ roomId: 'base-case' }]));
	const after = mapView(map, read([{ roomId: 'base-case' }, { roomId: 'call-stack', aided: true }]));
	assert.equal(room(after, 'call-stack').helpWasReading, true);
	assert.equal(evidenceSentence(room(after, 'call-stack').marks, true), '1 answer: 1 after the reading.');
	assert.deepEqual(mapNews(before, after), { roomId: 'call-stack', text: 'Last answer: after the reading' });
	// Any other help in the room, such as a lesson, keeps "with help".
	const lesson = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack', aided: true }]));
	assert.equal(room(lesson, 'call-stack').helpWasReading, undefined);
	assert.deepEqual(mapNews(before, lesson), { roomId: 'call-stack', text: 'Last answer: with help' });
});

/** The view of a page room after these answers, each in its own chat and a day apart, the first given with help as day one always is. */
function pageAfter(...answers) {
	const checks = answers.map((fields, turn) => {
		const made = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: false, aided: true, result: 'correct', response: 'free', ...fields },
			{ map: pageMap(), checks: [], reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn: turn * 10, at: new Date(Date.UTC(2026, 10, 30 + turn, 15)).toISOString() });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		return made.value;
	});
	return mapView(pageMap(), checks, 'page-1');
}

/** A page room's answer on the learner's own, at a later check. */
const own = { aided: false, unprompted: true };

// Failure case: the first answer in a page room is always stored as helped, so "You had help here" stood after every pass, and on a
// cleared room too. It goes once the learner answers on their own, and only help given after that brings it back.
test('help stops standing once the learner answers on their own, and later help brings it back', () => {
	const stands = (...answers) => pageAfter(...answers).rooms[0].helped;
	assert.equal(stands({}), false, 'day one: the first answer is not help');
	assert.equal(stands({}, own), false);
	const cleared = pageAfter({}, own, own, own).rooms[0];
	assert.deepEqual([cleared.state, cleared.helped], ['cleared', false]);
	assert.equal(stands({}, {}, { ...own, result: 'partial' }), true, 'partly right is not a pass');
	assert.equal(stands({}, {}, { ...own, result: 'wrong' }), true, 'nor is a miss');
	assert.equal(stands({}, { ...own, result: 'wrong' }), false, 'a miss after the first answer: nobody helped');
	assert.equal(stands({}, own, {}), true, 'a later answer with help');
	assert.equal(stands({}, own, { result: 'wrong', dontKnow: true }), true, 'a later check given up to be told');
	assert.equal(stands({}, own, { ...own, result: 'wrong' }), false, 'a later miss had no help');

	const library = [{ roomId: 'base-case', aided: true }, ...Array(3).fill({ roomId: 'call-stack' }), { roomId: 'base-case' }];
	const after = room(mapView(map, checksFor(library)), 'base-case');
	assert.deepEqual([after.helped, evidenceSentence(after.marks)], [false, '2 answers: 1 on your own, 1 with help.'], 'the count keeps the help');
	// Help on this room stored with an answer in another room.
	const elsewhere = checksFor([...library, { roomId: 'call-stack' }]);
	assert.equal(room(mapView(map, elsewhere), 'base-case').helped, false);
	assert.equal(room(mapView(map, elsewhere.with(5, { ...elsewhere[5], helpRoomId: 'base-case' })), 'base-case').helped, true);
	const read = room(mapView(map, checksFor(library).map((check) => check.aided ? { ...check, helpFrom: 'reading' } : check)), 'base-case');
	assert.deepEqual([read.helped, evidenceSentence(read.marks, read.helpWasReading)], [false, '2 answers: 1 on your own, 1 after the reading.']);
});

// Failure case: a learner who answered on day one read only "with help", with no word of what happens next, and had no help.
test('a page room\'s first answer, right, partial, wrong or given up, is news of the event', () => {
	for (const first of [{}, { result: 'partial' }, { result: 'wrong' }, { result: 'wrong', dontKnow: true }]) {
		assert.deepEqual(mapNews(pageAfter(), pageAfter(first)), { roomId: 'page-1', text: 'First answer saved', event: true }, JSON.stringify(first));
	}
});

test('a page room\'s later checks keep their words', () => {
	assert.deepEqual(mapNews(pageAfter({}), pageAfter({}, { result: 'partial' })), { roomId: 'page-1', text: 'Last answer: partly there, with help' });
	assert.deepEqual(mapNews(pageAfter({}), pageAfter({}, {})), { roomId: 'page-1', text: 'Last answer: with help' });
	assert.deepEqual(mapNews(pageAfter({}), pageAfter({}, { result: 'wrong', dontKnow: true })),
		{ roomId: 'page-1', text: 'Last answer: didn’t know yet' });
});

test('only a page room is marked as one, and its view never holds the page line', () => {
	for (const each of mapView(map, checksFor([{ roomId: 'base-case', result: 'wrong', dontKnow: true, aided: true }])).rooms) {
		assert.ok(!('fromPage' in each), each.id);
	}
	assert.ok(!JSON.stringify(pageAfter({ result: 'wrong', dontKnow: true })).includes(pageLine));
});

const left2 = 'Right on your own. 2 more checks like this clear this room.';
const left1 = 'Right on your own. 1 more check like this clears this room.';
const told = { result: 'wrong', dontKnow: true };

// Failure case: a learner passed a later check, and neither the ending nor Home said so, or said how much is left.
test('Home gets what a pass in a page room earned, only while the latest answer is the learner\'s own', () => {
	const next = (view, now = Date.parse(view.rooms[0].nextCheckAt) - 1) => listingOf(view, now).next;
	assert.equal(next(pageAfter({}, own)).earned, left2);
	assert.equal(next(pageAfter({}, own, own)).earned, left1);
	for (const answers of [[{}], [{}, own, { ...own, result: 'wrong' }], [{}, own, { ...own, result: 'partial' }], [{}, own, {}], [{}, own, told]]) {
		assert.equal('earned' in next(pageAfter(...answers)), false, JSON.stringify(answers));
	}
	assert.equal('earned' in next(pageAfter({}, { ...own, unprompted: false })), false, 'no sure number, no line');
	const passed = pageAfter({}, own);
	assert.equal('earned' in next(passed, Date.parse(passed.rooms[0].nextCheckAt)), false, 'the check is due');
	assert.equal('earned' in listingOf(pageAfter(), 0).next, false, 'a fresh map');
	assert.equal('earned' in listingOf(mapView(map, checksFor([{ roomId: 'base-case' }])), Date.UTC(2026, 10, 30, 13)).next, false, 'a library room');
});

test('a give-up after a pass brings the help line back, with no earned line, and the next check a day on', async () => {
	const { endingCheck } = await import('../src/learning/skill-map-view.ts');
	const view = { ...pageAfter({}, own, told), id: 'learner:chat', lastAnswer: { roomId: 'page-1', submissionId: 's2' } };
	const [only] = view.rooms;
	assert.equal(only.helped, true);
	assert.equal(endingCheck(view, 'learner:chat', true).earned, undefined);
	assert.equal(Date.parse(only.nextCheckAt) - Date.parse(only.lastTried), 24 * 3_600_000);
	assert.equal(toClearLine(only.toClear), 'Up to 2 more right answers on your own clear it.');
});

test('a map with no answers yet names its first open room to start in, and stops once the learner answers', () => {
	const base = map.rooms.find((each) => each.id === 'base-case');
	assert.deepEqual(listingOf(mapView(map, []), 0).start, { id: 'base-case', title: base.title, canDo: base.canDo });
	assert.equal(listingOf(mapView(map, checksFor([{ roomId: 'base-case' }])), 0).start, undefined);
});

test('a due room in the map list carries what it checks, so Home can ask it as a question before the check starts', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }]));
	const base = map.rooms.find((each) => each.id === 'base-case');
	assert.deepEqual(listingOf(view, Date.UTC(2026, 11, 2)).due,
		[{ id: 'base-case', title: base.title, at: '2026-12-01T00:00:00.000Z', canDo: base.canDo }]);
	assert.deepEqual(listingOf(view, Date.UTC(2026, 10, 30, 13)).due, [], 'not due yet');
});

test('every map names its next room to work in, so Home can continue it with one key: the room the learner is in comes first', () => {
	const base = map.rooms.find((each) => each.id === 'base-case');
	const start = { id: 'base-case', title: base.title, canDo: base.canDo };
	assert.deepEqual(listingOf(mapView(map, []), 0).next, start, 'a fresh map: its first room');
	const view = mapView(map, checksFor([{ roomId: 'base-case' }]));
	const listing = listingOf(view, Date.UTC(2026, 10, 30, 13));
	// The shelf's card says "You are here" over the room the learner is in (map cards build, 2026-12-15).
	assert.deepEqual(listing.next, { ...start, here: true, checkAt: '2026-12-01T00:00:00.000Z' },
		'a room just answered stays workable while its later check waits, and the learner is in it');
	assert.equal(listing.nextCheckAt, '2026-12-01T00:00:00.000Z', 'the soonest check still to come');
	assert.equal(listingOf(view, Date.UTC(2026, 11, 2)).nextCheckAt, undefined, 'a check already due is not still to come');
});

// Onboarding, 2026-12-18 (Astra): a learner back before their check pressed Continue, practised, and moved the check
// away. The next room carries its own check time, so Home can say when the check opens and that practice is not it.
test('the next room carries its own check time while that check is still to come', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }]));
	assert.equal(listingOf(view, Date.UTC(2026, 10, 30, 13)).next.checkAt, '2026-12-01T00:00:00.000Z');
	assert.equal(listingOf(view, Date.UTC(2026, 11, 2)).next.checkAt, undefined, 'a due check is not still to come');
	assert.equal(listingOf(mapView(map, []), 0).next.checkAt, undefined, 'a fresh room has no check yet');
});

test('a check time is said in the learner\'s own calendar: today, tomorrow, a weekday, then a date, with the hour', () => {
	// Local times, so the test holds in any CI time zone.
	const now = new Date(2026, 11, 17, 21, 0).getTime();
	const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute).toISOString();
	// The hour and AM/PM never wrap apart: "3:23" at a line end and "PM, on Home." on the next (prod dogfood, 2026-12-18).
	assert.equal(checkTimeWords(at(17, 23, 30), now), 'today at 11:30\u00a0PM');
	assert.equal(checkTimeWords(at(18, 20), now), 'tomorrow at 8\u00a0PM');
	assert.equal(checkTimeWords(at(19, 9), now), 'Saturday at 9\u00a0AM', 'Dec 19, 2026 is a Saturday');
	assert.equal(checkTimeWords(at(28, 9), now), 'Dec 28 at 9\u00a0AM', 'a week or more: the date');
});

test('a check asks what its room checks, and the next one says when it opens', () => {
	assert.equal(checkQuestion('Name the case where a recursion stops, and say why it must exist'),
		'Can you name the case where a recursion stops, and say why it must exist?');
	assert.equal(checkQuestion('Explain why a loop ends.'), 'Can you explain why a loop ends?', 'no stop before the question mark');
	// Noon UTC stays on the same calendar day from UTC-11 to UTC+11, so the test holds in any CI time zone.
	const noon = (day) => Date.UTC(2026, 11, day, 12);
	const at = (day) => new Date(noon(day)).toISOString();
	assert.equal(nextCheckWords(at(13), noon(13)), 'Your next check opens later today.');
	assert.equal(nextCheckWords(at(14), noon(13)), 'Your next check opens tomorrow.');
	assert.equal(nextCheckWords(at(16), noon(13)), 'Your next check opens on Wednesday.', 'Dec 16, 2026 is a Wednesday');
	assert.equal(nextCheckWords(at(24), noon(13)), 'Your next check opens on Dec 24.', 'a week or more: the date');
});

test('My maps: the cover line leads with the size, ready rooms across maps come longest-waiting first, and archived maps stand apart', () => {
	assert.equal(mapProgress({ cleared: 0, rooms: 8 }), '8 rooms');
	assert.equal(mapProgress({ cleared: 2, rooms: 8 }), '2 of 8 cleared');
	assert.equal(roomCount(1), '1 room', 'never "1 rooms"');
	const row = (id, fields = {}) => ({ id, title: id, cleared: 0, rooms: 4, due: [], lastActiveAt: '2026-12-01T00:00:00.000Z',
		shape: { rooms: [], doors: [] }, ...fields });
	const due = (id, at) => ({ id, title: id.toUpperCase(), at });
	const maps = [row('a', { due: [due('a1', '2026-12-03T00:00:00.000Z')] }),
		row('b', { archived: true, due: [due('b1', '2026-12-01T00:00:00.000Z')] }),
		row('c', { due: [due('c1', '2026-12-02T00:00:00.000Z')] })];
	assert.deepEqual(readyToCheck(maps).map((room) => [room.mapId, room.title]), [['c', 'C1'], ['a', 'A1']],
		'longest waiting first, and an archived map asks for nothing');
	const parts = myMapsParts(maps);
	assert.deepEqual(parts.active.map((map) => map.id), ['a', 'c']);
	assert.deepEqual(parts.archived.map((map) => map.id), ['b']);
});

test('PATCH /api/maps/:id renames and archives only the learner\'s own maps', async () => {
	const secret = 'synthetic-map-name-secret-0123456789abcdef';
	const authDb = createSqliteAuthDb(':memory:');
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	app.post(appConfig.sessionPath, async (c) => c.json({ userId: await mintSessionUserId(c, secret, {}, authDb) }));
	mountMapListRoute(app, { secret, rateLimiter: createRateLimiter({ windowMs: 1_000, max: 120 }), authDb, store });
	const guest = async () => {
		const response = await app.request(appConfig.sessionPath, { method: 'POST' });
		return { userId: (await response.json()).userId, cookie: response.headers.get('set-cookie').split(';')[0] };
	};
	const patch = (learner, id, body) => app.request(`${appConfig.mapsPath}/${encodeURIComponent(id)}`, { method: 'PATCH',
		headers: { 'Content-Type': 'application/json', ...(learner ? { cookie: learner.cookie } : {}) }, body: JSON.stringify(body) });
	const listed = async (learner) => (await (await app.request(appConfig.mapsPath, { headers: { cookie: learner.cookie } })).json()).maps;
	try {
		const [learner, stranger] = [await guest(), await guest()];
		const mine = `${learner.userId}:mine`;
		await store.saveMap(mine, map);
		await store.saveMap(`${stranger.userId}:theirs`, map);
		assert.equal((await patch(learner, mine, { title: '  Recursion,   my way ' })).status, 200);
		assert.equal((await listed(learner))[0].title, 'Recursion, my way', 'spaces are tidied');
		assert.equal((await patch(learner, mine, { archived: true })).status, 200);
		assert.deepEqual((await listed(learner)).map((row) => [row.title, row.archived]), [['Recursion, my way', true]], 'archiving keeps the name');
		assert.equal((await patch(learner, mine, { title: '' })).status, 200);
		assert.deepEqual((await listed(learner)).map((row) => [row.title, row.archived]), [['Write a recursion', true]], 'renaming keeps the archive');
		assert.equal((await patch(learner, `${stranger.userId}:theirs`, { archived: true })).status, 404, 'never another learner\'s map');
		assert.equal((await listed(stranger))[0].archived, undefined);
		assert.equal((await patch(learner, `${learner.userId}:no-map`, { archived: true })).status, 404, 'only a conversation that has a map');
		assert.equal((await patch(learner, mine, { title: 'x'.repeat(81) })).status, 400);
		assert.equal((await patch(learner, mine, { archived: 'yes' })).status, 400);
		assert.equal((await patch(undefined, mine, { archived: false })).status, 401);
	} finally {
		await store.close();
		await authDb.close();
	}
});

test('Library preview: the goal on top, the far rooms as one fogged count, the first room at the foot, as on Home and the map page', () => {
	const rooms = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id })).concat({ id: 'goal', goal: true });
	const { goal, hidden, first } = previewRooms(rooms);
	assert.deepEqual([goal.id, hidden, ...first.map((room) => room.id)], ['goal', 3, 'c', 'b', 'a']);
	const short = previewRooms([{ id: 'a' }, { id: 'goal', goal: true }]);
	assert.deepEqual([short.goal.id, short.hidden, ...short.first.map((room) => room.id)], ['goal', 0, 'a'], 'no "0 more rooms" line');
});

test('Map switcher: the maps in use, without the one already open, and never an archived map', () => {
	const row = (id, fields = {}) => ({ id, title: id, cleared: 0, rooms: 4, due: [], lastActiveAt: '2026-12-01T00:00:00.000Z',
		shape: { rooms: [], doors: [] }, ...fields });
	const maps = [row('open'), row('joins'), row('old', { archived: true }), row('agents')];
	assert.deepEqual(otherMaps(maps, 'open').map((map) => map.id), ['joins', 'agents']);
	assert.deepEqual(otherMaps(maps, undefined).map((map) => map.id), ['open', 'joins', 'agents'], 'a map not yet saved hides nothing');
});

test('a room shows what is left to clear it as the rules that clear it, never a level (2026-12-11, founder)', () => {
	const view = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'call-stack', aided: true }]));
	assert.deepEqual(room(view, 'base-case').toClear.steps.map((each) => [clearStepWords[each.step], each.done]),
		[['Right on your own', true], ['Written from memory, no hint', true], ['Right again on a later day', false]]);
	assert.equal(toClearLine(room(view, 'call-stack').toClear), 'Answers with help do not count.');
	assert.equal(room(view, 'trace-tree').toClear, undefined, 'a fogged room shows nothing');
	assert.ok(view.rooms.every((each) => !('level' in each)));
	const cleared = mapView(map, checksFor([{ roomId: 'base-case' }, { roomId: 'base-case' }, { roomId: 'base-case' }, { roomId: 'base-case' }]));
	assert.equal(room(cleared, 'base-case').toClear, undefined, 'a cleared room says Cleared, not a checklist');
	assert.equal(toClearLine({ steps: [], answersLeft: 1 }), '1 more right answer on your own clears it.');
	assert.equal(toClearLine({ steps: [], answersLeft: 2 }), 'Up to 2 more right answers on your own clear it.');
	const met = [{ step: 'own', done: true }];
	assert.equal(toClearLine({ steps: met, waitsOnDoors: true }), 'Clears once the rooms before it are cleared.');
	assert.equal(toClearLine({ steps: met, answersLeft: 1, waitsOnDoors: true }), 'Needs 1 more right answer on your own, and the rooms before it cleared.');
	assert.equal(toClearLine({ steps: met, answersLeft: 2, waitsOnDoors: true }), 'Needs up to 2 more right answers on your own, and the rooms before it cleared.');
	assert.equal(toClearLine({ steps: [{ step: 'own', done: false }], waitsOnDoors: true }), 'Needs the rooms before it cleared too.');
});

// Audit 2026-12-15: after help, the next right answer in the room did not count to clear it, yet its mark said
// "on your own" and the schedule climbed a rung, so the room got a week's gap one check early.
test('an answer that help still reaches reads the same for credit, mark and schedule', () => {
	const base = { roomId: 'base-case', kind: 'explain', unprompted: true, response: 'free', early: false };
	const at = (minutes) => new Date(Date.UTC(2026, 11, 15, 10, minutes)).toISOString();
	const checks = [
		{ ...base, aided: true, result: 'wrong', submissionId: 'a', callId: 'a', turn: 1, at: at(0) },
		{ ...base, aided: false, result: 'correct', submissionId: 'b', callId: 'b', turn: 2, at: at(2) },
	];
	const taught = room(mapView(map, checks), 'base-case');
	assert.equal(taught.toClear.steps.find((each) => each.step === 'own').done, false, 'the right answer after help does not count');
	assert.deepEqual(taught.marks, ['notYetHelped', 'helped'], 'so its mark is not "on your own"');
	// The first answer of the learner's own comes a day later: it is the first rep, so the next check is a day on, not a week.
	const nextDay = { ...base, aided: false, result: 'correct', submissionId: 'c', callId: 'c', turn: 9, at: at(24 * 60) };
	const later = room(mapView(map, [...checks, nextDay]), 'base-case');
	assert.deepEqual(later.marks, ['notYetHelped', 'helped', 'own']);
	assert.equal(later.nextCheckAt, at(48 * 60));
	// A miss in the help's reach keeps its own word: "with help" is for an answer that was right.
	const miss = { ...base, aided: false, result: 'partial', submissionId: 'b', callId: 'b', turn: 2, at: at(2) };
	assert.deepEqual(room(mapView(map, [checks[0], miss]), 'base-case').marks, ['notYetHelped', 'partly']);
});

// Phone dogfood, 2026-12-17: a library room opened from Home read "Your map is ready" on its strip, then the room's
// name after an answer, then "Your map is ready" again on reload, until the learner opened the map page.
test('a map is news only in the conversation that drew it, until the learner opens it', async () => {
	const { mapKnown } = await import('../src/learning/skill-map-view.ts');
	const seen = (...ids) => (id) => ids.includes(id);
	assert.equal(mapKnown('learner:chat', 'learner:chat', seen()), false, 'a map drawn in this conversation and not opened yet is news');
	assert.equal(mapKnown('learner:chat', 'learner:chat', seen('learner:chat')), true, 'opened once, it is not');
	assert.equal(mapKnown('learner:curated-recursion', 'learner:room', seen()), true, 'a room begun from a map came from that map: never news there');
	assert.equal(mapKnown(undefined, 'learner:chat', seen()), false);
	assert.equal(mapKnown(undefined, 'learner:chat', seen('learner:chat')), true, 'a mark kept by conversation still counts');
});

// Practice rule 2 (PR 587, 2026-12-18): a practice answer stores no check, so practice never moves the check or the
// learner's progress. The tutor's help in practice still makes a check within 12 hours count as with help, so a close
// check says so (Astra: "say so before showing it").
test('practice copy promises only what practice does, and warns when the check is close', () => {
	const now = Date.parse('2026-12-18T10:00:00Z');
	assert.equal(practiceLine(new Date(now + 26 * 3_600_000).toISOString(), now), 'Practice won\'t move your check or change your progress.');
	assert.equal(practiceLine(new Date(now + 5 * 3_600_000).toISOString(), now),
		'Practice won\'t move your check or change your progress. Practicing now can make that check count as with help.');
});

// One room, 2026-12-24: the day-one chat of a room from the learner's own page has no room mark, so its ending never said
// when the check opens. A map of one room can only be a page room's map, and it belongs to the chat that drew it.
test('endingCheck marks the chat\'s own one-room map', async () => {
	const { endingCheck, loneRoom } = await import('../src/learning/skill-map-view.ts');
	const page = pageMap();
	const answer = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free' },
		{ map: page, checks: [], reveals: [], submissionId: 's1', callId: 'c1', turn: 4, at: '2026-12-24T12:00:00.000Z' });
	assert.equal(answer.ok, true, JSON.stringify(answer.problems));
	const view = { ...mapView(page, [answer.value]), id: 'learner:chat' };
	const only = view.rooms[0];
	assert.ok(only.nextCheckAt);
	const check = { title: only.title, at: only.nextCheckAt, uncleared: true, lastTried: '2026-12-24T12:00:00.000Z' };
	assert.deepEqual(endingCheck(view, 'learner:chat'), { ...check, own: true });
	assert.deepEqual(endingCheck(view, 'learner:other'), check, 'another chat on this map is not its own');
	assert.equal(endingCheck({ ...mapView(page, []), id: 'learner:chat' }, 'learner:chat'), undefined, 'no stored check, no time');
	assert.equal(endingCheck(undefined, 'learner:chat'), undefined);

	const larger = { ...mapView(map, checksFor([{ roomId: 'base-case' }])), id: 'learner:chat' };
	assert.equal(endingCheck(larger, 'learner:chat').title, 'Base case');
	assert.equal('own' in endingCheck(larger, 'learner:chat'), false, 'a map of more rooms stays as it is');
	assert.equal(loneRoom(view), only);
	assert.equal(loneRoom(larger), undefined);
	assert.equal(drawMap({ goal: map.goal, rooms: map.rooms.slice(2), doors: [] }).ok, false, 'a drafted map never has fewer than four rooms');
});

test('endingCheck says what a pass earned only for this chat\'s own graded answer, while it is the room\'s latest', async () => {
	const { endingCheck } = await import('../src/learning/skill-map-view.ts');
	const lastAnswer = { roomId: 'page-1', submissionId: 's1' };
	const earned = (view, graded = true) => endingCheck({ ...view, id: 'learner:chat' }, 'learner:chat', graded).earned;
	const passed = pageAfter({}, own);
	assert.equal(earned({ ...passed, lastAnswer }), left2);
	assert.equal(earned({ ...pageAfter({}, own, own), lastAnswer }), left1);
	assert.equal(earned({ ...pageAfter({}, own, own, own), lastAnswer }), 'Right on your own. This room is cleared.');
	assert.equal(earned({ ...passed, lastAnswer }, false), undefined, 'not before the grade');
	assert.equal(earned(passed), undefined, 'the latest answer came from another chat');
	assert.equal(earned({ ...pageAfter({}), lastAnswer }), undefined, 'day one earns nothing');
	const library = mapView(map, checksFor([{ roomId: 'base-case' }]));
	assert.equal(earned({ ...library, lastAnswer: { roomId: 'base-case', submissionId: 's0' } }), undefined, 'a library room');
	// Help on the room stored after the pass: the help line stands, so nothing else may.
	const helpedSince = { ...passed, rooms: [{ ...passed.rooms[0], helped: true }], lastAnswer };
	assert.equal(earned(helpedSince), undefined);
});

// Failure case: a learner left a room's ending thinking the room was done, or a cleared room says it is not.
test('endingCheck says whether the room is still to clear, from the map', async () => {
	const { endingCheck } = await import('../src/learning/skill-map-view.ts');
	const uncleared = (view) => endingCheck(view, 'learner:chat').uncleared;
	const base = { roomId: 'base-case' };
	for (const answers of [[base], [{ ...base, result: 'wrong' }], [{ ...base, aided: true }]]) {
		assert.equal(uncleared(mapView(map, checksFor(answers), 'base-case')), true, JSON.stringify(answers));
	}
	assert.equal(uncleared(pageAfter({})), true, 'a page room\'s first answer');
	assert.equal(uncleared(pageAfter({}, own)), true);
	const passed = pageAfter({}, own, own, own);
	assert.equal(passed.rooms[0].state, 'cleared');
	assert.ok(endingCheck(passed, 'learner:chat').at, 'a cleared room still has a check to come');
	assert.equal(uncleared(passed), undefined);
	const steps = Array(5).fill(base);
	const library = mapView(map, checksFor(steps), 'base-case');
	assert.equal(room(library, 'base-case').state, 'cleared');
	assert.equal(uncleared(library), undefined);
});

test('a one-room map is titled by its room', () => {
	const goal = `Explain why ${'a cell swells in fresh water and '.repeat(6)}`.slice(0, 199).trim();
	const view = mapView(pageMap({ goal }), []);
	assert.ok(goal.length > 150 && view.rooms[0].title.length <= 60);
	assert.equal(mapTitle(view), view.rooms[0].title);
	assert.equal(mapTitle({ ...view, title: 'Cells' }), 'Cells', 'the learner\'s own name wins');
	assert.equal(mapTitle(mapView(map, [])), 'Write a recursion', 'a map of more rooms keeps its goal room\'s name');
});

test('a library map from before is on no page and starts no visit, and its answers stay stored', async (t) => {
	const secret = 'synthetic-map-name-secret-0123456789abcdef';
	const [authDb, store] = [createSqliteAuthDb(':memory:'), createSqliteSkillMapStore(':memory:')];
	t.after(async () => { await store.close(); await authDb.close(); });
	const app = new Hono();
	app.post(appConfig.sessionPath, async (c) => c.json({ userId: await mintSessionUserId(c, secret, {}, authDb) }));
	mountMapListRoute(app, { secret, rateLimiter: createRateLimiter({ windowMs: 1_000, max: 120 }), authDb, store });
	mountSkillMapRoute(app, store);
	const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
	const { userId } = await minted.json();
	const cookie = minted.headers.get('set-cookie').split(';')[0];
	const [library, typed, own, visit] = [`${userId}:curated-recursion`, `${userId}:typed`, `${userId}:own`, `${userId}:visit`];
	const { map: recursion } = curatedById('recursion');
	await store.saveMap(library, recursion);
	// Until 2026-12-29 a topic typed in a chat opened the library's map under that chat's own id.
	await store.saveMap(typed, recursion);
	await store.saveMap(own, map);
	const answer = recordCheck({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
		{ map: recursion, checks: [], reveals: [], submissionId: 'a', callId: 'a', turn: 0, at: '2026-12-05T09:00:00.000Z' });
	await store.recordCheck(library, answer.value);
	await store.linkMap(visit, library, 'base-case');
	const { maps } = await (await app.request(appConfig.mapsPath, { headers: { cookie } })).json();
	assert.deepEqual(maps.map((each) => each.id), [own], 'Your maps and Home');
	for (const id of [library, typed, visit]) assert.equal((await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map, null, id);
	for (const from of [library, typed]) {
		const link = await app.request(`/${encodeURIComponent(`${userId}:new`)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, roomId: 'base-case' }) });
		assert.equal(link.status, 400, `no new visit starts on ${from}`);
	}
	assert.equal((await store.checks(library, [userId])).length, 1, 'the answer is kept');
});
