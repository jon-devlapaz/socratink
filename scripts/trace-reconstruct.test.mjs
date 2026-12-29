import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { createSqliteConversationIndex } from '../src/server/conversation-index.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { createSqliteTraceStore } from '../src/server/trace-store.ts';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { exportTrace } from './trace-export.mjs';

// Astra's merge gate for the trace store (2026-12-13): a whole guest lesson, a failed grade included,
// must be rebuilt from durable records alone: the chat, every model call with its full request and raw
// reply, and what judging did with each turn.
const plan = drawMap({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
}).value;
const tutorMap = 'Here is where you stand.\n\n```text\nbase case   [####......]  2/5\ncall stack  [##........]  1/5\n```';

test('a guest lesson with a failed grade is rebuilt whole from stored records', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-reconstruct-'));
	let tutorCalls = 0;
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const last = messages.at(-1);
		const prompt = typeof last.content === 'string' ? last.content : last.content.map((part) => part.text ?? '').join('');
		const judging = messages.length === 1 && /^You (plan|grade)/.test(prompt);
		if (judging && prompt.startsWith('You grade')) { response.writeHead(500); response.end('grader down'); return; }
		if (!judging) tutorCalls += 1;
		const reply = tutorCalls === 2 ? tutorMap : 'What makes a recursion stop?';
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta, finish_reason = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: reply });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const app = { kind: 'sqlite', filename: join(directory, 'local.db') };
	const auth = { kind: 'sqlite', filename: join(directory, 'auth.db') };
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'reconstruct-secret-key', baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
		contextWindow: 128000, maxTokens: 4096 };
	const background = [];
	const store = createSqliteSkillMapStore(app.filename);
	const trace = createSqliteTraceStore(app.filename);
	const authDb = createSqliteAuthDb(auth.filename);
	const index = createSqliteConversationIndex(auth.filename);
	const engine = await openEngine({ target: app, resolveModel: async () => config, keepAlive: (work) => background.push(work), skillMap: store, trace });
	const guest = 'guest-reconstruct';
	const id = `${guest}:lesson`;
	const turn = async (text) => {
		await index.recordAdmitted(id, text);
		const submissionId = await engine.submit(id, text);
		for (let attempt = 0; attempt < 500; attempt++) {
			if ((await engine.snapshot(id)).submissions.find((entry) => entry.id === submissionId)?.outcome) break;
			await delay(20);
		}
		for (let round = 0; round < 3; round++) { await delay(50); await Promise.all(background); }
		return submissionId;
	};
	try {
		await trace.recordInvite('pilot-reconstruct-01', guest);
		await turn('I want to learn recursion.');
		await turn('It stops at some point.');
		await store.saveMap(id, plan);
		const failed = await turn('It just stops after enough runs.');
		await engine.close();

		const exported = await exportTrace('pilot-reconstruct-01', app, auth);
		assert.equal(exported.conversations.length, 1);
		const [lesson] = exported.conversations;
		assert.deepEqual(lesson.turns.map((entry) => [entry.learner, entry.reply]), [
			['I want to learn recursion.', 'What makes a recursion stop?'],
			['It stops at some point.', tutorMap],
			['It just stops after enough runs.', 'What makes a recursion stop?'],
		]);
		assert.deepEqual(lesson.unfinished, [], 'every model call that started also ended');
		const judged = lesson.events.filter((event) => event.name === 'socratink.judge');
		assert.deepEqual(judged.map((event) => event.attributes), [{ map: 'waiting' }, { map: 'waiting' },
			{ error: true, 'socratink.help.marked': false, 'socratink.help.statement_words': 5, 'socratink.help.after_right': false,
				'error.type': 'Error', 'socratink.error': 'The skill map call did not complete (error: 500 grader down).' }],
			'the judge row says the grade failed and why, and what help code saw in the question');
		assert.equal(judged.at(-1).submissionId, failed);
		const failedCalls = lesson.events.filter((event) => event.name === 'gen_ai.end' && event.attributes['error.type']);
		assert.ok(failedCalls.length >= 1 && failedCalls.every((event) => event.submissionId === failed), 'the failed grader call keeps its error');
		assert.match(failedCalls[0].attributes['socratink.error'], /500/u, 'and says why it failed');
		const graderStart = lesson.events.find((event) => event.name === 'gen_ai.start' && event.submissionId === failed
			&& event.attributes['socratink.operation'] === 'skill_map');
		assert.match(JSON.stringify(graderStart.attributes['gen_ai.input.messages']), /It just stops after enough runs/u, 'the grader prompt is kept');
		const tutorStart = lesson.events.find((event) => event.name === 'gen_ai.start' && event.attributes['socratink.operation'] === 'tutor');
		const tools = tutorStart.attributes['gen_ai.input.messages'].flatMap((message) => message.toolsAdded ?? []);
		assert.ok(tools.some((tool) => tool.name === 'present_question' && tool.parameters), 'full tool definitions are kept for replay');
		assert.equal(lesson.turns[2].noCheck !== undefined, true, 'no grade was stored for the failed turn');
		assert.equal(JSON.stringify(exported).includes('reconstruct-secret-key'), false);
		await assert.rejects(exportTrace('pilot-nobody-000', app, auth), /No learner opened invite/u);
	} finally {
		await store.close(); await trace.close(); await authDb.close(); await index.close();
		server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
		await rm(directory, { recursive: true, force: true });
	}
});

