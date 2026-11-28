import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureCategories as appCategories } from '../src/server/logging.ts';
import { checkMonitorCommand, runSilentMonitor } from './monitor-test-support.mjs';
import { checkRuntimeLogs, failureCategories } from './runtime-monitor.mjs';

const timestamp = '2026-11-14T12:00:00Z';
const env = { VERCEL_TOKEN: 'synthetic-monitor-token' };
const zero = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
const failure = (category) => JSON.stringify({ event: 'socratink_failure', category, session: 'synthetic' });
const runtimeReply = (messages) => Response.json({ hasMoreRows: false,
	rows: [{ timestamp, logs: messages.map((message) => ({ level: 'error', message })) }] });

async function monitor(t, messages) {
	const request = async (input) => new URL(input).searchParams.has('level')
		? runtimeReply(messages) : Response.json({ rows: [], hasMoreRows: false });
	return runSilentMonitor(t, () => checkRuntimeLogs({ env, request, now: () => Date.parse(timestamp) }));
}

test('the monitor names only the app failure categories', () => {
	assert.deepEqual(failureCategories, [...appCategories]);
});

test('a lost History write and a repeated send are named and counted', async (t) => {
	const result = await monitor(t, [failure('conversation_index_failed'), failure('repeated_send'), failure('repeated_send')]);
	assert.deepEqual(result, { counts: { ...zero, runtimeErrors: 3 }, exitCode: 1, readFailureReasons: [],
		failures: { conversation_index_failed: 1, repeated_send: 2 } });
});

test('an unknown category, private text or a plain error line is counted but never named', async (t) => {
	const result = await monitor(t, [failure('PRIVATE learner: why is the sky blue?'), 'PRIVATE plain error!',
		JSON.stringify({ event: 'other', category: 'repeated_send' }), '{broken!']);
	assert.deepEqual(result, { counts: { ...zero, runtimeErrors: 4 }, exitCode: 1, readFailureReasons: [], failures: {} });
});

test('the command prints the named categories', () => {
	const reply = `{ hasMoreRows: false, rows: [{ timestamp: ${JSON.stringify(timestamp)},
		logs: [{ level: 'error', message: ${JSON.stringify(failure('repeated_send'))} }] }] }`;
	checkMonitorCommand('scripts/runtime-monitor.mjs', {
		env,
		preload: `Date.now = () => ${Date.parse(timestamp)};
			globalThis.fetch = async (input) => Response.json(new URL(input).searchParams.has('level') ? ${reply} : { rows: [], hasMoreRows: false });`,
		counts: { ...zero, runtimeErrors: 1, failures: { repeated_send: 1 } }, exitCode: 1,
	});
});
