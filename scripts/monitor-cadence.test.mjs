import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';
import { checkMonitorCadence } from './monitor-cadence.mjs';
import { checkMonitorCommand, monitorResponses, runSilentMonitor } from './monitor-test-support.mjs';

const now = Date.parse('2026-11-14T12:00:00Z');
const privateText = 'PRIVATE_TOKEN_AND_API_BODY';
const run = (id = 10, extra = {}) => ({ id, head_branch: 'main', status: 'completed', conclusion: 'success', created_at: new Date(now - 600_000).toISOString(), ...extra });
const step = (age = 600_000, extra = {}) => ({ name: 'Check runtime failures', conclusion: 'success', started_at: new Date(now - age).toISOString(), ...extra });
const jobs = (steps = [step()], extra = {}) => ({ total_count: 1, jobs: [{ name: 'Production monitor', steps, ...extra }] });
const fixture = (runs = [run()], jobReads = { 10: jobs() }) => ({ runs: { workflow_runs: runs }, jobs: jobReads });
const at = (age) => new Date(now - age).toISOString();
const listed = { newestRunCreatedAt: at(600_000) };
const runsInvalid = { readFailureReason: 'runs: record validation' };
const jobsInvalid = { readFailureReason: 'jobs: record validation' };

describe('checkMonitorCadence', () => {
	const cases = [
		['recent scan', fixture(), {}],
		['just inside the 45-minute boundary', fixture([run()], { 10: jobs([step(2_699_999)]) }), {}],
		['45-minute boundary', fixture([run()], { 10: jobs([step(2_700_000)]) }), {}],
		['stale scan', fixture([run()], { 10: jobs([step(2_700_001)]) }), { cadenceGaps: 1 }, { ...listed, newestScanStartedAt: at(2_700_001) }],
		['recovery uses successful scan from failed workflow', fixture([run(10, { conclusion: 'failure' })], { 10: jobs([step()], { conclusion: 'failure' }) }), {}],
		['current run cannot hide gap', fixture([run(100, { created_at: at(0) }), run()], { 10: jobs([step(3_000_000)]) }), { cadenceGaps: 1 }, { ...listed, newestScanStartedAt: at(3_000_000) }],
		['preview cannot hide gap', fixture([run(11), run()], { 11: jobs([step()], { name: 'Preview monitor' }), 10: jobs([step(3_000_000)]) }), { cadenceGaps: 1 }, { ...listed, newestScanStartedAt: at(3_000_000) }],
		['newer failed scan does not hide older success', fixture([run(11), run()], { 11: jobs([step(1000, { conclusion: 'failure' })]), 10: jobs() }), {}],
		['later run order does not hide fresh rerun', fixture([run(11), run()], { 11: jobs([step(3_000_000)]), 10: jobs() }), {}],
		['no prior runs', fixture([]), { missingBaseline: 1 }],
		['no successful scan', fixture([run()], { 10: jobs([step(1000, { conclusion: 'failure' })]) }), { missingBaseline: 1 }, listed],
		['preview only', fixture([run()], { 10: jobs([step()], { name: 'Preview monitor' }) }), { missingBaseline: 1 }, listed],
		['missing timestamp', fixture([run()], { 10: jobs([step(1000, { started_at: undefined })]) }), { readFailures: 1 }, jobsInvalid],
		['invalid timestamp', fixture([run()], { 10: jobs([step(1000, { started_at: privateText })]) }), { readFailures: 1 }, jobsInvalid],
		['future timestamp', fixture([run()], { 10: jobs([step(-1000)]) }), { readFailures: 1 }, jobsInvalid],
		['wrong branch', fixture([run(10, { head_branch: 'other' })]), { readFailures: 1 }, runsInvalid],
		['unfinished run', fixture([run(10, { status: 'in_progress' })]), { readFailures: 1 }, runsInvalid],
		['invalid run id', fixture([run(privateText)]), { readFailures: 1 }, runsInvalid],
		['missing runs', { runs: {}, jobs: {} }, { readFailures: 1 }, runsInvalid],
		['more than 10 runs', fixture(Array.from({ length: 11 }, (_, id) => run(id + 1))), { readFailures: 1 }, runsInvalid],
		['missing jobs', fixture([run()], { 10: {} }), { readFailures: 1 }, jobsInvalid],
		['incomplete job list', fixture([run()], { 10: { ...jobs(), total_count: 2 } }), { readFailures: 1 }, jobsInvalid],
		['missing steps', fixture([run()], { 10: jobs(undefined, { steps: undefined }) }), { readFailures: 1 }, jobsInvalid],
		['malformed JSON', { runs: privateText, jobs: {} }, { readFailures: 1 }, { readFailureReason: 'runs: invalid JSON' }],
		['HTTP failure', fixture(), { readFailures: 1 }, { readFailureReason: 'runs: non-OK HTTP status 403' }, { status: 403 }],
		['job read HTTP failure', fixture(), { readFailures: 1 }, { readFailureReason: 'jobs: non-OK HTTP status 503' }, { jobStatus: 503 }],
		['odd run creation time is left out', fixture([run(10, { created_at: privateText })], { 10: jobs([step(3_000_000)]) }), { cadenceGaps: 1 }, { newestScanStartedAt: at(3_000_000) }],
		['network failure', fixture(), { readFailures: 1 }, { readFailureReason: 'runs: request rejected' }, { network: true }],
		['oversized response is canceled', fixture(), { readFailures: 1 }, { readFailureReason: 'runs: oversized body' }, { oversize: true }],
		['missing token sends no request', fixture(), { readFailures: 1 }, { readFailureReason: 'setup: missing token or run id' }, { GITHUB_TOKEN: '' }],
		['invalid current run sends no request', fixture(), { readFailures: 1 }, { readFailureReason: 'setup: missing token or run id' }, { GITHUB_RUN_ID: privateText }],
		['bounded 10-run search', fixture(Array.from({ length: 10 }, (_, id) => run(id + 1)), Object.fromEntries(Array.from({ length: 10 }, (_, id) => [id + 1, jobs([], { name: 'Preview monitor' })]))), { missingBaseline: 1 }, listed],
	];
	for (const [name, reads, counts, details = {}, overrides = {}] of cases) {
		it(name, async (t) => {
			const { oversize, network, status, jobStatus, ...settings } = overrides;
			const env = { GITHUB_TOKEN: 'synthetic-cadence-token', GITHUB_RUN_ID: '100', ...settings };
			const api = monitorResponses((url) => {
				if (network) throw new Error(privateText);
				if (oversize) return { bytes: 1024 * 1024 + 1 };
				const runId = url.pathname.match(/\/runs\/(\d+)\/jobs$/)?.[1];
				return { data: runId ? reads.jobs[runId] : reads.runs, status: runId ? jobStatus ?? status : status };
			});
			const result = await runSilentMonitor(t, () => checkMonitorCadence({ env, request: api.request, now: () => now }));
			const expected = { cadenceGaps: 0, missingBaseline: 0, readFailures: 0, ...counts };
			assert.deepEqual(result, { counts: expected, details, exitCode: Object.values(expected).some(Boolean) ? 1 : 0 });
			assert.ok(!JSON.stringify(result).includes(privateText));
			assert.ok(api.calls.length <= 11);
			assert.deepEqual(api.canceled, oversize ? [api.calls[0].url] : []);
			if (!env.GITHUB_TOKEN || env.GITHUB_RUN_ID !== '100') assert.equal(api.calls.length, 0);
			else assert.ok(api.calls.length >= 1);
			if (name === 'bounded 10-run search') assert.equal(api.calls.length, 11);
			for (const [index, { url, options }] of api.calls.entries()) {
				assert.equal(options.method ?? 'GET', 'GET');
				assert.equal(options.redirect, 'error');
				assert.ok(options.signal instanceof AbortSignal);
				assert.equal(options.headers.Authorization, 'Bearer synthetic-cadence-token');
				assert.equal(url.origin, 'https://api.github.com');
				if (index === 0) {
					assert.equal(url.pathname, '/repos/jon-devlapaz/socratink/actions/workflows/runtime-monitor.yml/runs');
					assert.deepEqual(Object.fromEntries(url.searchParams), { branch: 'main', status: 'completed', per_page: '10', page: '1' });
				} else {
					assert.match(url.pathname, /^\/repos\/jon-devlapaz\/socratink\/actions\/runs\/\d+\/jobs$/);
					assert.notEqual(url.pathname, '/repos/jon-devlapaz/socratink/actions/runs/100/jobs');
					assert.deepEqual(Object.fromEntries(url.searchParams), { filter: 'latest', per_page: '10', page: '1' });
				}
			}
		});
	}
});

