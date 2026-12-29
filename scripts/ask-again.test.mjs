import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { ownQuestion, returnsToday } from '../src/learning/ask-again.ts';
import { stepNote } from '../src/learning/step.ts';
import { askedAgain, mountAskAgainRoute, waitingQuestions } from '../src/server/ask-again.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Failure case: a learner keeps one of their own questions, and it never comes back, comes back twice, comes back to someone
// else, or comes back with its answer in view. Or a question comes back that nobody asked to keep.
const owner = 'learner-again';
const home = `${owner}:pipes`;
const pipes = 'why do pipes burst in winter?';
const saved = new Date(Date.UTC(2026, 11, 29, 15));

function routes({ store, snapshots = {}, learnerIds, now = () => saved }) {
	const app = new Hono();
	const snapshot = async (id) => snapshots[id] ?? { submissions: [], messages: [] };
	mountAskAgainRoute(app, { store, snapshot, learnerIds, now });
	const call = async (method, id, body) => {
		const response = await app.request(`/${encodeURIComponent(id)}/again`, { method, ...(body && { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }) });
		return { status: response.status, body: await response.json() };
	};
	return { call, snapshot };
}
const chat = { submissions: [{ id: '8', text: `It cracks! wait ${pipes}`, outcome: 'completed' }], messages: [] };

test('the learner\'s own question is offered, in their words, and requests for help or plain answers are not', () => {
	for (const [text, question] of [
		[`It cracks! wait ${pipes}`, pipes], ['why does ice float', 'why does ice float'], ['How do bees find home?\nI saw one today.', 'How do bees find home?'],
		['Is it the salt? Or the heat? What makes it melt?', 'What makes it melt?'],
		['Because it has air in it', undefined], ['Can I get a hint?', undefined], ['can you just tell me the answer?', undefined], ['I don\'t know', undefined], ['Because it has air in it?', undefined], ['Can you give me a clue?', undefined], ['what', undefined], ['ok?', undefined]]) {
		assert.equal(ownQuestion(text), question, text);
	}
});

test('a question comes back on the third day after it was kept, by the learner\'s own calendar', () => {
	const local = (day, hour) => new Date(2026, 11, day, hour);
	assert.equal(returnsToday(local(29, 22).toISOString(), local(31, 23).getTime()), false);
	assert.equal(returnsToday(local(29, 22).toISOString(), local(32, 6).getTime()), true);
	assert.equal(returnsToday(local(29, 1).toISOString(), local(45, 6).getTime()), true);
});

test('a kept question is stored as edited, once per message, and Undo takes it away', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const { call, snapshot } = routes({ store, snapshots: { [home]: chat } });
	assert.deepEqual((await call('GET', home)).body, { kept: {} });
	assert.equal((await call('PUT', home, { submissionId: '8', question: '  Why do pipes  burst in winter? ' })).status, 200);
	assert.equal((await call('PUT', home, { submissionId: '8', question: 'Why do pipes burst?' })).status, 200);
	assert.deepEqual((await call('GET', home)).body, { kept: { 8: { question: 'Why do pipes burst?', at: saved.toISOString() } } });
	const waiting = () => waitingQuestions({ store, peek: snapshot }, [owner]);
	assert.deepEqual((await waiting()).map(({ question, at }) => [question, at]), [['Why do pipes burst?', saved.toISOString()]]);
	assert.equal((await call('DELETE', home, { submissionId: '8' })).status, 200);
	assert.deepEqual((await call('GET', home)).body, { kept: {} });
	assert.deepEqual(await waiting(), []);
	await store.close();
});

test('only a message in this chat can be kept, with words of a sensible length', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const { call } = routes({ store, snapshots: { [home]: chat } });
	for (const body of [{ submissionId: '9', question: pipes }, { submissionId: '8', question: '   ' }, { submissionId: '8', question: 'a'.repeat(301) }, { submissionId: 8, question: pipes }, {}]) {
		assert.equal((await call('PUT', home, body)).status, 400, JSON.stringify(body));
	}
	assert.deepEqual((await call('GET', home)).body, { kept: {} });
	await store.close();
});

test('a kept question waits until its own chat has an answer, then never again, and follows a guest who signs in', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const snapshots = { [home]: chat };
	const { call, snapshot } = routes({ store, snapshots });
	await call('PUT', home, { submissionId: '8', question: pipes });
	const sources = { store, peek: snapshot };
	const [{ id }] = await waitingQuestions(sources, ['signed-in', owner]);
	const learnerIds = async () => ['signed-in', owner];
	assert.equal(await askedAgain(store, `signed-in:again-${id}`, learnerIds), pipes);
	assert.equal(await askedAgain(store, `someone-else:again-${id}`, async (user) => [user]), undefined);
	assert.equal(await askedAgain(store, home, learnerIds), undefined);
	// An answer that failed or was stopped leaves the question waiting.
	snapshots[`${owner}:again-${id}`] = { submissions: [{ id: '1', text: 'The ice', outcome: 'aborted' }], messages: [] };
	assert.equal((await waitingQuestions(sources, ['signed-in', owner])).length, 1);
	snapshots[`${owner}:again-${id}`] = { submissions: [{ id: '1', text: 'The ice', outcome: 'completed' }], messages: [] };
	assert.deepEqual(await waitingQuestions(sources, ['signed-in', owner]), []);
	await store.close();
});

test('the tutor is told the question and to say what fits and what is missing, with no verdict', () => {
	const note = stepNote({ kind: 'asked-again', question: pipes });
	assert.ok(note.includes(pipes));
	assert.match(note, /What fits/);
	assert.match(note, /What’s missing/);
});

test('the answer in a kept question\'s chat goes to the tutor with that question, and stores no credit', () => engineFixture({ script: ['Good start.', 'More.'], judge: () => '{}' }, async ({ options, requests, settle }) => {
	const lab = createSqliteRoomLabStore(':memory:');
	const maps = createSqliteSkillMapStore(':memory:');
	const { call } = routes({ store: lab, snapshots: { [home]: chat } });
	await call('PUT', home, { submissionId: '8', question: pipes });
	const [{ id }] = await waitingQuestions({ store: lab, peek: async () => ({ submissions: [], messages: [] }) }, [owner]);
	const engine = await openEngine({ ...options, skillMap: maps, curatedMaps: true, pageRooms: true, askedAgain: (chatId) => askedAgain(lab, chatId, async (user) => [user]) });
	try {
		const back = `${owner}:again-${id}`;
		await assert.rejects(engine.submit(`${owner}:again-gone`, 'The ice.', undefined, undefined, undefined, pipes), /./);
		await engine.submit(back, 'The ice gets bigger.', undefined, undefined, undefined, pipes);
		await settle();
		await engine.submit(back, 'So what does dripping do?');
		await settle();
		const { submissions } = await engine.snapshot(back);
		assert.deepEqual(submissions.map(({ step }) => step), [{ kind: 'asked-again', question: pipes }, undefined]);
		assert.ok(requests[0].includes(pipes));
		assert.deepEqual(await maps.checks(back, [owner]), []);
	} finally { await engine.close(); await maps.close(); await lab.close(); }
}));
