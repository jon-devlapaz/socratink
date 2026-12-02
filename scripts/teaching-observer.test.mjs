import assert from 'node:assert/strict';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { markRevealRetryBodies } from '../src/learning/mark-reveal.ts';
import { openEngine } from '../src/server/durable/engine.ts';

// A short explanation passes every cheap check, so only the observer can catch it.
const shortTeaching = 'The Moon pulls the near side harder than the middle. Why might the far side bulge too?';

async function turnWith(observed) {
	await mkdir('.cache', { recursive: true });
	const directory = await mkdtemp(resolve('.cache/teaching-observer-'));
	const requests = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		const body = JSON.parse(input);
		requests.push(body);
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const corrected = JSON.stringify(body.messages).includes(markRevealRetryBodies.unmarked);
		const delta = corrected
			? { tool_calls: [{ index: 0, id: 'mark', type: 'function', function: { name: 'mark_reveal', arguments: '{"kind":"partial"}' } }] }
			: { role: 'assistant', content: shortTeaching };
		response.write(`data: ${JSON.stringify({ id: 's', model: 'synthetic', choices: [{ index: 0, delta, finish_reason: null }] })}\n\n`);
		response.write(`data: ${JSON.stringify({ id: 's', model: 'synthetic', choices: [{ index: 0, delta: {}, finish_reason: corrected ? 'tool_calls' : 'stop' }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise((done) => server.listen(0, '127.0.0.1', done));
	const seen = [];
	const work = [];
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') },
		resolveModel: async () => ({ provider: 'jon-local', modelId: 'synthetic', apiKey: 'synthetic',
			baseUrl: `http://127.0.0.1:${server.address().port}/v1`, contextWindow: 128000, maxTokens: 4096 }),
		observeTeaching: () => async (reply) => { seen.push(reply); return observed; },
		keepAlive: (promise) => work.push(promise) });
	try {
		const id = 'learner:observer';
		const submissionId = await engine.submit(id, 'I think the water bulges toward the Moon.');
		for (let n = 0; n < 300; n++) {
			const snapshot = await engine.snapshot(id);
			if (snapshot.submissions.find((s) => s.id === submissionId)?.outcome) break;
			await delay(10);
		}
		await Promise.all(work);
		return { requests, seen, snapshot: await engine.snapshot(id) };
	} finally {
		await engine.close();
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
		await rm(directory, { recursive: true, force: true });
	}
}

test('a reply the observer judges as teaching gets the mark correction, and is marked', async () => {
	const { requests, seen, snapshot } = await turnWith(true);
	assert.deepEqual(seen, [{ learnerText: 'I think the water bulges toward the Moon.', assistantText: shortTeaching }]);
	assert.equal(requests.length, 2, 'one correction request after the reply');
	const reply = snapshot.messages.find((message) => message.role === 'assistant');
	assert.ok(reply?.tools?.some((tool) => tool.name === 'mark_reveal' && !tool.isError), 'the reveal is recorded');
});

test('a reply the observer judges as a question or feedback ends the turn as before', async () => {
	const { requests, seen } = await turnWith(false);
	assert.equal(seen.length, 1);
	assert.equal(requests.length, 1, 'no correction');
});