describe('monitor-cadence command', () => {
	it('a recent scan', () => {
		const response = JSON.stringify(fixture());
		checkMonitorCommand('scripts/monitor-cadence.mjs', {
			env: { GITHUB_TOKEN: 'synthetic-token', GITHUB_RUN_ID: '100' },
			preload: `Date.now = () => ${now}; const data = ${response}; globalThis.fetch = async url => Response.json(url.includes('/jobs?') ? data.jobs[10] : data.runs);`,
			counts: { cadenceGaps: 0, missingBaseline: 0, readFailures: 0 }, exitCode: 0,
		});
	});
	it('a gap names the newest run and the newest scan', () => {
		const response = JSON.stringify(fixture([run()], { 10: jobs([step(3_300_000)]) }));
		checkMonitorCommand('scripts/monitor-cadence.mjs', {
			env: { GITHUB_TOKEN: 'synthetic-token', GITHUB_RUN_ID: '100' },
			preload: `Date.now = () => ${now}; const data = ${response}; globalThis.fetch = async url => Response.json(url.includes('/jobs?') ? data.jobs[10] : data.runs);`,
			counts: { cadenceGaps: 1, missingBaseline: 0, readFailures: 0, newestRunCreatedAt: at(600_000), newestScanStartedAt: at(3_300_000) }, exitCode: 1,
		});
	});
	it('a private error returned by GitHub', () => {
		checkMonitorCommand('scripts/monitor-cadence.mjs', {
			env: { GITHUB_TOKEN: 'synthetic-cadence-token', GITHUB_RUN_ID: '100' },
			preload: 'globalThis.fetch = async () => { throw new Error("synthetic private response"); };',
			counts: { cadenceGaps: 0, missingBaseline: 0, readFailures: 1, readFailureReason: 'runs: request rejected' }, exitCode: 1,
		});
	});
	it('a missing token', () => {
		checkMonitorCommand('scripts/monitor-cadence.mjs', {
			env: {}, counts: { cadenceGaps: 0, missingBaseline: 0, readFailures: 1, readFailureReason: 'setup: missing token or run id' }, exitCode: 1,
		});
	});
});

// GitHub starts the scheduled monitor every 5 to 8 hours, whatever its cron says. A check that wants a scan more often is red
// on every run, and then nobody sees a real alarm (#664).
it('while GitHub alone starts the monitor, a scan 8 hours old does not turn its run red', async () => {
	const [workflow, hosting] = await Promise.all(['.github/workflows/runtime-monitor.yml', 'vercel.json'].map((file) => readFile(file, 'utf8')));
	if (JSON.parse(hosting).schedules['runtime-monitor'] || !/^\s*run: .*monitor-cadence\.mjs/m.test(workflow)) return;
	const data = fixture([run()], { 10: jobs([step(8 * 3_600_000)]) });
	const { exitCode } = await checkMonitorCadence({ env: { GITHUB_TOKEN: 'synthetic', GITHUB_RUN_ID: '100' }, now: () => now,
		request: async (url) => Response.json(url.includes('/jobs?') ? data.jobs[10] : data.runs) });
	assert.equal(exitCode, 0);
});
