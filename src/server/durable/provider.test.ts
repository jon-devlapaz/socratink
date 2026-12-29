import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { ROOT_CONVERSATION_ID, type EntryId } from '@earendil-works/pi-durable';
import { commitWrites } from '@earendil-works/pi-durable/testing';
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node';
import { isRetryableAssistantError } from '@earendil-works/pi-ai/utils/retry';
import { appConfig } from '../../config/app.config.ts';
import { modelConfig } from '../../inference/index.ts';
import { resolveChatModel } from '../../inference/operator.ts';
import { conversationModels, messageRoute, modelRef, operatorComplete } from './provider.ts';
import { openEngine } from './engine.ts';
import type { EngineOptions, ModelConfig, TurnRecord } from './contract.ts';
import { createSqliteTraceStore, traceRow } from '../trace-store.ts';

test('the hosted tutor sends explicit disabled reasoning and keeps its fallback models', async (t) => {
	const requests: { url: string; body: Record<string, unknown> }[] = [];
	t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
		requests.push({ url: String(input), body: JSON.parse(String(init?.body)) });
		return new Response('data: {"choices":[{"index":0,"delta":{"content":"Ready."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n',
			{ headers: { 'content-type': 'text/event-stream' } });
	});
	const operator = resolveChatModel({ VERCEL: '1', AI_GATEWAY_API_KEY: 'synthetic-key' });
	assert(operator);
	const models = conversationModels({
		target: { kind: 'sqlite', filename: ':memory:' },
		resolveModel: async () => modelConfig(operator),
	}, 'learner:synthetic', async () => undefined);
	const response = await models.streamSimple(models.getModel(modelRef.provider, modelRef.modelId)!, { messages: [] }).result();
	assert.equal(response.stopReason, 'stop');
	assert.equal(requests.length, 1);
	assert.equal(requests[0]?.url, `${appConfig.vercelAiGatewayBaseUrl}/chat/completions`);
	assert.equal(requests[0]?.body.model, appConfig.vercelAiGatewayModelId);
	assert.deepEqual(requests[0]?.body.reasoning, { effort: 'none' });
	assert.deepEqual(requests[0]?.body.models, [...appConfig.vercelAiGatewayFallbackModelIds]);
});

test('a reply from the requested hosted model is labelled with it (the gateway sends no route header)', async (t) => {
	// AI Gateway names the serving model in each chunk; pi-ai keeps it only when it differs from the request.
	t.mock.method(globalThis, 'fetch', async () => new Response(
		`data: {"id":"gen_1","model":"${appConfig.vercelAiGatewayModelId}","choices":[{"index":0,"delta":{"content":"Ready."},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n`,
		{ headers: { 'content-type': 'text/event-stream' } }));
	const operator = resolveChatModel({ VERCEL: '1', AI_GATEWAY_API_KEY: 'synthetic-key' });
	assert(operator);
	const models = conversationModels({
		target: { kind: 'sqlite', filename: ':memory:' },
		resolveModel: async () => modelConfig(operator),
	}, 'learner:synthetic', async () => undefined);
	const message = await models.streamSimple(models.getModel(modelRef.provider, modelRef.modelId)!, { messages: [] }).result();
	assert.equal(message.stopReason, 'stop');
	assert.deepEqual(messageRoute(message), { routedModel: appConfig.vercelAiGatewayModelId });
});

