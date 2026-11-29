// Adds up the runtime monitor's `failures` across its GitHub Actions runs, for error analysis.
// Usage: node scripts/monitor-failure-totals.mjs --since 2026-11-29 [--until 2026-12-13]
// It reads production runs only, keeps the largest count per bucket, and names every bucket in
// the range that no run read, because a gap there means a missed count, not a zero. The newest
// buckets stay unread until a later run reads them, so end the range at least 30 minutes ago.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const repo = 'jon-devlapaz/socratink';
const bucketMs = 600_000, readMs = 2_700_000;
const job = 'Production monitor';

/** The monitor's output, when its step started and when it printed, from one run's `gh run view --log` text. */
export function monitorOutput(log) {
	let startedAt;
	for (const line of log.split('\n')) {
		// gh sometimes names the step UNKNOWN STEP, so only the job and the line itself are trusted.
		// The first line of each step starts with a byte-order mark.
		const [jobName, , raw = ''] = line.split('\t');
		const rest = raw.replace(/^\uFEFF/u, '');
		if (jobName !== job) continue;
		const space = rest.indexOf(' ');
		const at = Date.parse(rest.slice(0, space));
		const text = rest.slice(space + 1);
		if (!Number.isFinite(at)) continue;
		if (text === '##[group]Run node scripts/runtime-monitor.mjs') startedAt = at;
		if (!text.startsWith('{"runtimeErrors"')) continue;
		try { return { startedAt, at, output: JSON.parse(text) }; } catch { return undefined; }
	}
	return undefined;
}

// A run read its runtime logs in full only with no incomplete read and no failed runtime read.
// Older output has no reasons, so any read failure there counts as a failed runtime read.
function readRuntimeInFull({ incompleteReads, readFailures, readFailureReasons = [] }) {
	return incompleteReads === 0 && (readFailures === 0
		|| (readFailureReasons.length === readFailures && readFailureReasons.every((reason) => reason.startsWith('requests:'))));
}

/** Totals per category over [since, until), and the buckets in that range that no run read. */
export function failureTotals(outputs, since, until) {
	const largest = new Map();
	const read = new Set();
	for (const { startedAt, at, output } of outputs) {
		// The monitor's clock falls between its step start and its output line. Coverage uses the
		// latest possible start and the earliest possible end, so a gap may be overstated, never hidden.
		if (startedAt !== undefined && readRuntimeInFull(output)) {
			for (let bucket = Math.ceil((at - readMs) / bucketMs) * bucketMs; bucket + bucketMs <= startedAt; bucket += bucketMs) read.add(bucket);
		}
		for (const [key, categories] of Object.entries(output.failures ?? {})) {
			for (const [category, count] of Object.entries(categories)) {
				const id = `${key} ${category}`;
				largest.set(id, Math.max(largest.get(id) ?? 0, count));
			}
		}
	}
	const totals = {};
	for (const [id, count] of largest) {
		const [key, category] = id.split(' ');
		const bucket = Date.parse(key);
		if (bucket >= since && bucket + bucketMs <= until) totals[category] = (totals[category] ?? 0) + count;
	}
	const unread = [];
	for (let bucket = Math.ceil(since / bucketMs) * bucketMs; bucket + bucketMs <= until; bucket += bucketMs) {
		if (!read.has(bucket)) unread.push(new Date(bucket).toISOString());
	}
	return { totals, unread };
}

// gh returns at most 1,000 runs per list, so the range is listed one day at a time.
const listLimit = 1000, dayMs = 86_400_000;

/** Reads every production monitor run created in the range, through the `gh` CLI. */
export async function readRuns({ since, until, gh }) {
	const listed = [];
	for (let from = since - readMs; from < until + readMs; from += dayMs) {
		const to = Math.min(from + dayMs, until + readMs);
		const day = JSON.parse(await gh(['run', 'list', '-R', repo, '--workflow', 'runtime-monitor.yml', '--limit', String(listLimit),
			'--created', `${new Date(from).toISOString()}..${new Date(to - 1).toISOString()}`, '--json', 'databaseId']));
		if (day.length >= listLimit) throw new Error(`gh listed ${listLimit} runs for one day, so some may be missing.`);
		listed.push(...day);
	}
	const outputs = [];
	let missing = 0;
	for (let index = 0; index < listed.length; index += 8) {
		const logs = await Promise.all(listed.slice(index, index + 8)
			.map(({ databaseId }) => gh(['run', 'view', String(databaseId), '-R', repo, '--log']).catch(() => '')));
		for (const log of logs) {
			const output = monitorOutput(log);
			if (output) outputs.push(output); else missing++;
		}
	}
	return { outputs, runs: listed.length, missing };
}

if (import.meta.main) {
	const value = (name) => { const at = process.argv.indexOf(name); return at > 0 ? process.argv[at + 1] : undefined; };
	const since = Date.parse(value('--since') ?? ''), until = value('--until') ? Date.parse(value('--until')) : Date.now();
	if (!Number.isFinite(since) || !Number.isFinite(until) || since >= until) {
		console.error('Usage: node scripts/monitor-failure-totals.mjs --since YYYY-MM-DD [--until YYYY-MM-DD]');
		process.exit(2);
	}
	const run = promisify(execFile);
	const gh = async (args) => (await run('gh', args, { maxBuffer: 64 * 1024 * 1024 })).stdout;
	const { outputs, runs, missing } = await readRuns({ since, until, gh });
	const { totals, unread } = failureTotals(outputs, since, until);
	console.log(JSON.stringify({ since: new Date(since).toISOString(), until: new Date(until).toISOString(), runs,
		runsWithoutOutput: missing, totals, unreadBuckets: unread.length, firstUnread: unread.slice(0, 5) }, null, 2));
}
