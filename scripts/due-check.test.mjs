import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure cases: a conversation opened at a due room starts with teaching or a new question instead of
// the unaided check; a room that is not due, or an unlinked conversation, gets a check anyway; the note
// never reaches the tutor.
const owner = 'learner-due';
const home = `${owner}:home`;
const map = drawMap({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
}).value;
const hoursAgo = (hours) => new Date(Date.now() - hours * 3_600_000).toISOString();

/** A map whose base-case room was last answered right, unaided, `hours` ago, and a conversation linked to that room. */
async function mapAnswered(hours, conversationId = `${owner}:practice`) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, map);
	const check = recordCheck({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
		{ map, checks: [], reveals: [], submissionId: '1', callId: 'grade-1', turn: 1, at: hoursAgo(hours) }).value;
	await store.recordCheck(home, check);
	await store.linkMap(conversationId, home, 'base-case');
	return store;
}

test('a conversation started at a room whose check is due opens with that check', async () => {
	const store = await mapAnswered(48);
	try {
		assert.deepEqual(await dueCheckStep(store, `${owner}:practice`),
			{ kind: 'due-check', roomId: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops',
				question: 'Can you name when a recursion stops?' }, 'the question Home showed opens the room');
	} finally { await store.close(); }
});

test('a room answered an hour ago is not due, and an unlinked conversation gets no check', async () => {
	const store = await mapAnswered(1);
	try {
		assert.equal(await dueCheckStep(store, `${owner}:practice`), undefined);
		assert.equal(await dueCheckStep(store, `${owner}:other`), undefined);
		assert.equal(await dueCheckStep(store, home), undefined, 'the map\'s own conversation was not started at a room');
	} finally { await store.close(); }
});

test('the engine puts the due check on the first submission and its note reaches the tutor', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-due-check-'));
	const systems = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const first = messages[0];
		const prompt = messages.at(-1);
		const text = (content) => typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
		// Map and grade calls are one user message; the tutor call starts with its system prompt.
		if (first.role === 'system') systems.push(text(first.content));
		const reply = first.role === 'system' ? 'When does a recursion stop?' : /^You grade/.test(text(prompt.content)) ? '{"skip":true}' : '{}';
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta, finish_reason = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: reply });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
		contextWindow: 128000, maxTokens: 4096 };
	const store = await mapAnswered(48);
	const background = [];
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, resolveModel: async () => config,
		skillMap: store, keepAlive: (work) => background.push(work) });
	try {
		const id = `${owner}:practice`;
		const submitted = await engine.submit(id, 'I want to practice "Base case" from my map.');
		for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
		await Promise.all(background);
		const [submission] = (await engine.snapshot(id)).submissions;
		assert.equal(submission.id, submitted);
		assert.equal(submission.step?.kind, 'due-check');
		assert.ok(systems.some((system) => system.includes('check on "Base case" is due today')), 'the step note reaches the tutor');
		assert.ok(systems.some((system) => system.includes('"Can you name when a recursion stops?"')), 'the tutor knows the question the screen showed');
	} finally {
		await engine.close(); await store.close();
		server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
		await rm(directory, { recursive: true, force: true });
	}
});
