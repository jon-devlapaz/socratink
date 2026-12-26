import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test, { describe, it } from 'node:test';
import handler from '../api/runtime-monitor.ts';

describe('runtime monitor dispatch', () => {
	const privateText = 'SYNTHETIC_PRIVATE_TOKEN_AND_ERROR';
	const cases = [
		['production', {}, 200, 1],
		['preview', { environment: 'preview' }, 204, 0],
		['public request', { headers: {} }, 400, 0],
		['wrong schedule', { headers: { 'ce-type': 'com.vercel.schedule.v1beta', 'ce-vssschedulename': 'other' } }, 400, 0],
		['wrong method', { method: 'GET' }, 400, 0],
		['missing credential', { token: '' }, 503, 0],
		['redirect rejected', { status: 302, logged: 302 }, 502, 1],
		['unexpected success body', { status: 200, logged: 200 }, 502, 1],
		['token refused', { status: 401, logged: 401 }, 502, 1],
		['network failure', { network: true, logged: 'network' }, 502, 1],
	];
	for (const [name, options, status, expectedCalls] of cases) it(name, async (t) => {
		const originalEnv = process.env;
		process.env = { ...originalEnv, VERCEL_ENV: options.environment ?? 'production', MONITOR_GITHUB_TOKEN: options.token ?? privateText };
		t.after(() => { process.env = originalEnv; });
		const calls = [];
		const errors = [];
		t.mock.method(console, 'error', (...args) => errors.push(args));
		t.mock.method(globalThis, 'fetch', async (url, init) => {
			calls.push({ url, ...init });
			if (options.network) throw new Error(privateText);
			return new Response(options.status ? privateText : null, { status: options.status ?? 204 });
		});
		const response = await handler.fetch(new Request('https://local.invalid/api/runtime-monitor', {
			method: options.method ?? 'POST', headers: options.headers ?? {
				'ce-type': 'com.vercel.schedule.v1beta', 'ce-vssschedulename': 'runtime-monitor',
			},
		}));
		assert.equal(response.status, status);
		assert.equal(await response.text(), '');
		assert.equal(calls.length, expectedCalls);
		assert.deepEqual(errors, status === 503 ? [['runtime_monitor_dispatch_unconfigured']]
			// The GitHub status (or 'network') is the only detail logged, so a broken token shows which way it broke.
			: status === 502 ? [['runtime_monitor_dispatch_failed', options.logged]] : []);
		for (const args of errors) assert.ok(!args.join(' ').includes(privateText));
		for (const call of calls) {
			assert.equal(call.url, 'https://api.github.com/repos/jon-devlapaz/socratink/actions/workflows/runtime-monitor.yml/dispatches');
			assert.equal(call.method, 'POST');
			assert.equal(call.redirect, 'error');
			assert.ok(call.signal instanceof AbortSignal);
			assert.equal(call.headers.Authorization, `Bearer ${privateText}`);
			assert.deepEqual(JSON.parse(call.body), { ref: 'main' });
		}
	});
});

// Its GitHub token expired on 2026-12-14. While scheduled, each refusal was a production error that kept the monitor red.
test('the dispatch stays private and is not scheduled', async () => {
	const config = JSON.parse(await readFile('vercel.json', 'utf8'));
	assert.deepEqual(config.functions['api/runtime-monitor.ts'].experimentalTriggers, [{ type: 'schedule/v1beta' }]);
	assert.equal(config.schedules['runtime-monitor'], undefined);
});
