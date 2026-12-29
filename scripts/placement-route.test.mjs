import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { createApp } from '../src/app-factory.ts';
import { curatedAtHome, curatedById } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { logPlacementRefusals, mountLibraryRoute, mountPlacementRoute } from '../src/server/placement-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore, mapUseFor } from '../src/server/skill-map-store.ts';

// Failure cases: placement is left to the tutor; an answer is graded by a model other than the
// conversation's own; a failed or slow grade blocks the learner or is stored as wrong; a placement
// answer lands on a map that is not the learner's curated copy; the map page does not show placement;
// "Start with" cannot open the chosen room; the begun conversation's map says the learner is in the
// last placement room; placement writes over a linked conversation or another map; the library
// answers while curated maps are off.
const owner = 'learner-placement';
const home = curatedHomeId(owner, 'recursion');
const recursion = curatedById('recursion');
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
	assert.deepEqual(view.rooms[0].marks, ['placed'], 'the map page shows the placement');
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

test('each placement answer logs one outcome line, with no learner text', async (t) => {
	const lines = [];
	const every = [];
	t.mock.method(console, 'log', (line) => { lines.push(line); every.push(line); });
	const outcomes = async (complete, body, options) => {
		lines.length = 0;
		const { post } = await open(t, complete, options);
		await post(home, body);
		return lines.flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } }).filter((line) => line.event === 'socratink_placement');
	};
	const answer = 'It must stop at n == 0, or the calls never end.';
	const [graded] = await outcomes(async () => '{"result":"correct"}', { roomId: first.id, answer });
	assert.deepEqual({ ...graded, latencyMs: 0 }, { event: 'socratink_placement', session: graded.session, map: 'recursion',
		roomId: first.id, outcome: 'graded', mark: 'solid', latencyMs: 0 });
	assert.match(graded.session, /^[0-9a-f]{12}$/);
	assert.equal((await outcomes(async () => '{"result":"great"}', { roomId: first.id, answer }))[0].outcome, 'rejected');
	assert.equal((await outcomes(async () => { throw new Error('provider down'); }, { roomId: first.id, answer }))[0].outcome, 'threw');
	assert.equal((await outcomes(() => new Promise(() => {}), { roomId: first.id, answer }, { gradeWithinMs: 30 }))[0].outcome, 'timeout');
	assert.equal((await outcomes(async () => { throw new Error('asked'); }, { roomId: second.id, dontKnow: true }))[0].mark, 'new');
	assert.ok(!every.join('\n').includes(home) && !every.join('\n').includes('n == 0'), 'no conversation id or learner text in the log');
});

