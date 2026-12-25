import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';

// Wrapping a call in `new Request` lets Node collect the link between the caller's signal and the request, so a
// cancel after a garbage collection was lost and the durable smoke failed at random in CI.
const probe = `
	import { setTimeout as delay } from 'node:timers/promises';
	const stop = new AbortController();
	const call = fetch(process.env.PROBE_URL, { method: 'POST', body: '{}', signal: stop.signal })
		.then(() => 'answered', (error) => error.name + ' ' + error.message);
	for (let i = 0; i < 3; i++) { await delay(20); gc(); }
	stop.abort();
	console.log(await Promise.race([call, delay(2_000, 'cancel lost')]));
	process.exit(0);
`;
for (const [name, variable, url] of [
	['postgres-smoke-preload.mjs', 'POSTGRES_SMOKE_FIXTURE_ORIGIN'],
	['postgres-smoke-preload.mjs', 'POSTGRES_SMOKE_FIXTURE_ORIGIN', 'https://oauth2.googleapis.com/token'],
	['request-path-smoke-preload.mjs', 'REQUEST_PATH_SMOKE_PROVIDER_ORIGIN'],
]) {
	test(`${name} keeps a cancel working after a garbage collection${url ? ', redirected' : ''}`, async () => {
		const silent = createServer(() => {});
		await new Promise((resolve) => silent.listen(0, '127.0.0.1', resolve));
		const origin = `http://127.0.0.1:${silent.address().port}`;
		try {
			const { stdout } = await promisify(execFile)(process.execPath, ['--expose-gc',
				'--import', fileURLToPath(new URL(`./${name}`, import.meta.url)), '--input-type=module', '-e', probe],
			{ env: { PATH: process.env.PATH, PROBE_URL: url ?? `${origin}/v1`, [variable]: origin } });
			assert.match(stdout, /^AbortError /);
		} finally { silent.closeAllConnections(); silent.close(); }
	});
}