test('operator transport preserves keys, limits, live route headers and persisted response metadata', async () => {
	const requests: { path: string; authorization: string | undefined; body: Record<string, unknown> }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		const body = JSON.parse(input) as Record<string, unknown>;
		requests.push({ path: request.url!, authorization: request.headers.authorization, body });
		response.writeHead(200, { 'content-type': 'text/event-stream', 'x-routed-via': 'actual%2Fmodel', 'x-fallback-attempts': '2' });
		const emit = (event: unknown) => response.write(`data: ${JSON.stringify(event)}\n\n`);
		emit({ id: 'completion_1', model: 'response-model', choices: [{ index: 0, delta: { role: 'assistant', reasoning_content: 'Considering.', content: 'Ready.' }, finish_reason: null }] });
		emit({ id: 'completion_1', model: 'response-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] });
		response.write('data: [DONE]\n\n');
		response.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const baseUrl = `http://127.0.0.1:${address.port}/v1`;
	const directory = await mkdtemp(join(tmpdir(), 'socratink-native-provider-'));
	try {
		const configs: Record<string, ModelConfig> = {
			operator: { provider: 'jon-local', modelId: 'auto', apiKey: 'operator-synthetic', baseUrl,
				reasoning: true, contextWindow: 1048576, maxTokens: 131100 },
			fallback: { provider: 'jon-local', modelId: 'primary', apiKey: 'fallback-synthetic', baseUrl,
				contextWindow: 128000, maxTokens: 4096, fallbackModelIds: ['second/model'] },
		};
		const options: EngineOptions = { target: { kind: 'sqlite', filename: ':memory:' }, resolveModel: async (id) => configs[id]! };
		const responses = await Promise.all(Object.keys(configs).map(async (id) => {
			const models = conversationModels(options, id, async () => ({ selection: configs[id] }));
			const model = models.getModel(modelRef.provider, modelRef.modelId)!;
			const stream = models.streamSimple(model, { messages: [{ role: 'user', content: 'Synthetic prompt.', timestamp: 0 }] });
			let liveRoute = false;
			for await (const event of stream) {
				if ('partial' in event && messageRoute(event.partial)) liveRoute = true;
			}
			const message = await stream.result();
			assert.equal(message.stopReason, 'stop', message.errorMessage ?? 'Expected a completed response.');
			assert.equal(liveRoute, true);
			assert.deepEqual(messageRoute(message), { routedModel: 'actual/model', fallbackAttempts: 2 });
			assert.equal(JSON.stringify(message).includes('synthetic'), false, 'credentials and prompt are not response metadata');
			return message;
		}));
		const byKey = (key: string) => requests.find((request) => request.authorization === `Bearer ${key}`)!;
		assert.equal(byKey('operator-synthetic').path, '/v1/chat/completions');
		assert.equal(byKey('operator-synthetic').body.model, 'auto');
		assert.equal(byKey('operator-synthetic').body.max_tokens ?? byKey('operator-synthetic').body.max_completion_tokens, 131100);
		assert.equal(byKey('operator-synthetic').body.reasoning_effort, undefined);
		assert.equal(byKey('operator-synthetic').body.reasoning, undefined);
		assert.equal(byKey('operator-synthetic').body.models, undefined, 'a config without fallbacks sends none');
		assert.deepEqual(byKey('fallback-synthetic').body.models, ['second/model'], 'learner turns ask the gateway to fall back');
		const file = join(directory, 'metadata.sqlite');
		let storage = await openNodeSqliteStorage(file);
		await commitWrites(storage, [{ type: 'conversation', value: { id: ROOT_CONVERSATION_ID } },
			{ type: 'entry', value: { id: 2 as EntryId, conversationId: ROOT_CONVERSATION_ID, kind: 'pi.assistant', model: [responses[0]!] } }], BACKGROUND_CONTEXT);
		await storage.close(BACKGROUND_CONTEXT);
		storage = await openNodeSqliteStorage(file);
		try {
			const entry = await storage.entry(2 as EntryId, BACKGROUND_CONTEXT);
			assert.deepEqual(messageRoute(entry!.entry.model![0]!), { routedModel: 'actual/model', fallbackAttempts: 2 });
		} finally { await storage.close(BACKGROUND_CONTEXT); }
	} finally {
		server.close();
		server.closeAllConnections();
		await rm(directory, { recursive: true, force: true });
	}
});

test('reflected credentials are removed from live failures, route headers and reopened native records without changing retries', async () => {
	const key = 'synthetic-private/key+value';
	const encoded = encodeURIComponent(key);
	const failures = [
		{ status: 500, message: 'Internal server error', retryable: true },
		{ status: 401, message: 'Invalid API key', retryable: false },
		{ status: 429, message: 'insufficient_quota', retryable: false },
	];
	let failure = failures[0]!;
	let success = false;
	const server = createServer(async (request, response) => {
		for await (const _chunk of request) { /* Drain the synthetic request. */ }
		response.setHeader('x-routed-via', `route-${encoded}`);
		if (success) {
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			response.end(`data: ${JSON.stringify({ id: 'synthetic', model: `model-${key}`, choices: [{ index: 0, delta: { content: 'Ready.' }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
		} else {
			response.writeHead(failure.status, { 'content-type': 'application/json', 'x-should-retry': 'false' });
			response.end(JSON.stringify({ error: { message: `${failure.message}: ${key}; encoded=${encoded}` } }));
		}
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const baseUrl = `http://127.0.0.1:${address.port}/v1`;
	const directory = await mkdtemp(join(tmpdir(), 'socratink-provider-redaction-'));
	const target = { kind: 'sqlite' as const, filename: join(directory, 'pi.sqlite') };
	const config: ModelConfig = { provider: 'jon-local', modelId: 'synthetic', apiKey: key, baseUrl, contextWindow: 128000, maxTokens: 4096 };
	const options: EngineOptions = { target, resolveModel: async () => config };
	function assertNoKey(value: unknown) {
		const serialized = JSON.stringify(value);
		assert.equal(serialized.includes(key), false, 'the resolved credential must not escape the provider boundary');
		assert.equal(serialized.includes(encoded), false, 'the encoded credential must not escape the provider boundary');
	}
	try {
		for (failure of failures) {
			const models = conversationModels({ ...options, resolveModel: async () => config }, 'learner:failure', async () => ({ selection: config }));
			const stream = models.streamSimple(models.getModel(modelRef.provider, modelRef.modelId)!, { messages: [] }, { maxRetries: 0 });
			for await (const event of stream) assertNoKey(event);
			const message = await stream.result();
			assertNoKey(message);
			assert.equal(message.stopReason, 'error');
			assert.equal(isRetryableAssistantError(message), failure.retryable);
			assert(message.errorMessage?.includes(failure.message), 'non-secret failure details remain available for retry classification');
		}
		success = true;
		const models = conversationModels(options, 'learner:route', async () => ({ selection: config }));
		const stream = models.streamSimple(models.getModel(modelRef.provider, modelRef.modelId)!, { messages: [] });
		for await (const event of stream) assertNoKey(event);
		const message = await stream.result();
		assertNoKey(message);
		assert.equal(messageRoute(message)?.routedModel, 'route-[redacted]');
		success = false;
		failure = failures[1]!;
		const background: Promise<void>[] = [];
		const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
		try {
			await engine.submit('learner:failure', 'Synthetic request.');
			await Promise.all(background);
			assert.equal((await engine.snapshot('learner:failure')).submissions[0]?.outcome, 'failed');
		} finally { await engine.close(); }
		const reopened = await openEngine(options);
		try { assertNoKey(await reopened.snapshot('learner:failure')); }
		finally { await reopened.close(); }
		const database = new DatabaseSync(target.filename, { readOnly: true });
		try {
			const records = database.prepare('SELECT writes FROM pi_commits').all();
			assert(records.length > 0, 'the real engine committed native Pi records');
			assertNoKey(records);
		} finally { database.close(); }
	} finally {
		server.close();
		server.closeAllConnections();
		await rm(directory, { recursive: true, force: true });
	}
});

test('a tutor model named by the setting goes through the Responses API with its effort, unstored, and the turn logs its tokens', async () => {
	const requests: { path: string; authorization: string | undefined; body: Record<string, unknown> }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		requests.push({ path: request.url!, authorization: request.headers.authorization, body: JSON.parse(input) as Record<string, unknown> });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (event: { type: string }) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		const message = { type: 'message', id: 'msg_1', role: 'assistant' };
		emit({ type: 'response.output_item.added', output_index: 0, item: { ...message, status: 'in_progress', content: [] } } as never);
		emit({ type: 'response.content_part.added', item_id: 'msg_1', output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } } as never);
		emit({ type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'What do you predict?' } as never);
		emit({ type: 'response.output_item.done', output_index: 0, item: { ...message, status: 'completed',
			content: [{ type: 'output_text', text: 'What do you predict?', annotations: [] }] } } as never);
		emit({ type: 'response.completed', response: { id: 'resp_1', status: 'completed', model: 'tutor-synthetic',
			usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150,
				input_tokens_details: { cached_tokens: 100 }, output_tokens_details: { reasoning_tokens: 10 } } } } as never);
		response.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const operator = resolveChatModel({ VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-synthetic',
		SOCRATINK_TUTOR_MODEL: 'tutor-synthetic', JON_LOCAL_API_KEY: 'openai-synthetic' });
	assert(operator);
	assert.equal(operator.baseUrl, appConfig.openAiBaseUrl);
	const config = { ...modelConfig(operator), baseUrl: `http://127.0.0.1:${address.port}/v1` };
	const turns: TurnRecord[] = [];
	const background: Promise<void>[] = [];
	const directory = await mkdtemp(join(tmpdir(), 'socratink-responses-route-'));
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'tutor.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work), logTurn: (turn) => turns.push(turn) });
	try {
		await engine.submit('learner:one', 'Why do rainbows form?');
		await Promise.all(background);
		const snapshot = await engine.snapshot('learner:one');
		assert.equal(snapshot.submissions[0]?.outcome, 'completed');
		assert.equal(snapshot.messages[1]?.text, 'What do you predict?');
		assert.equal(requests.length, 1);
		assert.equal(requests[0]?.path, '/v1/responses');
		assert.equal(requests[0]?.authorization, 'Bearer openai-synthetic');
		assert.equal(requests[0]?.body.model, 'tutor-synthetic');
		assert.equal(requests[0]?.body.store, false, 'OpenAI does not keep the conversation');
		assert.equal((requests[0]?.body.reasoning as { effort?: string }).effort, 'low');
		assert.equal(Array.isArray(requests[0]?.body.tools) && requests[0].body.tools.length > 0, true, 'the tutor keeps its tools');
		assert.equal(turns[0]?.status, 'completed');
		assert.deepEqual(turns[0]?.tokens, { input: 20, output: 30, cacheRead: 100, cacheWrite: 0, reasoning: 10 });
	} finally {
		await engine.close();
		server.close();
		server.closeAllConnections();
		await rm(directory, { recursive: true, force: true });
	}
});

test('a claude- tutor model goes through the Anthropic Messages API with its key, adaptive thinking at low effort, and its tokens', async () => {
	const requests: { path: string; key: string | undefined; authorization: string | undefined; body: Record<string, unknown> }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		requests.push({ path: request.url!, key: request.headers['x-api-key'] as string | undefined, authorization: request.headers.authorization,
			body: JSON.parse(input) as Record<string, unknown> });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (event: { type: string }) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		emit({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-sonnet-5-5', content: [],
			stop_reason: null, usage: { input_tokens: 20, output_tokens: 1, cache_read_input_tokens: 100, cache_creation_input_tokens: 0 } } } as never);
		emit({ type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } } as never);
		emit({ type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'Private plan: ask for a prediction.' } } as never);
		emit({ type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } } as never);
		emit({ type: 'content_block_stop', index: 0 } as never);
		emit({ type: 'content_block_start', index: 1, content_block: { type: 'text', text: '' } } as never);
		emit({ type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'What do you predict?' } } as never);
		emit({ type: 'content_block_stop', index: 1 } as never);
		emit({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 30 } } as never);
		emit({ type: 'message_stop' });
		response.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const operator = resolveChatModel({ VERCEL: '1', AI_GATEWAY_API_KEY: 'gateway-synthetic', JON_LOCAL_API_KEY: 'openai-synthetic',
		SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'anthropic-synthetic' });
	assert(operator);
	assert.equal(operator.baseUrl, appConfig.anthropicBaseUrl);
	const config = { ...modelConfig(operator), baseUrl: `http://127.0.0.1:${address.port}` };
	const turns: TurnRecord[] = [];
	const background: Promise<void>[] = [];
	const directory = await mkdtemp(join(tmpdir(), 'socratink-claude-route-'));
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'tutor.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work), logTurn: (turn) => turns.push(turn) });
	try {
		await engine.submit('learner:one', 'Why do rainbows form?');
		await Promise.all(background);
		const snapshot = await engine.snapshot('learner:one');
		assert.equal(snapshot.submissions[0]?.outcome, 'completed');
		assert.equal(snapshot.messages[1]?.text, 'What do you predict?', 'the thinking summary never reaches the learner');
		assert.equal(requests.length, 1);
		assert.match(requests[0]?.path ?? '', /^\/v1\/messages(\?|$)/u);
		assert.equal(requests[0]?.key, 'anthropic-synthetic');
		assert.equal(requests[0]?.authorization, undefined, 'the OpenAI key never goes to Anthropic');
		assert.equal(requests[0]?.body.model, 'claude-sonnet-5-5');
		assert.equal((requests[0]?.body.thinking as { type?: string } | undefined)?.type, 'adaptive', 'Sonnet 5.5 refuses budget_tokens');
		assert.equal((requests[0]?.body.output_config as { effort?: string } | undefined)?.effort, 'low');
		assert.equal(Array.isArray(requests[0]?.body.tools) && requests[0].body.tools.length > 0, true, 'the tutor keeps its tools');
		assert.equal(turns[0]?.status, 'completed');
		assert.equal(turns[0]?.tokens?.cacheRead, 100);
		assert.equal(turns[0]?.tokens?.output, 30);
	} finally {
		await engine.close();
		server.close();
		server.closeAllConnections();
		await rm(directory, { recursive: true, force: true });
	}
});

