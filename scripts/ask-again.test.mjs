import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { backOn, ownQuestion, returnsToday } from '../src/learning/ask-again.ts';
import { stepNote } from '../src/learning/step.ts';
import { askedAgain, mountAskAgainRoute, waitingQuestions } from '../src/server/ask-again.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture, explainStep, pageMap, pageSnapshot } from './page-room-fixture.mjs';
import { helpFor, judgeSubmission, saveChat } from './saved-chats-fixture.mjs';

// Failure case: a learner keeps one of their own questions, and it never comes back, comes back twice, comes back to someone
// else, or comes back with its answer in view. Or a question comes back that nobody asked to keep.
const owner = 'learner-again';
const home = `${owner}:pipes`;
const pipes = 'why do pipes burst in winter?';
const saved = new Date(Date.UTC(2026, 11, 29, 15));
const back = '2027-01-01';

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

test('a question comes back on the third day after it was kept, on the date its learner was told, wherever they are then', () => {
	const local = (day, hour) => new Date(2026, 11, day, hour).getTime();
	assert.equal(backOn(local(29, 22)), back);
	assert.equal(backOn(local(29, 1)), back);
	assert.equal(returnsToday(back, local(31, 23)), false);
	assert.equal(returnsToday(back, local(32, 0)), true);
	assert.equal(returnsToday(back, local(45, 6)), true);
});

test('a kept question is stored as edited and stays so until it is taken back, then a new one starts afresh', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const { call, snapshot } = routes({ store, snapshots: { [home]: chat } });
	const kept = async () => (await call('GET', home)).body.kept[8];
	assert.deepEqual((await call('GET', home)).body, { kept: {} });
	const first = (await call('PUT', home, { submissionId: '8', question: '  Why do pipes  burst in winter? ', back })).body.kept;
	assert.deepEqual([first.question, first.back], ['Why do pipes burst in winter?', back]);
	// Another tab that still shows the offer: the words and the day stay, and it is told what is kept.
	assert.deepEqual((await call('PUT', home, { submissionId: '8', question: 'Why do pipes burst?', back: '2027-01-02' })).body.kept, first);
	const waiting = () => waitingQuestions({ store, peek: snapshot }, [owner]);
	// It names the message it was kept from, which is what the first screen needs to let it go.
	assert.deepEqual(await waiting(), [{ ...first, at: saved.toISOString(), conversationId: home, submissionId: '8' }]);
	assert.deepEqual((await call('DELETE', home, { submissionId: '8', id: first.id })).body, { kept: null });
	assert.equal(await kept(), undefined);
	assert.deepEqual(await waiting(), []);
	const second = (await call('PUT', home, { submissionId: '8', question: 'Why do pipes burst?', back })).body.kept;
	assert.notEqual(second.id, first.id);
	// A tab still showing the first one: its Undo leaves the second, and its card asks nothing.
	assert.deepEqual((await call('DELETE', home, { submissionId: '8', id: first.id })).body.kept, second);
	assert.deepEqual(await kept(), second);
	assert.equal(await askedAgain(store, `${owner}:again-${first.id}`, async (user) => [user]), undefined);
	await store.close();
});

test('two saves at once keep one question', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const { call } = routes({ store, snapshots: { [home]: chat } });
	const both = await Promise.all(['One?', 'Two?'].map((question) => call('PUT', home, { submissionId: '8', question, back })));
	const { question } = (await call('GET', home)).body.kept[8];
	for (const { status, body } of both) assert.ok(status === 409 || body.kept.question === question, JSON.stringify(body));
	await store.close();
});

test('only a message in this chat can be kept, with words of a sensible length', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const { call } = routes({ store, snapshots: { [home]: chat } });
	for (const body of [{ submissionId: '9', question: pipes, back }, { submissionId: '8', question: '   ', back }, { submissionId: '8', question: 'a'.repeat(301), back }, { submissionId: 8, question: pipes, back }, {},
		...[undefined, 'soon', '2026-12-29', '2027-02-01'].map((day) => ({ submissionId: '8', question: pipes, back: day }))]) {
		assert.equal((await call('PUT', home, body)).status, 400, JSON.stringify(body));
	}
	assert.deepEqual((await call('GET', home)).body, { kept: {} });
	await store.close();
});

