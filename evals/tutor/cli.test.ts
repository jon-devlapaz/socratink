import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

// A fake model on this machine: no paid call.
test('the log of an eval run shows each chat, so a failed check can be read without the results file', async () => {
	const server = createServer((request, response) => {
		request.resume();
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		for (const [delta, finish] of [[{ role: 'assistant', content: 'What colours have you seen in one?' }, null], [{}, 'stop']]) {
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		}
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const cwd = await mkdtemp(join(tmpdir(), 'tutor-eval-cli-'));
	try {
		const run = spawn(process.execPath, [fileURLToPath(new URL('./cli.ts', import.meta.url)), '--live', '--only', 'first-turn-diagnostic'],
			{ cwd, env: { PATH: process.env.PATH, JON_LOCAL_BASE_URL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, JON_LOCAL_API_KEY: 'fake' } });
		const [log, errors] = await Promise.all([text(run.stdout), text(run.stderr)]);
		assert.match(log, /1 learner.*: Help me understand how rainbows form\.\n {2}1 tutor.*: What colours have you seen in one\?/, errors);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
		await rm(cwd, { recursive: true, force: true });
	}
});