test('a room note reaches Claude inside its instructions, never as a system message after the learner (prod 2026-12-15)', async () => {
	// Sonnet 5.5 took a mid-transcript system message for text the learner pasted and dropped the room's opening question.
	const bodies: { system?: { text: string }[]; messages: { role: string; content: unknown }[] }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		bodies.push(JSON.parse(input));
		response.writeHead(500, { 'content-type': 'application/json' });
		response.end('{}');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const operator = resolveChatModel({ SOCRATINK_TUTOR_MODEL: 'claude-sonnet-5-5', ANTHROPIC_API_KEY: 'anthropic-synthetic' });
	assert(operator);
	try {
		await operatorComplete({ ...modelConfig(operator), baseUrl: `http://127.0.0.1:${address.port}` }, { messages: [
			{ role: 'system', content: 'Tutor instructions.', timestamp: 1 },
			{ role: 'system', content: 'Room note: the opening question was asked.', timestamp: 1 },
			{ role: 'user', content: 'maybe how common it is?', timestamp: 1 },
		] } as never, {});
		const body = bodies[0];
		assert(body);
		assert.match(body.system?.map((block) => block.text).join('\n') ?? '', /Room note: the opening question was asked\./u);
		const notes = body.messages.filter((message) => message.role === 'system' && JSON.stringify(message.content).includes('Room note'));
		assert.deepEqual(notes, [], 'no room note rides beside the learner message');
	} finally {
		server.close();
		server.closeAllConnections();
	}
});

