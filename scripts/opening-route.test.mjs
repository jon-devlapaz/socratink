import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { curatedById } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { mountOpeningRoute } from '../src/server/opening-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// What a room shows before the learner says anything, and the way back into it. The rooms here are the library's, which the app
// no longer offers; a chat begun from one before keeps its opening. Failure cases: a due check shows a lesson; a later answer
// changes how a stored chat opened; Continue opens a second conversation on a question that still waits.
const owner = 'learner-opening';
const home = `${owner}:recursion`;
const recursion = curatedById('recursion');
const [first, second, third] = recursion.map.rooms;

async function open(t, reply, options = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const app = new Hono();
	mountOpeningRoute(app, { store, ...options });
	mountSkillMapRoute(app, store);
	const post = (id, body) => app.request(`/${encodeURIComponent(id)}/map/link`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	/** The answer to a room's first question that placement stored, on a map saved at `id`. */
	const place = async (id, topic, roomId, answer) => {
		const { map, checks } = curatedById(topic);
		if (!await store.latestMap(id, [owner])) await store.saveMap(id, map);
		await store.recordCheck(id, await gradePlacement(async () => reply, { map, checks: await store.checks(id, [owner]), roomId, check: checks.get(roomId)[0], answer,
			at: (options.now?.() ?? new Date()).toISOString(), model: 'test' }));
	};
	return { store, app, post, place };
}

test('the map of a begun conversation says the learner is in the room they chose, until they answer in it', async (t) => {
	const { store, app, post, place } = await open(t, '{"result":"correct"}');
	for (const room of [first, second, third]) await place(home, 'recursion', room.id, 'An answer with every key idea.');
	const next = `${owner}:begin`;
	await post(next, { from: home, roomId: second.id });
	const here = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/map`)).json()).map.rooms.filter((room) => room.here).map((room) => room.id);
	assert.deepEqual(await here(next), [second.id], 'not the last placement check');
	assert.deepEqual(await here(home), [third.id], 'the map\'s own conversation still follows its latest answer');
	const [answer] = await store.checks(home, [owner]);
	await store.recordCheck(next, { ...answer, roomId: first.id, submissionId: 'submission-1', callId: 'call-1', turn: 1 });
	assert.deepEqual(await here(next), [first.id], 'then the room of this conversation\'s latest answer');
	// A room far down the map that the learner chose by name is named on their map.
	const far = recursion.map.rooms.at(-2);
	await post(`${owner}:far`, { from: home, roomId: far.id });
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
	mountSkillMapRoute(app, store, undefined, { snapshot });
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
test('a conversation begun at a room gets its opening from code; any other conversation gets none', async (t) => {
	const { store, app, place } = await open(t, '{"result":"wrong"}');
	await place(home, 'recursion', first.id, 'It counts up.');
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
	const { store, app, place } = await open(t, '{"result":"partial"}', {
		now: () => now, snapshot: async (id) => ({ submissions: histories.get(id) ?? [] }),
	});
	for (const [topic, roomId, material] of [['recursion', 'base-case', 'lesson'], ['utilitarianism', 'consequences', 'reading']]) {
		now = new Date('2026-12-08T12:00:00Z');
		const from = `${owner}:${topic}`;
		await place(from, topic, roomId, 'An incomplete answer.');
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
		assert.equal(neutral.question, curatedById(topic).checks.get(roomId)[0].prompt, 'the written question they missed at placement, without its key');
		assert.deepEqual(await get(), neutral);
		histories.set(id, [{ step: { kind: 'room-start', ...ordinary, keyIdeas: ['private'] } }]);
		assert.deepEqual(await get(), ordinary, 'a later due date cannot replace the original opening');
		histories.set(id, [{ step }]);
		await place(from, topic, roomId, 'A later answer resets the due date.');
		assert.equal(await dueCheckStep(store, id, now), undefined);
		assert.deepEqual(await get(), neutral, 'a later answer cannot add a lesson to a due start');
	}
});