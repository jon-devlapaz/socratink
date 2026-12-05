import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { createApp } from '../src/app-factory.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { mountLibraryRoute, mountPlacementRoute } from '../src/server/placement-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure cases: placement is left to the tutor; an answer is graded by a model other than the
// conversation's own; a failed or slow grade blocks the learner or is stored as wrong; a placement
// answer lands on a map that is not the learner's curated copy; the map page does not show placement;
// "Begin with" cannot open the chosen room; the library answers while curated maps are off.
const owner = 'learner-placement';
const home = curatedHomeId(owner, 'recursion');
const recursion = curatedFor('recursion');
const [first, second, third, fourth] = recursion.map.rooms;

async function open(t, complete, options = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const asked = [];
	const app = new Hono();
	mountPlacementRoute(app, { store, ...options, modelFor: async (id, tutor) => {
		asked.push({ id, tutor });
		return { complete, model: tutor === 'b' ? 'test/baseline' : 'test/operator' };
	} });
	mountSkillMapRoute(app, store);
	const post = (id, body, path = 'placement') => app.request(`/${encodeURIComponent(id)}/${path}`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	return { store, app, asked, post };
}

test('an answer is graded against the key ideas by the conversation\'s own model and stored as a placement check', async (t) => {
	const prompts = [];
	const { store, asked, post } = await open(t, async (prompt) => { prompts.push(prompt); return '{"result":"correct"}'; });
	const response = await post(home, { roomId: first.id, answer: 'It must stop at n == 0, or the calls never end.', tutor: 'b' });
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { mark: 'solid' });
	assert.deepEqual(asked, [{ id: home, tutor: 'b' }]);
	assert.ok(prompts[0].includes('without it the calls never end'), 'the grader reads the fixed key ideas');
	assert.deepEqual(await store.latestMap(home, [owner]), recursion.map);
	const [check] = await store.checks(home, [owner]);
	assert.equal(check.kind, 'placement');
	assert.equal(check.roomId, first.id);
	assert.deepEqual(check.by.model, 'test/baseline');
	const view = mapView(recursion.map, await store.mapChecks(home, [owner]));
	assert.deepEqual(view.rooms[0].marks, ['own'], 'the map page shows the placement');
});

test('"I don\'t know yet" records a no-idea with no model call', async (t) => {
	const { store, post } = await open(t, async () => { throw new Error('the model was asked'); });
	assert.deepEqual(await (await post(home, { roomId: second.id, dontKnow: true })).json(), { mark: 'new' });
	const [check] = await store.checks(home, [owner]);
	assert.equal(check.dontKnow, true);
	assert.equal(check.roomId, second.id);
});

test('a failed grade call leaves the room not checked and never fails the request', async (t) => {
	const { store, post } = await open(t, async () => { throw new Error('provider down'); });
	const response = await post(home, { roomId: first.id, answer: 'It stops at zero.' });
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { mark: 'unchecked' });
	assert.deepEqual(await store.checks(home, [owner]), []);
	assert.ok(await store.latestMap(home, [owner]), 'the map is saved all the same, so the learner can begin');
});

test('a slow grade gives up: the learner is not kept waiting', async (t) => {
	let release;
	const { store, post } = await open(t, () => new Promise((resolve) => { release = () => resolve('{"result":"correct"}'); }), { gradeWithinMs: 30 });
	assert.deepEqual(await (await post(home, { roomId: first.id, answer: 'It stops at zero.' })).json(), { mark: 'unchecked' });
	release();
	assert.deepEqual(await store.checks(home, [owner]), []);
});

test('a second answer to a room corrects the first', async (t) => {
	const replies = ['{"result":"wrong"}', '{"result":"correct"}'];
	let tick = 0;
	const { store, post } = await open(t, async () => replies.shift(), { now: () => new Date(Date.UTC(2026, 11, 5, 10, 0, tick++)) });
	await post(home, { roomId: first.id, answer: 'It prints n.' });
	await post(home, { roomId: first.id, answer: 'It must stop at n == 0, or the calls never end.' });
	assert.equal((await store.checks(home, [owner])).length, 2, 'both judgments stay stored');
	assert.deepEqual(mapView(recursion.map, await store.mapChecks(home, [owner])).rooms[0].marks, ['own']);
});

test('only the first three rooms of a curated home are placed, and only with an answer', async (t) => {
	const { store, post } = await open(t, async () => '{"result":"correct"}');
	assert.equal((await post(home, { roomId: fourth.id, answer: 'n never reaches 0' })).status, 400);
	assert.equal((await post(home, { roomId: third.id })).status, 400);
	assert.equal((await post(home, { roomId: first.id, answer: 'x'.repeat(20_000) })).status, 400);
	assert.equal((await post(home, { roomId: first.id, answer: 'ok', tutor: 'z' })).status, 400);
	assert.equal((await post(`${owner}:some-conversation`, { roomId: first.id, answer: 'It stops at zero.' })).status, 400);
	assert.equal((await post(curatedHomeId(owner, 'rivers'), {})).status, 400);
	assert.deepEqual(await store.checks(home, [owner]), []);
	assert.equal(await store.latestMap(`${owner}:some-conversation`, [owner]), undefined);
});

test('"Start at the beginning" saves the map with no check, and "Begin with" opens the chosen room on it', async (t) => {
	const { store, post } = await open(t, async () => '{"result":"partial"}');
	assert.deepEqual(await (await post(home, {})).json(), { saved: true });
	assert.deepEqual(await store.checks(home, [owner]), []);
	await post(home, { roomId: first.id, answer: 'It checks something first.' });
	const next = `${owner}:begin`;
	assert.equal((await post(next, { from: home, roomId: second.id }, 'map/link')).status, 200);
	assert.equal(await store.linkedRoom(next, [owner]), second.id);
	assert.equal(await store.mapHome(next, [owner]), home);
	assert.equal(await dueCheckStep(store, next), undefined, 'a room placed today is not due: the opener starts the room');
	const again = await store.latestMap(home, [owner]);
	await post(home, {});
	assert.deepEqual(await store.latestMap(home, [owner]), again, 'saving twice keeps one version');
});

test('the library answers only when it is mounted', async () => {
	const inference = { operatorStatus: () => ({ state: 'unconfigured' }) };
	const off = createApp(new Hono(), inference);
	assert.equal((await off.request(appConfig.libraryPath)).status, 404);
	const on = createApp(new Hono(), inference, undefined, mountLibraryRoute);
	const response = await on.request(appConfig.libraryPath);
	assert.equal(response.status, 200);
	const { library } = await response.json();
	assert.deepEqual(library.map((entry) => entry.topic), ['Recursion', 'Base rates and test results', 'Utilitarianism']);
	assert.ok(!JSON.stringify(library).includes('keyIdeas'));
});
