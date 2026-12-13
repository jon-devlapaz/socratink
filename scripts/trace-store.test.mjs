import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { mountSessionRoutes } from '../src/server/session.ts';
import { recordJudged, startCall, traceIdFor } from '../src/server/trace-calls.ts';
import { createSqliteTraceStore, traceRow } from '../src/server/trace-store.ts';
import { claimInvite } from '../src/ui/session.ts';
import { cookiePairFromResponse } from './session-fixture.mjs';

async function withStore(run) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-trace-'));
	const filename = join(directory, 'trace.db');
	const store = createSqliteTraceStore(filename);
	const read = (sql) => { const database = new DatabaseSync(filename, { readOnly: true });
		try { return database.prepare(sql).all(); } finally { database.close(); } };
	try { await run(store, read); } finally { await store.close(); await rm(directory, { recursive: true, force: true }); }
}

const config = { provider: 'jon-local', modelId: 'tutor-synthetic', apiKey: 'sk-synthetic-secret', baseUrl: 'https://api.openai.com/v1',
	api: 'openai-responses', reasoningEffort: 'low', maxTokens: 16000, contextWindow: 200000 };
const reply = (overrides = {}) => ({ role: 'assistant', content: [{ type: 'text', text: 'What do you predict?' }], stopReason: 'stop',
	usage: { input: 20, output: 5, cacheRead: 0, cacheWrite: 0, totalTokens: 25, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
	api: 'openai-responses', provider: 'jon-local', model: 'tutor-synthetic', timestamp: 0, ...overrides });

test('a model call writes a start row and an end row on one span, with the whole request and reply and no key', async () => {
	await withStore(async (store, read) => {
		const end = await startCall({ store, conversationId: 'learner-1:c1', submissionId: '3', operation: 'tutor' }, config,
			{ systemPrompt: 'Teach one idea.', messages: [{ role: 'user', content: 'Why do rainbows form?', timestamp: 0 }], tools: [{ name: 'present_question' }] });
		await end(reply({ errorMessage: undefined }));
		const rows = read('SELECT * FROM socratink_events ORDER BY rowid').map(traceRow);
		assert.deepEqual(rows.map((row) => row.name), ['gen_ai.start', 'gen_ai.end']);
		const [start, finish] = rows;
		assert.equal(start.spanId, finish.spanId);
		assert.equal(start.traceId, traceIdFor('learner-1:c1', '3'));
		assert.equal(start.ownerUserId, 'learner-1');
		assert.equal(start.submissionId, '3');
		assert.equal(start.attributes['gen_ai.request.model'], 'tutor-synthetic');
		assert.equal(start.attributes['gen_ai.provider.name'], 'openai');
		assert.equal(start.attributes['socratink.operation'], 'tutor');
		assert.equal(start.attributes['gen_ai.system_instructions'], 'Teach one idea.');
		assert.equal(start.attributes['gen_ai.input.messages'][0].content, 'Why do rainbows form?');
		assert.deepEqual(start.attributes['socratink.tool_names'], ['present_question']);
		assert.deepEqual(finish.attributes['gen_ai.output.messages'], [{ role: 'assistant', content: [{ type: 'text', text: 'What do you predict?' }] }]);
		assert.equal(finish.attributes['gen_ai.usage.input_tokens'], 20);
		assert.deepEqual(finish.attributes['gen_ai.response.finish_reasons'], ['stop']);
	});
});

test('a failed call keeps its error with the key cut out', async () => {
	await withStore(async (store, read) => {
		const end = await startCall({ store, conversationId: 'learner-1:c1', operation: 'skill_map' }, config,
			{ messages: [{ role: 'user', content: 'Grade this.', timestamp: 0 }] });
		await end(reply({ stopReason: 'error', content: [], errorMessage: '401 bad key sk-synthetic-secret' }));
		const stored = JSON.stringify(read('SELECT * FROM socratink_events'));
		assert.equal(stored.includes('sk-synthetic-secret'), false);
		const finish = read("SELECT * FROM socratink_events WHERE name = 'gen_ai.end'").map(traceRow)[0];
		assert.equal(finish.attributes['error.type'], 'error');
		assert.equal(finish.attributes['socratink.error'], '401 bad key [redacted]');
	});
});

test('a trace write that fails never fails the model call', async () => {
	const failures = [];
	const original = console.error;
	console.error = (line) => failures.push(JSON.parse(line).category);
	try {
		const store = { record: async () => { throw new Error('database down'); }, recordInvite: async () => {}, close: async () => {} };
		const end = await startCall({ store, conversationId: 'learner-1:c1', operation: 'tutor' }, config, { messages: [] });
		await end(reply());
		await recordJudged({ store, conversationId: 'learner-1:c1', submissionId: '2' }, { grade: 'skipped' });
	} finally { console.error = original; }
	assert.deepEqual(failures, ['trace_write_failed', 'trace_write_failed', 'trace_write_failed']);
});

test('a judging outcome is stored on the turn\'s trace, skips included', async () => {
	await withStore(async (store, read) => {
		await recordJudged({ store, conversationId: 'learner-1:c1', submissionId: '2' }, { grade: 'skipped' });
		const [row] = read('SELECT * FROM socratink_events').map(traceRow);
		assert.equal(row.name, 'socratink.judge');
		assert.equal(row.traceId, traceIdFor('learner-1:c1', '2'));
		assert.deepEqual(row.attributes, { grade: 'skipped' });
	});
});

test('opening an invite link ties the code to the signed session; a bad code or no session is refused', async () => {
	await withStore(async (store, read) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: 'synthetic-trace-secret-0123456789abcdef', authDb: createSqliteAuthDb(':memory:'), invites: store });
		const invite = (code, cookie) => app.request(`${appConfig.sessionPath}/invite`, { method: 'POST',
			headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) }, body: JSON.stringify({ code }) });
		assert.equal((await invite('pilot-a1b2c3')).status, 401);
		const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await minted.json();
		const cookie = cookiePairFromResponse(minted);
		assert.equal((await invite('no spaces!', cookie)).status, 400);
		assert.equal((await invite('pilot-a1b2c3', cookie)).status, 204);
		assert.equal((await invite('pilot-a1b2c3', cookie)).status, 204, 'opening the link again changes nothing');
		assert.deepEqual(read('SELECT code, user_id FROM socratink_invites').map((row) => ({ ...row })), [{ code: 'pilot-a1b2c3', user_id: userId }]);
	});
});