test('a failed database read stops the export instead of reading as no data', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-reconstruct-empty-'));
	try {
		const app = { kind: 'sqlite', filename: join(directory, 'local.db') };
		const auth = { kind: 'sqlite', filename: join(directory, 'auth.db') };
		const trace = createSqliteTraceStore(app.filename);
		await trace.recordInvite('pilot-broken-0001', 'guest-x');
		await trace.close();
		createSqliteAuthDb(auth.filename);
		// The auth file has no conversation index table: the export must say so, not return nothing.
		await assert.rejects(exportTrace('pilot-broken-0001', app, auth), /no such table: socratink_conversations/u);
	} finally { await rm(directory, { recursive: true, force: true }); }
});

// Failure case (engine audit, 2026-12-14): a learner who pressed "I don't know yet" on every placement question made
// no model call and sent no chat message, so the export found no conversation and their placement was lost.
test('placement answers on a library map are exported, also when the learner never chatted there', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-reconstruct-placement-'));
	const app = { kind: 'sqlite', filename: join(directory, 'local.db') };
	const auth = { kind: 'sqlite', filename: join(directory, 'auth.db') };
	const store = createSqliteSkillMapStore(app.filename);
	const trace = createSqliteTraceStore(app.filename);
	const authDb = createSqliteAuthDb(auth.filename);
	const index = createSqliteConversationIndex(auth.filename);
	try {
		const guest = 'guest-placement';
		const home = curatedHomeId(guest, 'base-rates');
		const curated = curatedAtHome(home);
		await trace.recordInvite('pilot-placement-01', guest);
		await store.saveMap(home, curated.map);
		const roomId = curated.map.rooms[0].id;
		await store.recordCheck(home, await gradePlacement(async () => assert.fail('"I don\'t know yet" needs no model'),
			{ map: curated.map, checks: [], roomId, check: curated.checks.get(roomId)[0], at: '2026-12-14T12:00:00.000Z' }));
		const exported = await exportTrace('pilot-placement-01', app, auth);
		assert.deepEqual(exported.conversations.map((entry) => [entry.id, entry.turns.length, entry.otherChecks.map((check) => [check.kind, check.roomId, check.dontKnow])]),
			[[home, 0, [['placement', roomId, true]]]]);
	} finally {
		await store.close(); await trace.close(); await authDb.close(); await index.close();
		await rm(directory, { recursive: true, force: true });
	}
});
