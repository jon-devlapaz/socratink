import assert from 'node:assert/strict';
import { test } from 'node:test';
import { runSilentMonitor } from './monitor-test-support.mjs';
import { checkRuntimeLogs } from './runtime-monitor.mjs';

const timestamp = '2026-11-14T12:00:00Z';
const now = () => Date.parse(timestamp);
const zero = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
const clean = () => Response.json({ rows: [], hasMoreRows: false });
const rejected = () => { throw new Error('PRIVATE request: denied!'); };
const unavailable = () => new Response('PRIVATE response: unavailable!', { status: 503 });
const busy = () => new Response('PRIVATE response: busy!', { status: 429 });
const forbidden = () => new Response('PRIVATE response: forbidden!', { status: 403 });
const brokenBody = () => new Response(new ReadableStream({
	pull(controller) { controller.error(new Error('PRIVATE stream: broken!')); },
}));
const malformed = () => new Response('{broken!');
const invalidRow = () => Response.json({ rows: [{ timestamp: 'PRIVATE row: invalid!' }], hasMoreRows: false });
const logged503 = () => Response.json({ rows: [{ timestamp, statusCode: 503 }], hasMoreRows: false });
const missingRows = () => Response.json({ hasMoreRows: false });
const oversized = () => new Response(new Uint8Array(4 * 1024 * 1024 + 1));

function assertResult(result, counts, exitCode, readFailureReasons) {
	assert.deepEqual(result, { counts: { ...zero, ...counts }, exitCode, readFailureReasons, failures: {} });
}

const cases = [
	['names both sources when the token is missing', {}, { readFailures: 2 }, 1,
		['runtime: missing credentials', 'requests: missing credentials'], { VERCEL_TOKEN: '' }, []],
	['names a rejected runtime request', { runtime: rejected }, { readFailures: 1 }, 1, ['runtime: request rejected']],
	['names the status after a second server error from the requests read', { requests: unavailable }, { readFailures: 1 }, 1,
		['requests: non-OK HTTP status 503'], {}, ['runtime', 'requests', 'requests'], 1],
	['passes when a busy runtime read succeeds on its one retry', { runtime: [busy, clean] }, {}, 0, [], {},
		['runtime', 'runtime', 'requests'], 1],
	['passes when a server error on the requests read succeeds on its one retry', { requests: [unavailable, clean] }, {}, 0, [], {},
		['runtime', 'requests', 'requests'], 1],
	['does not retry a permission failure', { runtime: forbidden }, { readFailures: 1 }, 1, ['runtime: non-OK HTTP status 403']],
	['names a runtime body processing error', { runtime: brokenBody }, { readFailures: 1 }, 1, ['runtime: body processing']],
	['names invalid JSON from the requests read', { requests: malformed }, { readFailures: 1 }, 1, ['requests: invalid JSON']],
	['names a runtime record validation error', { runtime: invalidRow }, { readFailures: 1 }, 1, ['runtime: record validation']],
	['names different steps for two failures in read order', { runtime: brokenBody, requests: malformed }, { readFailures: 2 }, 1,
		['runtime: body processing', 'requests: invalid JSON']],
	['distinguishes a log-service 503 from a logged 503', { runtime: unavailable, requests: logged503 },
		{ readFailures: 1, http5xx: 1 }, 1, ['runtime: non-OK HTTP status 503'], {}, ['runtime', 'runtime', 'requests'], 1],
	['does not give a read failure reason for missing rows', { runtime: missingRows }, { incompleteReads: 1 }, 1, []],
	['does not give a read failure reason for an oversized body', { runtime: oversized }, { incompleteReads: 1 }, 1, []],
	['does not read logs or give a read failure reason for an invalid preview', {}, { invalidTarget: 1 }, 1, [],
		{ MONITOR_PREVIEW_DEPLOYMENT: 'PRIVATE preview: invalid!' }, []],
	['does not give a read failure reason for clean reads', {}, {}, 0, []],
];

for (const [name, replies, counts, exitCode, reasons, settings = {}, expectedReads = ['runtime', 'requests'], expectedWaits = 0] of cases) {
	test(name, async (t) => {
		const reads = [];
		const waits = [];
		const env = { VERCEL_TOKEN: 'synthetic-monitor-token', ...settings };
		const request = async (input) => {
			const source = new URL(input).searchParams.has('level') ? 'runtime' : 'requests';
			reads.push(source);
			const reply = replies[source] ?? clean;
			return (Array.isArray(reply) ? reply[reads.filter((read) => read === source).length - 1] : reply)();
		};
		const wait = async (ms) => { waits.push(ms); };
		const result = await runSilentMonitor(t, () => checkRuntimeLogs({ env, request, now, wait }));
		assertResult(result, counts, exitCode, reasons);
		assert.deepEqual(reads, expectedReads);
		assert.deepEqual(waits, Array(expectedWaits).fill(1_000));
	});
}

test('the reason assertion rejects the counts-only baseline', () => {
	const baseline = { counts: { ...zero, readFailures: 2 }, exitCode: 1 };
	assert.throws(() => assertResult(baseline, { readFailures: 2 }, 1,
		['runtime: body processing', 'requests: invalid JSON']), { code: 'ERR_ASSERTION' });
});
