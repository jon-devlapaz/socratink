import assert from 'node:assert/strict';
import { test } from 'node:test';
import { failureTotals, monitorOutput, readRuns } from './monitor-failure-totals.mjs';

const second = 1000, minute = 60 * second;
const day = Date.parse('2026-11-29T00:00:00Z');
const counts = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
const iso = (at) => new Date(at).toISOString();
const logLine = (at, text, job = 'Production monitor', step = 'UNKNOWN STEP') => `${job}\t${step}\t${iso(at)} ${text}`;
// gh puts a byte-order mark before the first line of each step.
const runLog = (startedAt, at, output, job) =>
	[logLine(startedAt, '##[group]Run node scripts/runtime-monitor.mjs', job).replace('\t2', '\t\uFEFF2'), logLine(at, JSON.stringify(output), job)].join('\n');
// A monitor run every 15 minutes whose step takes 20 seconds, as GitHub runs it today.
const run = (startedAt, output = counts) => ({ startedAt, at: startedAt + 20 * second, output });
const every15 = (from, to) => Array.from({ length: Math.ceil((to - from) / (15 * minute)) }, (_, index) => run(from + index * 15 * minute));

test('the monitor line and its step start are read only from the production job, even when gh names the step UNKNOWN STEP', () => {
	const output = { ...counts, failures: { '2026-11-29T00:10:00.000Z': { repeated_send: 1 } } };
	const log = [
		runLog(day, day + second, { ...counts, runtimeErrors: 9 }, 'Preview monitor'),
		logLine(day, '{"cadence":"ok"}', 'Production monitor', 'Check monitor cadence'),
		'Production monitor\tUNKNOWN STEP\tnot a timestamp {"runtimeErrors":1}',
		runLog(day + minute, day + 2 * minute, output),
	].join('\n');
	assert.deepEqual(monitorOutput(log), { startedAt: day + minute, at: day + 2 * minute, output });
	assert.equal(monitorOutput(runLog(day, day + second, counts, 'Preview monitor')), undefined);
	assert.equal(monitorOutput(''), undefined);
});

test('totals keep the largest count per bucket and add up only whole buckets inside the range', () => {
	const bucket = (minutes) => iso(day + minutes * minute);
	const outputs = [
		run(day + 31 * minute, { ...counts, failures: { [bucket(10)]: { repeated_send: 1 } } }),
		run(day + 46 * minute, { ...counts, failures: { [bucket(10)]: { repeated_send: 2 }, [bucket(30)]: { repeated_send: 1, conversation_index_failed: 1 } } }),
		run(day + 61 * minute, { ...counts, failures: { [bucket(30)]: { repeated_send: 1 } } }),
	];
	assert.deepEqual(failureTotals(outputs, day + 10 * minute, day + 40 * minute).totals, { repeated_send: 3, conversation_index_failed: 1 });
	assert.deepEqual(failureTotals(outputs, day + 20 * minute, day + 40 * minute).totals, { repeated_send: 1, conversation_index_failed: 1 });
	assert.deepEqual(failureTotals(outputs, day + 10 * minute, day + 35 * minute).totals, { repeated_send: 2 },
		'a bucket that ends after the range is left out, as the unread check leaves it out');
});

test('a run every 15 minutes reads every bucket, and a gap of 35 minutes or more is named', () => {
	const steady = every15(day, day + 6 * 60 * minute);
	assert.deepEqual(failureTotals(steady, day + 60 * minute, day + 5 * 60 * minute), { totals: {}, unread: [] });
	const gap = steady.filter(({ startedAt }) => startedAt < day + 120 * minute || startedAt > day + 160 * minute);
	const { unread } = failureTotals(gap, day + 60 * minute, day + 5 * 60 * minute);
	assert.ok(unread.length > 0, 'a 55-minute gap between runs leaves a bucket unread');
	assert.ok(unread.every((key) => Date.parse(key) >= day + 60 * minute && Date.parse(key) < day + 180 * minute));
});

test('a bucket counts as read only between the latest possible read start and the step start', () => {
	// The step starts at 00:45:00 and prints at 00:46:40, so the monitor read from no later than 00:01:40 to no earlier than 00:45:00.
	const { unread } = failureTotals([{ startedAt: day + 45 * minute, at: day + 46 * minute + 40 * second, output: counts }], day, day + 50 * minute);
	assert.deepEqual(unread, [iso(day), iso(day + 40 * minute)]);
	assert.equal(failureTotals([{ at: day + 46 * minute, output: counts }], day, day + 50 * minute).unread.length, 5,
		'a run with no step start reads nothing');
	// The step starts at 00:49:30 and prints at 00:50:10: the 00:40 bucket may not have ended on the monitor's clock.
	assert.ok(failureTotals([{ startedAt: day + 49 * minute + 30 * second, at: day + 50 * minute + 10 * second, output: counts }], day, day + 60 * minute)
		.unread.includes(iso(day + 40 * minute)));
});

test('a run whose runtime read failed or was incomplete reads no bucket, so its gap is named', () => {
	const range = [day + 60 * minute, day + 120 * minute];
	const failed = [
		{ ...counts, readFailures: 1, readFailureReasons: ['runtime: non-OK HTTP status'] },
		{ ...counts, incompleteReads: 1 },
		{ ...counts, readFailures: 1 },
	];
	for (const output of failed) {
		const runs = every15(day, day + 3 * 60 * minute).map((value) => ({ ...value, output }));
		assert.equal(failureTotals(runs, ...range).unread.length, 6, JSON.stringify(output));
	}
	const requestsOnly = every15(day, day + 3 * 60 * minute)
		.map((value) => ({ ...value, output: { ...counts, readFailures: 1, readFailureReasons: ['requests: non-OK HTTP status'] } }));
	assert.deepEqual(failureTotals(requestsOnly, ...range).unread, [], 'a failed requests read does not hide runtime failures');
});

test('runs are listed one day at a time through gh, and a run with no monitor line is counted as missing', async () => {
	const lists = [];
	const output = { ...counts, failures: { '2026-11-29T00:10:00.000Z': { repeated_send: 1 } } };
	const gh = async (args) => {
		if (args[1] === 'list') {
			lists.push(args[args.indexOf('--created') + 1]);
			return JSON.stringify(lists.length === 1 ? [{ databaseId: 1 }, { databaseId: 2 }, { databaseId: 3 }] : []);
		}
		if (args[2] === '1') return runLog(day + 31 * minute, day + 32 * minute, output);
		if (args[2] === '2') throw new Error('log expired');
		return 'Production monitor\tSet up Node.js\t2026-11-29T00:00:00Z setup';
	};
	const result = await readRuns({ since: day, until: day + 36 * 60 * minute, gh });
	assert.deepEqual(result, { outputs: [{ startedAt: day + 31 * minute, at: day + 32 * minute, output }], runs: 3, missing: 2 });
	assert.deepEqual(lists, ['2026-11-28T23:15:00.000Z..2026-11-29T23:14:59.999Z', '2026-11-29T23:15:00.000Z..2026-11-30T12:44:59.999Z']);
});

test('a day that lists the gh maximum of 1,000 runs stops the totals', async () => {
	const gh = async () => JSON.stringify(Array.from({ length: 1000 }, (_, databaseId) => ({ databaseId })));
	await assert.rejects(readRuns({ since: day, until: day + 60 * minute, gh }), /1000 runs for one day/);
});