// The 5.6 models are newer than the installed Pi catalog, and a model it lacks threw before any request: every reply failed.
for (const modelId of ['claude-sonnet-5-6', 'claude-opus-5-6']) test(`${modelId} is called by its own id at low effort, and reasoning after an edited note is dropped, not refused`, async () => {
	const bodies: { model?: string; thinking?: unknown; messages: { role: string; output_config?: unknown }[] }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		bodies.push(JSON.parse(input));
		response.writeHead(500, { 'content-type': 'application/json' });
		response.end('{}');
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const operator = resolveChatModel({ SOCRATINK_TUTOR_MODEL: modelId, ANTHROPIC_API_KEY: 'anthropic-synthetic' });
	assert(operator);
	try {
		await operatorComplete({ ...modelConfig(operator), baseUrl: `http://127.0.0.1:${address.port}` },
			{ messages: [{ role: 'user', content: 'maybe how common it is?', timestamp: 1 }] } as never, {});
		assert.equal(bodies[0]?.model, modelId);
		// The room note is folded into the system prompt and changes each turn. These models refuse that with a 400 unless told to drop the old reasoning.
		assert.deepEqual(bodies[0]?.thinking, { type: 'adaptive', display: 'summarized', block_binding: { prefix_mismatch_behavior: 'drop_block' } });
		assert.deepEqual(bodies[0]?.messages.at(-1)?.output_config, { effort: 'low' });
	} finally {
		server.close();
		server.closeAllConnections();
	}
});

