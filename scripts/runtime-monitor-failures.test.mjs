import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureCategories as appCategories } from '../src/server/logging.ts';
import { checkMonitorCommand, runSilentMonitor } from './monitor-test-support.mjs';
import { checkRuntimeLogs, failureCategories } from './runtime-monitor.mjs';

const now = Date.parse('2026-11-14T12:00:00Z');
const minutesAgo = (minutes) => new Date(now - minutes * 60_000).toISOString();
const env = { VERCEL_TOKEN: 'synthetic-monitor-token' };
const zero = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
const failure = (category) => JSON.stringify({ event: 'socratink_failure', category, session: 'synthetic' });
const row = (messages, minutes = 1) => ({ timestamp: minutesAgo(minutes), logs: messages.map((message) => ({ level: 'error', message })) });

async function monitor(t, rows, at = now) {
	const request = async (input) => Response.json({ hasMoreRows: false, rows: new URL(input).searchParams.has('level') ? rows : [] });
	return runSilentMonitor(t, () => checkRuntimeLogs({ env, request, now: () => at }));
}
const lastBucket = '2026-11-14T11:50:00.000Z';

test('the monitor names only the app failure categories', () => {
	assert.deepEqual(failureCategories, [...appCategories]);
});

test('a failed due lookup names the failure without exporting learner data', async (t) => {
	const result = await monitor(t, [row([failure('due_lookup_failed')])]);
	assert.deepEqual(result.failures, { [lastBucket]: { due_lookup_failed: 1 } });
});

test('a lost History write fails the run, and a repeated send is named without failing it', async (t) => {
	const result = await monitor(t, [row([failure('conversation_index_failed'), failure('repeated_send'), failure('repeated_send')])]);
	assert.deepEqual(result, { counts: { ...zero, runtimeErrors: 1 }, exitCode: 1, readFailureReasons: [],
		failures: { [lastBucket]: { conversation_index_failed: 1, repeated_send: 2 } } });
});

test('repeated sends alone leave the run passing', async (t) => {
	const result = await monitor(t, [row([failure('repeated_send')])]);
	assert.deepEqual(result, { counts: zero, exitCode: 0, readFailureReasons: [], failures: { [lastBucket]: { repeated_send: 1 } } });
});

test('a later run reports the same finished bucket with the same count, so a total takes one value per bucket', async (t) => {
	const rows = [row([failure('repeated_send')], 5), row([failure('repeated_send')], 25)];
	const first = await monitor(t, rows);
	const later = await monitor(t, rows.map((value) => ({ ...value })), now + 10 * 60_000);
	assert.deepEqual(first.failures, { '2026-11-14T11:30:00.000Z': { repeated_send: 1 }, [lastBucket]: { repeated_send: 1 } });
	assert.deepEqual(later.failures, first.failures);
});

test('a bucket that began before the read window is not named, but a History failure in it still fails the run', async (t) => {
	const result = await monitor(t, [row([failure('conversation_index_failed'), failure('repeated_send')], 44)]);
	assert.deepEqual(result, { counts: { ...zero, runtimeErrors: 1 }, exitCode: 1, readFailureReasons: [], failures: {} });
});

test('a log service prefix before the JSON line does not hide the category', async (t) => {
	const result = await monitor(t, [row([`2026-11-14T11:59:00Z stderr ${failure('repeated_send')}`])]);
	assert.deepEqual(result, { counts: zero, exitCode: 0, readFailureReasons: [], failures: { [lastBucket]: { repeated_send: 1 } } });
});

test('an unknown category, private text or a plain error line fails the run but is never named', async (t) => {
	const result = await monitor(t, [row([failure('PRIVATE learner: why is the sky blue?'), 'PRIVATE plain error!',
		JSON.stringify({ event: 'other', category: 'repeated_send' }), '{broken!'])]);
	assert.deepEqual(result, { counts: { ...zero, runtimeErrors: 4 }, exitCode: 1, readFailureReasons: [], failures: {} });
});

test('the command prints the named categories', () => {
	const rows = JSON.stringify([row([failure('repeated_send')])]);
	checkMonitorCommand('scripts/runtime-monitor.mjs', {
		env,
		preload: `Date.now = () => ${now};
			globalThis.fetch = async (input) => Response.json({ hasMoreRows: false, rows: new URL(input).searchParams.has('level') ? ${rows} : [] });`,
		counts: { ...zero, failures: { [lastBucket]: { repeated_send: 1 } } }, exitCode: 0,
	});
});
