import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureTotals, monitorOutput, readRuns } from './monitor-failure-totals.mjs';

const minute = 60_000;
const day = Date.parse('2026-11-29T00:00:00Z');
const counts = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
const logLine = (at, output, job = 'Production monitor', step = 'Check runtime failures') =>
	`${job}\t${step}\t${new Date(at).toISOString()} ${JSON.stringify(output)}`;
// A run every 15 minutes, as GitHub schedules the monitor today.
const runsEvery15 = (from, to, failuresAt = () => undefined) => {
	const runs = [];
	for (let at = from + 30_000; at < to; at += 15 * minute) runs.push({ at, output: { ...counts, ...(failuresAt(at) ? { failures: failuresAt(at) } : {}) } });
	return runs;
};

test('the monitor line is read only from the production job, even when gh names the step UNKNOWN STEP', () => {
	const output = { ...counts, failures: { '2026-11-29T00:10:00.000Z': { repeated_send: 1 } } };
	const log = [
		logLine(day, { ...counts, runtimeErrors: 9 }, 'Preview monitor'),
		'Production monitor\tCheck monitor cadence\t2026-11-29T00:00:00Z {"cadence":"ok"}',
		'Production monitor\tCheck runtime failures\tnot a timestamp {"runtimeErrors":1}',
		logLine(day + minute, output, 'Production monitor', 'UNKNOWN STEP'),
	].join('\n');
	assert.deepEqual(monitorOutput(log), { at: day + minute, output });
	assert.equal(monitorOutput(logLine(day, counts, 'Preview monitor')), undefined);
	assert.equal(monitorOutput(''), undefined);
});

test('totals keep the largest count per bucket and add up across buckets', () => {
	const bucket = (minutes) => new Date(day + minutes * minute).toISOString();
	const outputs = [
		{ at: day + 31 * minute, output: { ...counts, failures: { [bucket(10)]: { repeated_send: 1 } } } },
		{ at: day + 46 * minute, output: { ...counts, failures: { [bucket(10)]: { repeated_send: 2 }, [bucket(30)]: { repeated_send: 1, conversation_index_failed: 1 } } } },
		{ at: day + 61 * minute, output: { ...counts, failures: { [bucket(30)]: { repeated_send: 1 } } } },
	];
	assert.deepEqual(failureTotals(outputs, day + 10 * minute, day + 40 * minute).totals, { repeated_send: 3, conversation_index_failed: 1 });
	assert.deepEqual(failureTotals(outputs, day + 20 * minute, day + 40 * minute).totals, { repeated_send: 1, conversation_index_failed: 1 },
		'a bucket outside the range is left out');
});

test('a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named', () => {
	const steady = runsEvery15(day, day + 6 * 60 * minute);
	assert.deepEqual(failureTotals(steady, day + 60 * minute, day + 5 * 60 * minute), { totals: {}, unread: [] });
	const gap = steady.filter(({ at }) => at < day + 2 * 60 * minute || at > day + 2 * 60 * minute + 40 * minute);
	const { unread } = failureTotals(gap, day + 60 * minute, day + 5 * 60 * minute);
	assert.ok(unread.length > 0, 'a 55-minute gap between runs leaves a bucket unread');
	assert.ok(unread.every((key) => Date.parse(key) >= day + 60 * minute && Date.parse(key) < day + 3 * 60 * minute));
});

test('a bucket is never counted as read when the monitor could have missed it', () => {
	// The line prints at 00:45:30. The monitor's clock was up to a minute earlier, so it may have read only from 00:00:30.
	const { unread } = failureTotals([{ at: day + 45 * minute + 30_000, output: counts }], day, day + 50 * minute);
	assert.deepEqual(unread, ['2026-11-29T00:00:00.000Z', '2026-11-29T00:40:00.000Z']);
});

test('runs are read through gh, and a run with no monitor line is counted as missing', async () => {
	const calls = [];
	const output = { ...counts, failures: { '2026-11-29T00:10:00.000Z': { repeated_send: 1 } } };
	const gh = async (args) => {
		calls.push(args.slice(0, 2).join(' '));
		if (args[1] === 'list') return JSON.stringify([{ databaseId: 1 }, { databaseId: 2 }, { databaseId: 3 }]);
		if (args[2] === '1') return logLine(day + 31 * minute, output);
		if (args[2] === '2') throw new Error('log expired');
		return 'Production monitor\tSet up Node.js\t2026-11-29T00:00:00Z setup';
	};
	const result = await readRuns({ since: day, until: day + 60 * minute, gh });
	assert.deepEqual(result, { outputs: [{ at: day + 31 * minute, output }], runs: 3, missing: 2 });
	assert.deepEqual(calls, ['run list', 'run view', 'run view', 'run view']);
});