test('a placement answer refused before the route logs its status and error type, with no learner text', async (t) => {
	const lines = [];
	t.mock.method(console, 'log', (line) => lines.push(line));
	const app = new Hono();
	app.use('*', logPlacementRefusals);
	app.post('/:id/placement', (c) => c.json({ error: { type: 'forbidden', message: 'No.' } }, 403));
	app.post('/:id/turn', (c) => c.json({ error: { type: 'forbidden' } }, 403));
	const send = (path) => app.request(`/${encodeURIComponent(home)}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"answer":"It stops at zero."}' });
	assert.equal((await send('placement')).status, 403, 'the refusal still reaches the page');
	await send('turn');
	assert.deepEqual(lines.map((line) => JSON.parse(line)), [{ event: 'socratink_placement', outcome: 'refused', status: 403, type: 'forbidden' }]);
	assert.ok(!lines.join('\n').includes('zero') && !lines.join('\n').includes(home));
});

test('a second answer to a room corrects the first', async (t) => {
	const replies = ['{"result":"wrong"}', '{"result":"correct"}'];
	let tick = 0;
	const { store, post } = await open(t, async () => replies.shift(), { now: () => new Date(Date.UTC(2026, 11, 5, 10, 0, tick++)) });
	await post(home, { roomId: first.id, answer: 'It prints n.' });
	await post(home, { roomId: first.id, answer: 'It must stop at n == 0, or the calls never end.' });
	assert.equal((await store.checks(home, [owner])).length, 2, 'both judgments stay stored');
	assert.deepEqual(mapView(recursion.map, await store.mapChecks(home, [owner])).rooms[0].marks, ['placed']);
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

test('"Start at the beginning" saves the map with no check, and "Start with" opens the chosen room on it', async (t) => {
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

// LearnVector idea (2026-12-11): the learner says once where they will use a map, and every room's tutor reads it.
test('"Start with" keeps where the learner will use the map, for every conversation of that map', async (t) => {
	const { store, post } = await open(t, async () => '{"result":"correct"}');
	await post(home, {});
	assert.equal((await post(`${owner}:blank`, { from: home, roomId: first.id, use: '   ' }, 'map/link')).status, 200, 'a blank use is no use');
	assert.equal(await mapUseFor(store, `${owner}:blank`), undefined);
	assert.equal((await post(`${owner}:long`, { from: home, roomId: first.id, use: 'x'.repeat(201) }, 'map/link')).status, 400);
	assert.equal((await post(`${owner}:odd`, { from: home, roomId: first.id, use: 7 }, 'map/link')).status, 400);
	assert.equal((await post(`${owner}:begin`, { from: home, roomId: second.id, use: '  Pricing at\n my bakery ' }, 'map/link')).status, 200);
	assert.equal(await store.mapUse(home, [owner]), 'Pricing at my bakery', 'kept on the map, as one plain line');
	assert.equal(await mapUseFor(store, `${owner}:begin`), 'Pricing at my bakery');
	assert.equal((await post(`${owner}:later`, { from: `${owner}:begin`, roomId: third.id }, 'map/link')).status, 200);
	assert.equal(await mapUseFor(store, `${owner}:later`), 'Pricing at my bakery', 'a later room of the same map reads it too');
	assert.equal(await mapUseFor(store, `${owner}:other`), undefined, 'a conversation of no map reads none');
});

test('the map of a begun conversation says the learner is in the room they chose, until they answer in it', async (t) => {
	const { store, app, post } = await open(t, async () => '{"result":"correct"}');
	for (const room of [first, second, third]) await post(home, { roomId: room.id, answer: 'An answer with every key idea.' });
	const next = `${owner}:begin`;
	await post(next, { from: home, roomId: second.id }, 'map/link');
	const here = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map.rooms.filter((room) => room.here).map((room) => room.id);
	assert.deepEqual(await here(next), [second.id], 'not the last placement check');
	assert.deepEqual(await here(home), [third.id], 'the map\'s own conversation still follows its latest answer');
	const [answer] = await store.checks(home, [owner]);
	await store.recordCheck(next, { ...answer, roomId: first.id, submissionId: 'submission-1', callId: 'call-1', turn: 1 });
	assert.deepEqual(await here(next), [first.id], 'then the room of this conversation\'s latest answer');
	// A room far down the map that the learner chose by name is named on their map.
	const far = recursion.map.rooms.at(-2);
	await post(`${owner}:far`, { from: home, roomId: far.id }, 'map/link');
	const shown = (await (await app.request(`/${encodeURIComponent(`${owner}:far`)}/map`)).json()).map.rooms.find((room) => room.id === far.id);
	assert.deepEqual([shown.here, shown.title], [true, far.title]);
});

// Phone dogfood, 2026-12-17: Home's Continue started a new conversation each time, so a room showed its first question
// again after the learner had answered it right in the conversation they had left open.
test('Continue goes back to the room\'s open conversation; a done sitting, a check or a drafted room starts a new one', async (t) => {
	const histories = new Map();
	const snapshot = async (id) => histories.get(id) ?? { revision: 0, messages: [], submissions: [] };
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const app = new Hono();
	mountSkillMapRoute(app, store, undefined, undefined, { snapshot });
	const link = async (id, body) => {
		const response = await app.request(`/${encodeURIComponent(id)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
		assert.equal(response.status, 200);
		return response.json();
	};
	await store.saveMap(home, recursion.map);
	const [q1, q2] = recursion.checks.get(third.id);
	const asked = (question, next) => ({ kind: 'room-next', roomTitle: third.title, open: { question: question.prompt, keyIdeas: question.keyIdeas },
		...(next ? { next: { question: next.prompt, keyIdeas: next.keyIdeas } } : {}) });
	const a = `${owner}:room-a`;
	assert.deepEqual(await link(a, { from: home, roomId: third.id, resume: true }), { linked: true, opening: true }, 'no conversation in the room yet: a new one, with a written opening');
	assert.deepEqual(await link(`${owner}:room-b`, { from: home, roomId: third.id, resume: true }), { resume: a, opening: true }, 'a room opened and never answered in is the one to go back to');
	assert.equal(await store.linkedRoom(`${owner}:room-b`, [owner]), undefined, 'the unused conversation is not put on the map');
	// The learner answered the first question; the reply ended on the second, which waits.
	histories.set(a, { revision: 1, messages: [], submissions: [{ id: 's1', text: 'an answer', outcome: 'completed', step: asked(q1, q2) }] });
	assert.deepEqual(await link(`${owner}:room-c`, { from: home, roomId: third.id, resume: true }), { resume: a, opening: true }, 'a written question still waits there');
	assert.deepEqual(await link(`${owner}:other-room`, { from: home, roomId: first.id, resume: true }), { linked: true, opening: true }, 'another room has its own conversation');
	assert.deepEqual(await link(`${owner}:check`, { from: home, roomId: third.id }), { linked: true, opening: true }, 'a check from memory always starts a new conversation');
	assert.deepEqual(await link(`${owner}:room-d`, { from: home, roomId: third.id, resume: true }), { resume: `${owner}:check`, opening: true }, 'the latest conversation in the room');
	// The sitting ran out of written questions: nothing waits there.
	histories.set(`${owner}:check`, { revision: 2, messages: [], submissions: [{ id: 's1', text: 'an answer', outcome: 'completed', step: asked(q2) }] });
	assert.deepEqual(await link(`${owner}:room-e`, { from: home, roomId: third.id, resume: true }), { linked: true, opening: true }, 'a done sitting is not reopened');
	// A drafted map has no written questions: the tutor opens, and nothing says a conversation there still waits.
	const drafted = `${owner}:drafted`;
	await store.saveMap(drafted, { ...recursion.map, goal: 'Something of my own' });
	assert.deepEqual(await link(`${owner}:draft-a`, { from: drafted, roomId: third.id, resume: true }), { linked: true, opening: false });
	assert.deepEqual(await link(`${owner}:draft-b`, { from: drafted, roomId: third.id, resume: true }), { linked: true, opening: false });
});

test('placement never writes over a conversation that was started from a map room or has another map', async (t) => {
	const { store, post } = await open(t, async () => '{"result":"correct"}');
	const other = curatedById('utilitarianism').map;
	await store.saveMap(`${owner}:lesson`, other);
	await store.linkMap(home, `${owner}:lesson`, other.rooms[0].id);
	assert.equal((await post(home, { roomId: first.id, answer: 'It stops at zero.' })).status, 409);
	assert.equal((await post(home, {})).status, 409);
	assert.equal(await store.latestMap(home, [owner]), undefined);
	const baseRates = curatedHomeId(owner, 'base-rates');
	await store.saveMap(baseRates, other);
	assert.equal((await post(baseRates, { roomId: 'base-rate', answer: 'One in a thousand.' })).status, 409);
	assert.deepEqual(await store.latestMap(baseRates, [owner]), other);
	assert.deepEqual(await store.checks(baseRates, [owner]), []);
});

test('the library answers only when it is mounted', async () => {
	const inference = { operatorStatus: () => ({ state: 'unconfigured' }) };
	const off = createApp(new Hono(), inference);
	assert.equal((await off.request(appConfig.libraryPath)).status, 404);
	const on = createApp(new Hono(), inference, undefined, mountLibraryRoute);
	const response = await on.request(appConfig.libraryPath);
	assert.equal(response.status, 200);
	const { library } = await response.json();
	assert.deepEqual(library.map((entry) => entry.topic), ['Recursion', 'Base rates and test results', 'Utilitarianism', 'Engineering AI agents', 'How a language model writes']);
	assert.ok(!JSON.stringify(library).includes('keyIdeas'));
});

test('a conversation begun at a room gets its opening from code; any other conversation gets none', async (t) => {
	const { store, app, post } = await open(t, async () => '{"result":"wrong"}');
	await post(home, { roomId: first.id, answer: 'It counts up.' });
	const begun = `${owner}:begun`;
	await store.linkMap(begun, home, first.id);
	const response = await app.request(`/${encodeURIComponent(begun)}/opening`);
	assert.equal(response.status, 200);
	const { opening } = await response.json();
	assert.equal(opening.roomTitle, first.title);
	assert.equal(opening.move, 'teach');
	assert.equal(opening.lesson, recursion.lessons.get(first.id));
	assert.equal(opening.question, recursion.checks.get(first.id)[1].prompt);
	// None is an answer, not an error: a 404 here put an error in the console on every Home load (final dogfood, 2026-12-15).
	const plain = await app.request(`/${encodeURIComponent(`${owner}:plain`)}/opening`);
	assert.equal(plain.status, 200);
	assert.deepEqual(await plain.json(), { opening: null });
});

test('a due room returns its question, never a lesson or reading; history keeps its first step', async (t) => {
	let now = new Date('2026-12-08T12:00:00Z');
	const histories = new Map();
	const { store, app, post } = await open(t, async () => '{"result":"partial"}', {
		now: () => now, snapshot: async (id) => ({ submissions: histories.get(id) ?? [] }),
	});
	for (const [topic, roomId, material] of [['recursion', 'base-case', 'lesson'], ['utilitarianism', 'consequences', 'reading']]) {
		now = new Date('2026-12-08T12:00:00Z');
		const from = curatedHomeId(owner, topic);
		await post(from, { roomId, answer: 'An incomplete answer.' });
		const id = `${owner}:${roomId}`;
		await store.linkMap(id, from, roomId);
		const get = async () => {
			const response = await app.request(`/${encodeURIComponent(id)}/opening`);
			assert.equal(response.status, 200, 'a missing opening can send the learner Home');
			return (await response.json()).opening;
		};
		const ordinary = await get();
		assert.ok(ordinary[material] && ordinary.question);
		// The learner answers the opening: a spaced check comes back to a room they studied, never one only placed.
		assert.equal(await dueCheckStep(store, id, new Date('2026-12-09T12:00:00Z')), undefined, 'a room only placed in has no check due');
		const [placement] = await store.checks(from, [owner]);
		await store.recordCheck(id, { ...placement, kind: 'recall', aided: true, helpFrom: material, submissionId: 'opening-answer', callId: 'grade-opening', turn: 0 });
		now = new Date('2026-12-09T12:00:00Z');
		const step = await dueCheckStep(store, id, now);
		const neutral = { move: 'due', roomTitle: step.title, question: step.question };
		assert.equal(neutral.question, curatedAtHome(from).checks.get(roomId).at(-1).prompt, 'the written question held back for a later day, without its key');
		assert.deepEqual(await get(), neutral);
		histories.set(id, [{ step: { kind: 'room-start', ...ordinary, keyIdeas: ['private'] } }]);
		assert.deepEqual(await get(), ordinary, 'a later due date cannot replace the original opening');
		histories.set(id, [{ step }]);
		await post(from, { roomId, answer: 'A later answer resets the due date.' });
		assert.equal(await dueCheckStep(store, id, now), undefined);
		assert.deepEqual(await get(), neutral, 'a later answer cannot add a lesson to a due start');
	}
});