test('a question asked while another is back can\'t be kept, so what is said about it always counts as help where it began', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const card = `${owner}:again-row-1`;
	const { call } = routes({ store, snapshots: { [card]: chat } });
	assert.equal((await call('PUT', card, { submissionId: '8', question: pipes, back })).status, 400);
	assert.deepEqual((await call('GET', card)).body, { kept: {} });
	await store.close();
});

test('a kept question waits until its own chat has an answer, then never again, and follows a guest who signs in', async () => {
	const store = createSqliteRoomLabStore(':memory:');
	const snapshots = { [home]: chat };
	const { call, snapshot } = routes({ store, snapshots });
	await call('PUT', home, { submissionId: '8', question: pipes, back });
	const sources = { store, peek: snapshot };
	const [{ id }] = await waitingQuestions(sources, ['signed-in', owner]);
	const learnerIds = async () => ['signed-in', owner];
	assert.deepEqual(await askedAgain(store, `signed-in:again-${id}`, learnerIds), { question: pipes, from: { conversationId: home, submissionId: '8' } });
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
	const note = stepNote({ kind: 'asked-again', question: pipes, from: { conversationId: home, submissionId: '8' } });
	assert.ok(note.includes(pipes));
	assert.match(note, /What fits/);
	assert.match(note, /What’s missing/);
	assert.match(note, /nothing left out or wrong .*covers the question/);
});

test('the tutor is not asked to speak again after its reply to a returned question, marked or not', async () => {
	const says = 'Ice takes more room than water. What would a glass bottle do?';
	const mark = { calls: 'mark_reveal', input: { kind: 'full_answer' } };
	// Asked again, it wrote a line to itself under the reply (tried on the preview, 2026-12-29).
	const bold = 'Ice takes more room than water. **What would a glass bottle do?**';
	for (const [script, rounds] of [[[{ says, ...mark }], 1], [[{ says: bold, ...mark }], 1], [[says], 1], [[mark, says], 2]]) await engineFixture({ script: [...script, 'Nothing more to add.'], judge: () => '{}' }, async ({ options, requests, settle }) => {
		const engine = await openEngine({ ...options, askedAgain: async () => ({ question: pipes, from: { conversationId: home, submissionId: '8' } }) });
		try {
			const card = `${owner}:again-row-1`;
			await engine.submit(card, 'I don’t know yet', undefined, undefined, undefined, pipes);
			await settle();
			assert.equal(requests.length, rounds);
			// What they are told is the feedback, so it never waits behind See it.
			assert.equal((await engine.snapshot(card)).messages.at(-1).text, script[0].says ?? says);
		} finally { await engine.close(); }
	});
});

test('the answer in a kept question\'s chat goes to the tutor with that question, and stores no credit', () => engineFixture({ script: ['Good start.', 'More.'], judge: () => '{}' }, async ({ options, requests, settle }) => {
	const lab = createSqliteRoomLabStore(':memory:');
	const maps = createSqliteSkillMapStore(':memory:');
	const { call } = routes({ store: lab, snapshots: { [home]: chat } });
	await call('PUT', home, { submissionId: '8', question: pipes, back });
	const kept = () => waitingQuestions({ store: lab, peek: async () => ({ submissions: [], messages: [] }) }, [owner]);
	const [{ id }] = await kept();
	const engine = await openEngine({ ...options, skillMap: maps, curatedMaps: true, pageRooms: true, askedAgain: (chatId) => askedAgain(lab, chatId, async (user) => [user]) });
	try {
		const card = `${owner}:again-${id}`;
		await assert.rejects(engine.submit(card, 'The ice.', undefined, undefined, undefined, 'why does ice float?'), { name: 'Error', message: /question changed/ });
		await assert.rejects(engine.submit(`${owner}:again-gone`, 'The ice.', undefined, undefined, undefined, pipes), /took this question back/);
		await engine.submit(card, 'The ice gets bigger.', undefined, undefined, undefined, pipes);
		await settle();
		await engine.submit(card, 'So what does dripping do?');
		await settle();
		const { submissions } = await engine.snapshot(card);
		assert.deepEqual(submissions.map(({ step }) => step), [{ kind: 'asked-again', question: pipes, from: { conversationId: home, submissionId: '8' } }, undefined]);
		assert.ok(requests[0].includes(pipes));
		assert.deepEqual(await maps.checks(card, [owner]), []);
	} finally { await engine.close(); await maps.close(); await lab.close(); }
}));

