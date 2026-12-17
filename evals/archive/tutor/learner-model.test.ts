import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:http';
import test from 'node:test';
import { appConfig } from '../../../src/config/app.config.ts';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { operatorComplete } from '../../../src/server/durable/provider.ts';
import { learnerModel } from '../../tutor/learner-model.ts';

test('the learner is the tutor\'s own model unless SOCRATINK_LEARNER_MODEL names a Claude model with its key', () => {
	assert.deepEqual(learnerModel({}), {});
	assert.match(learnerModel({ SOCRATINK_LEARNER_MODEL: 'gpt-6.2-sol', ANTHROPIC_API_KEY: 'k' }).problem ?? '', /claude- model/);
	assert.match(learnerModel({ SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5' }).problem ?? '', /ANTHROPIC_API_KEY is not/);
	const { config } = learnerModel({ SOCRATINK_LEARNER_MODEL: ' claude-haiku-5-5 ', ANTHROPIC_API_KEY: 'anthropic-key' });
	assert.equal(config?.modelId, 'claude-haiku-5-5');
	assert.equal(config?.apiKey, 'anthropic-key');
	assert.equal(config?.baseUrl, appConfig.anthropicBaseUrl);
	assert.equal(config?.api, 'anthropic-messages');
	assert.equal(config?.reasoningEffort, 'low');
});

// Failure case (run 47766337798): every exam stopped before its first call, because the learner config
// failed the operator's own checks. A stub learner in eval.test.ts never reached the real call path.
test('the learner config makes a real Messages API call through the operator path', async () => {
	const seen: { path: string; key: string | undefined; model: unknown }[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		seen.push({ path: request.url!, key: request.headers['x-api-key'] as string | undefined, model: (JSON.parse(input) as { model?: unknown }).model });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (event: { type: string }) => response.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
		emit({ type: 'message_start', message: { id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content: [],
			stop_reason: null, usage: { input_tokens: 10, output_tokens: 1 } } } as never);
		emit({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } as never);
		emit({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'One high tide, facing the Moon.' } } as never);
		emit({ type: 'content_block_stop', index: 0 } as never);
		emit({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 8 } } as never);
		emit({ type: 'message_stop' });
		response.end();
	});
	server.listen(0, '127.0.0.1');
	await once(server, 'listening');
	const address = server.address();
	assert(address && typeof address !== 'string');
	try {
		const { config } = learnerModel({ SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5', ANTHROPIC_API_KEY: 'anthropic-key' });
		assert(config);
		const reply = await operatorComplete({ ...config, baseUrl: `http://127.0.0.1:${address.port}` },
			normalizeContext({ messages: [{ role: 'user', content: 'Why are there two high tides?', timestamp: Date.now() }] }), { signal: AbortSignal.timeout(10_000) });
		const text = reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
		assert.equal(text, 'One high tide, facing the Moon.', reply.errorMessage ?? '');
		assert.match(seen[0]?.path ?? '', /^\/v1\/messages/u);
		assert.equal(seen[0]?.key, 'anthropic-key');
		assert.equal(seen[0]?.model, 'claude-haiku-5-5');
	} finally {
		server.close();
		server.closeAllConnections();
	}
});
