import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { isLearnerPage } from '../../src/config/chat-wire.ts';
import { documents, firstQuestionScenarios, pageText } from './first-question-scenarios.ts';
import { runEval } from './run.ts';

test('each case sends its own goal with the document, and both share one goal call', async () => {
	const sent: string[] = [];
	const server = createServer(async (request, response) => {
		let raw = '';
		for await (const chunk of request) raw += chunk;
		sent.push(raw);
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		for (const [delta, finish] of [[{ role: 'assistant', content: 'What would you expect to see?' }, null], [{}, 'stop']]) {
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		}
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	let goalCalls = 0;
	const quote = 'Fisher information matrix is used widely in astronomy';
	try {
		const results = await runEval({ scenarios: firstQuestionScenarios.filter((s) => s.name.startsWith('first-question-fisher-matrix-')), turnTimeoutMs: 20_000,
			resolveModel: async () => ({ provider: 'jon-local', modelId: 'fake', apiKey: 'fake', contextWindow: 128000, maxTokens: 4096,
				baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` }),
			learner: async () => {
				goalCalls += 1;
				return ['Goal one', 'Goal two'].map((goal) => JSON.stringify({ goal, quote })).join('\n');
			} });
		assert.deepEqual(results.map((result) => [result.turns[0]?.learner, result.turns[0]?.outcome]), [['Goal one', 'completed'], ['Goal two', 'completed']]);
		assert.equal(goalCalls, 1);
		assert.equal(sent.length, 2);
		for (const request of sent) assert.ok(request.includes(quote), 'the tutor was sent the document');
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
});

test('every document is one the app would send', () => {
	for (const name of documents) {
		assert.ok(isLearnerPage({ id: '00000000-0000-4000-8000-000000000000', name: `${name}.pdf`, text: pageText(name) }), name);
	}
	assert.equal(firstQuestionScenarios.length, 20);
});