test('without an invite store the invite route answers 404', async () => {
	const app = new Hono();
	mountSessionRoutes(app, { secret: 'synthetic-trace-secret-0123456789abcdef', authDb: createSqliteAuthDb(':memory:') });
	const response = await app.request(`${appConfig.sessionPath}/invite`, { method: 'POST', body: '{}' });
	assert.equal(response.status, 404);
});

test('the browser claims the invite once, then takes the code out of the address bar', async () => {
	const sent = [];
	const replaced = [];
	const history = { state: { level: 1 }, replaceState: (state, _title, url) => replaced.push([state, url]) };
	await claimInvite({ href: 'https://socratink.test/?invite=pilot-a1b2c3&topic=bread#top' }, history,
		async (url, init) => { sent.push([url, JSON.parse(init.body)]); return new Response(null, { status: 204 }); });
	assert.deepEqual(sent, [['/api/session/invite', { code: 'pilot-a1b2c3' }]]);
	assert.deepEqual(replaced, [[{ level: 1 }, '/?topic=bread#top']]);

	const kept = [];
	await claimInvite({ href: 'https://socratink.test/?invite=pilot-a1b2c3' }, { state: null, replaceState: () => kept.push(true) },
		async () => new Response(null, { status: 503 }));
	assert.deepEqual(kept, [], 'a failed claim keeps the code for the next load');

	await claimInvite({ href: 'https://socratink.test/' }, history, async () => assert.fail('no invite, no request'));
});
