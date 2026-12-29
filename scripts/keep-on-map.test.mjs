import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { stepNote } from '../src/learning/step.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { mountJournalRoute } from '../src/server/journal-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture, pageGoal, pageLine, pageMap, pageText, sentinel } from './page-room-fixture.mjs';

// Failure case (Jon, 2026-12-29: "nothing the learner did not agree to"): a goal from the learner's page became a map with checks
// to come the moment its question was asked. Now the learner is asked once, and only their press puts it there.
const owner = 'learner-page';
const id = `${owner}:one`;
const page = { id: 'p', name: 'Osmosis.txt', text: pageText };
const answer = 'Water crosses toward the saltier side, which is inside the cell, so it swells.';
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });
const hour = 3_600_000;

/** A whole engine and its map routes. `answered` sends the goal, two tries and the answer. `clock.now` is the server's time for a press. */
function sitting({ judge = () => right, script = [] }, run) {
	return engineFixture({ script, judge }, async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		const clock = { now: undefined };
		const app = new Hono();
		mountSkillMapRoute(app, store, undefined, undefined, { snapshot: engine.snapshot, now: () => clock.now ?? new Date() });
		mountJournalRoute(app, store, engine);
		const send = async (text, line) => { await engine.submit(id, text, undefined, undefined, undefined, undefined, undefined, line && page, line); await settle(); };
		const asked = async () => { await send(pageGoal, pageLine); await send('The water goes in, I think.'); await send('Because the salt pulls it.'); };
		const call = async (method, path, body) => {
			const response = await app.request(`/${encodeURIComponent(id)}/${path}`, { method, ...(body && { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) });
			const text = await response.text();
			assert.equal(text.includes(sentinel), false, 'the key never reaches the browser');
			return { status: response.status, ...JSON.parse(text) };
		};
		const list = (now) => store.listMaps([owner], now);
		const checks = () => store.mapChecks(id, [owner]);
		try { await run({ store, clock, app, send, asked, answered: async () => { await asked(); await send(answer); }, call, list, checks }); }
		finally { await engine.close(); await store.close(); }
	});
}

