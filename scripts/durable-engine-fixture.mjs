/** Durable engine test fixture: a fake streaming provider and helpers to drive it. */
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

export async function fixture(run, failures = 0) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-durable-engine-'));
	const target = { kind: 'sqlite', filename: join(directory, 'pi.sqlite') };
	const responses = [];
	const requests = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		requests.push(JSON.parse(body).messages);
		responses.push(response);
		if (Array.isArray(failures) ? failures.includes(responses.length) : responses.length <= failures) {
			response.writeHead(500, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ error: { message: 'Synthetic private provider error.' } }));
			return;
		}
		response.writeHead(200, { 'content-type': 'text/event-stream', 'x-routed-via': 'synthetic-route' });
		chunk(response, { role: 'assistant', reasoning_content: 'Checking the accepted request.' });
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = { provider: 'jon-local', modelId: 'synthetic', apiKey: 'synthetic-key',
		baseUrl: `http://127.0.0.1:${server.address().port}/v1`, reasoning: true, contextWindow: 128000, maxTokens: 4096 };
	try { await run({ target, requests, responses, config, options: { target, resolveModel: async () => config } }); }
	finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
}
export function chunk(response, delta, finish_reason = null) {
	response.write(`data: ${JSON.stringify({ id: 'synthetic', model: 'synthetic', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
}
export function finish(response, text = 'Completed reply.') { chunk(response, { content: text }); chunk(response, {}, 'stop'); response.end('data: [DONE]\n\n'); }
export async function until(read, predicate) {
	let value;
	for (let attempt = 0; attempt < 750; attempt++) { value = await read(); if (predicate(value)) return value; await delay(20); }
	// The last value read and the test that waited are in the message, so a timeout says what state the wait stopped on.
	let seen;
	try { seen = JSON.stringify(value) ?? String(value); } catch { seen = String(value); }
	throw new Error(`Expected durable state was not reached after 15 s. Waiting for: ${predicate}. Last value read: ${seen.length > 600 ? `${seen.slice(0, 600)}… (${seen.length} characters)` : seen}`);
}

export function finishTool(stream, name, args, id = name) {
	chunk(stream, { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
	chunk(stream, {}, 'tool_calls');
	stream.end('data: [DONE]\n\n');
}
