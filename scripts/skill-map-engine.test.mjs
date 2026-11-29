import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

const id = 'learner-engine:one';
const owners = ['learner-engine'];
const mapReply = JSON.stringify({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
});

/** A fake provider: the tutor always asks one question; map and grade calls get `judge(prompt)`. */
async function fixture(judge, run) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-skill-map-engine-'));
	const requests = { tutor: 0, judge: 0 };
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const last = messages.at(-1);
		const prompt = typeof last.content === 'string' ? last.content : last.content.map((part) => part.text ?? '').join('');
		const judging = messages.length === 1 && /^You (plan|grade)/.test(prompt);
		requests[judging ? 'judge' : 'tutor'] += 1;
		const reply = judging ? judge(prompt) : 'What makes a recursion stop?';
		if (reply === undefined) { response.writeHead(500); response.end(); return; }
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
	const background = [];
	const options = { target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work) };
	try { await run({ options, requests, settle: () => Promise.all(background) }); }
	finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
}

async function turn(engine, settle, text) {
	const submissionId = await engine.submit(id, text);
	for (let attempt = 0; attempt < 500; attempt++) {
		const state = await engine.snapshot(id);
		if (state.submissions.find((entry) => entry.id === submissionId)?.outcome) break;
		await delay(20);
	}
	// keepAlive gets the judge's work after the turn settles, and it may chain more.
	for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
	return submissionId;
}

test('with a store, finished turns draw a map and store a grade beside the tutor', async () => fixture(
	(prompt) => prompt.startsWith('You plan') ? mapReply
		: JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
	async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store });
		try {
			await turn(engine, settle, 'I want to learn recursion.');
			assert.ok(await store.latestMap(id, owners), 'the first turn drew a map');
			const answered = await turn(engine, settle, 'It just stops after enough runs.');
			const checks = await store.checks(id, owners);
			assert.deepEqual(checks.map((check) => [check.submissionId, check.result]), [[answered, 'wrong']]);
			assert.equal(requests.judge, 2);
			const learnerSaw = (await engine.snapshot(id)).messages.filter((m) => m.role === 'assistant').map((m) => m.text);
			assert.deepEqual(learnerSaw, ['What makes a recursion stop?', 'What makes a recursion stop?'], 'grading adds nothing the learner sees');
		} finally { await engine.close(); await store.close(); }
	}));

test('without a store, no map or grade call is made', async () => fixture(() => mapReply, async ({ options, requests, settle }) => {
	const engine = await openEngine(options);
	try {
		await turn(engine, settle, 'I want to learn recursion.');
		await turn(engine, settle, 'It just stops after enough runs.');
		assert.deepEqual(requests, { tutor: 2, judge: 0 });
	} finally { await engine.close(); }
}));

test('a failing map call leaves the turn completed', async () => fixture(() => undefined, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const engine = await openEngine({ ...options, skillMap: store });
	try {
		await turn(engine, settle, 'I want to learn recursion.');
		assert.equal((await engine.snapshot(id)).submissions[0].outcome, 'completed');
		assert.equal(await store.latestMap(id, owners), undefined);
	} finally { await engine.close(); await store.close(); }
}));