describe('a goal from the learner\'s page goes on their map only when they keep it', () => {
	it('unpressed, it is on no list, opens no visit, has no journal and never comes due', () => sitting({}, async ({ store, app, answered, call, list }) => {
		await answered();
		assert.deepEqual(await list(Date.now() + 90 * 24 * hour), []);
		assert.deepEqual(await call('GET', 'map'), { status: 200, map: null, unkept: true });
		assert.deepEqual(await call('GET', 'journal'), { status: 200, journal: null });
		assert.deepEqual([...await store.drawnMaps([id], [owner])], []);
		const visit = await app.request(`/${encodeURIComponent(`${owner}:v`)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: id, roomId: 'page-1' }) });
		assert.equal(visit.status, 400);
	}));

	it('pressed, it is on the map with their real first answer, and its first check is a day later', () => sitting({}, async ({ store, answered, call, list, checks }) => {
		await answered();
		const before = await checks();
		assert.deepEqual(before.map((check) => [check.result, check.seenHelp]), [['correct', true]]);
		const { status, kept } = await call('PUT', 'map/keep');
		assert.equal(status, 200);
		assert.deepEqual(await checks(), before, 'the press changes no answer');
		const { map } = await call('GET', 'map');
		assert.equal(map.kept, kept);
		assert.deepEqual([map.rooms[0].marks, map.rooms[0].nextCheckAt], [['first'], new Date(Date.parse(kept) + 24 * hour).toISOString()]);
		assert.deepEqual([...await store.drawnMaps([id], [owner])], [id]);
		assert.deepEqual((await list()).map((row) => [row.due.length, row.next.title]), [[0, pageGoal]]);
		assert.deepEqual((await list(Date.parse(kept) + 25 * hour)).map((row) => row.due.map((room) => room.title)), [[pageGoal]]);
	}));

	it('kept long after the answer, its first check is still a day after the press', () => sitting({}, async ({ store, clock, answered, call, list }) => {
		await answered();
		clock.now = new Date(Date.now() + 5 * 24 * hour);
		await call('PUT', 'map/keep');
		assert.deepEqual((await list(clock.now.getTime() + hour))[0].due, []);
		assert.equal((await openVisit(store, `${owner}:soon`, id, 'page-1', new Date(clock.now.getTime() + hour))).mode, 'practice');
		assert.equal((await openVisit(store, `${owner}:next`, id, 'page-1', new Date(clock.now.getTime() + 25 * hour))).mode, 'due');
	}));

	it('can\'t be kept before its question is answered, and a chat with no page goal, or a room from before this, has nothing to keep', () => sitting({}, async ({ store, asked, call }) => {
		assert.equal((await call('PUT', 'map/keep')).status, 404);
		await asked();
		assert.equal((await call('PUT', 'map/keep')).status, 409);
		assert.deepEqual(await call('GET', 'map'), { status: 200, map: null, unkept: true });
		await store.saveMap(id, { ...pageMap(), version: 2 });
		assert.equal((await call('PUT', 'map/keep')).status, 404);
		assert.equal((await call('DELETE', 'map/keep', {})).status, 404);
		assert.equal('kept' in (await call('GET', 'map')).map, false);
	}));

	it('two presses at once, or one sent again, keep one room and start its day once', () => sitting({}, async ({ clock, answered, call, list }) => {
		await answered();
		await Promise.all([call('PUT', 'map/keep'), call('PUT', 'map/keep')]);
		const { map: { kept } } = await call('GET', 'map');
		clock.now = new Date(Date.now() + 3 * hour);
		assert.deepEqual(await call('PUT', 'map/keep'), { status: 200, kept });
		assert.equal((await list()).length, 1);
	}));

	it('Undo takes it back whole, and a tab left open on an older press can\'t undo a newer one', () => sitting({}, async ({ clock, answered, call, list }) => {
		await answered();
		const { kept } = await call('PUT', 'map/keep');
		assert.deepEqual(await call('DELETE', 'map/keep', { kept }), { status: 200, kept: null });
		assert.deepEqual(await list(Date.now() + 90 * 24 * hour), []);
		assert.deepEqual(await call('GET', 'map'), { status: 200, map: null, unkept: true });
		clock.now = new Date(Date.now() + hour);
		const again = await call('PUT', 'map/keep');
		assert.equal((await call('DELETE', 'map/keep', { kept })).status, 409);
		assert.equal((await call('GET', 'map')).map.kept, again.kept);
	}));

	it('once its first check is answered there is no Undo', () => sitting({}, async ({ store, answered, call }) => {
		await answered();
		const { kept } = await call('PUT', 'map/keep');
		const visit = `${owner}:v`;
		const next = new Date(Date.parse(kept) + 25 * hour);
		await openVisit(store, visit, id, 'page-1', next);
		await store.recordCheck(visit, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free', later: 0,
			submissionId: 's', callId: 'grade-s', turn: 0, at: next.toISOString() });
		assert.equal('kept' in (await call('GET', 'map')).map, false);
		assert.equal((await call('DELETE', 'map/keep', { kept })).status, 409);
		assert.equal((await store.listMaps([owner])).length, 1);
	}));

	it('an answer whose grade was lost can be kept too, and its check still comes', () => sitting({ judge: () => undefined }, async ({ answered, call, list, checks }) => {
		await answered();
		assert.deepEqual(await checks(), []);
		const { kept } = await call('PUT', 'map/keep');
		assert.deepEqual((await list(Date.parse(kept) + 25 * hour))[0].due.map((room) => room.title), [pageGoal]);
	}));

	it('a goal whose words look like the stored mark is still listed once kept', () => sitting({}, async ({ store }) => {
		await store.saveMap(id, pageMap({ goal: 'Explain why "kept":null means no' }));
		assert.deepEqual([...await store.drawnMaps([id], [owner])], [id]);
	}));

	it('after the ending the tutor does not say there is a map', () => {
		const note = stepNote({ kind: 'room-over', roomTitle: pageGoal, ownPage: true });
		assert.equal(note.includes('already has a course map'), false);
		assert.ok(note.includes('"Keep this on my map" under your latest reply'));
		assert.ok(stepNote({ kind: 'room-over', roomTitle: 'Tokens' }).includes('already has a course map'));
	});
});