test('with a trace store, each tutor call writes its request and reply under the learner turn, and never the key', async () => {
	const server = createServer(async (request, response) => {
		for await (const _chunk of request) { /* drain */ }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (event: { type: string }) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		const message = { type: 'message', id: 'msg_1', role: 'assistant' };
		emit({ type: 'response.output_item.added', output_index: 0, item: { ...message, status: 'in_progress', content: [] } } as never);
		emit({ type: 'response.content_part.added', item_id: 'msg_1', output_index: 0, content_index: 0, part: { type: 'output_text', text: '', annotations: [] } } as never);
		emit({ type: 'response.output_text.delta', item_id: 'msg_1', output_index: 0, content_index: 0, delta: 'What do you predict?' } as never);
		emit({ type: 'response.output_item.done', output_index: 0, item: { ...message, status: 'completed',
			content: [{ type: 'output_text', text: 'What do you predict?', annotations: [] }] } } as never);
		emit({ type: 'response.completed', response: { id: 'resp_1', status: 'completed', model: 'tutor-synthetic',
			usage: { input_tokens: 120, output_tokens: 30, total_tokens: 150 } } } as never);
		response.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	const operator = resolveChatModel({ SOCRATINK_TUTOR_MODEL: 'tutor-synthetic', JON_LOCAL_API_KEY: 'openai-synthetic' });
	assert(operator);
	const config = { ...modelConfig(operator), baseUrl: `http://127.0.0.1:${address.port}/v1` };
	const directory = await mkdtemp(join(tmpdir(), 'socratink-trace-engine-'));
	const trace = createSqliteTraceStore(join(directory, 'trace.sqlite'));
	const background: Promise<void>[] = [];
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'tutor.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work), trace });
	try {
		const submissionId = await engine.submit('learner:one', 'Why do rainbows form?');
		await Promise.all(background);
		const database = new DatabaseSync(join(directory, 'trace.sqlite'), { readOnly: true });
		const rows = database.prepare('SELECT * FROM socratink_events ORDER BY rowid').all().map(traceRow);
		database.close();
		assert.deepEqual(rows.map((row) => row.name), ['gen_ai.start', 'gen_ai.end']);
		const [start, end] = rows;
		assert.equal(start!.submissionId, submissionId);
		assert.equal(start!.conversationId, 'learner:one');
		assert.equal(start!.ownerUserId, 'learner');
		assert.equal(start!.spanId, end!.spanId);
		assert.match(JSON.stringify(start!.attributes['gen_ai.input.messages']), /Why do rainbows form\?/u);
		assert.equal((start!.attributes['gen_ai.input.messages'] as { role: string }[])[0]?.role, 'system', 'the prompt and tool declarations are kept');
		assert.match(JSON.stringify(end!.attributes['gen_ai.output.messages']), /What do you predict\?/u);
		assert.equal(end!.attributes['gen_ai.usage.output_tokens'], 30);
		assert.equal(JSON.stringify(rows).includes('openai-synthetic'), false);
	} finally {
		await engine.close();
		await trace.close();
		server.close();
		server.closeAllConnections();
		await rm(directory, { recursive: true, force: true });
	}
});