test('a question that came back is in no room: its chat can\'t be linked to one, and nothing in it is graded, first message or later pass', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const map = `${owner}:one`;
	await store.saveMap(map, pageMap(), saved);
	const card = `${owner}:again-row-1`;
	const app = new Hono();
	mountSkillMapRoute(app, store, async () => []);
	const link = await app.request(`/${encodeURIComponent(card)}/map/link`, { method: 'POST', body: JSON.stringify({ from: map, roomId: 'page-1' }), headers: { 'content-type': 'application/json' } });
	assert.equal(link.status, 400);
	assert.equal(await store.mapHome(card, [owner]), card);
	// Even with a link stored some other way, before its answer or after it.
	await openVisit(store, card, map, 'page-1', saved);
	const asked = { kind: 'asked-again', question: pipes, from: { conversationId: map, submissionId: '1' } };
	let calls = 0;
	for (const [step, submissionId, catchUp] of [[asked, '1', false], [explainStep, '2', false], [explainStep, '2', true]]) {
		const snapshot = pageSnapshot({ text: 'The ice.', step: asked, reply: 'Yes.' }, { text: 'It swells.', step, reply: 'Yes.' });
		assert.deepEqual(await judgeSubmission({ store, complete: async () => { calls += 1; return '{}'; }, conversationId: card, snapshot, submissionId, catchUp, now: saved }), {});
	}
	assert.deepEqual([calls, await store.checks(card, [owner])], [0, []]);
	await store.close();
});

test('what the tutor says about a question that came back is help for the room it was first asked in, and for no other', async () => {
	const at = (hours) => new Date(saved.getTime() + hours * 3_600_000);
	const map = `${owner}:one`;
	const visit = `${owner}:visit`;
	const card = `${owner}:again-row-1`;
	const reply = 'The salt pulls water in.';
	const from = { conversationId: visit, submissionId: '1' };
	const step = { kind: 'asked-again', question: pipes, from };
	const cases = [['feedback', [{ text: 'It swells.', step, reply }], ['1']],
		['talk after it', [{ text: 'It swells.', step, reply: '' }, { text: 'Why?', reply }], ['2']],
		['feedback that was stopped after it showed words', [{ text: 'It swells.', step, reply, outcome: 'aborted' }], ['1']],
		['no words shown', [{ text: 'It swells.', step, reply: '', outcome: 'aborted' }], []],
		['a question from a chat in no room', [{ text: 'It swells.', step: { ...step, from: { conversationId: `${owner}:loose`, submissionId: '1' } }, reply }], []]];
	for (const [name, turns, helped] of cases) {
		const store = createSqliteSkillMapStore(':memory:');
		const roomLab = createSqliteRoomLabStore(':memory:');
		await store.saveMap(map, pageMap(), at(-200));
		await openVisit(store, visit, map, 'page-1', at(-100));
		for (const id of [visit, `${owner}:loose`]) saveChat({ store, conversationId: id, snapshot: pageSnapshot({ text: pipes, reply: 'What do you think?' }), submissionId: '1', now: at(-100) });
		saveChat({ store, conversationId: card, snapshot: pageSnapshot(...turns), submissionId: String(turns.length), now: at(0) });
		const found = await helpFor({ store, roomLab }, map, 'page-1');
		assert.deepEqual(found.filter(({ by }) => by.startsWith(card)).map(({ by }) => by), helped.map((id) => `${card}/${id}`), name);
		await store.close();
		await roomLab.close();
	}
});
