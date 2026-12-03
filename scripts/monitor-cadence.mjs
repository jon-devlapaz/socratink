const repository = 'https://api.github.com/repos/jon-devlapaz/socratink';

// A failed run says why, so a stale or failed GitHub read is not mistaken for a missed scan.
// Only fixed words, HTTP status numbers and parsed timestamps leave this script.
export async function checkMonitorCadence({ env = process.env, request = fetch, now = Date.now } = {}) {
	const counts = { cadenceGaps: 0, missingBaseline: 0, readFailures: 0 };
	const details = {};
	let reason = 'setup: missing token or run id';

	async function readMetadata(source, path) {
		reason = `${source}: request rejected`;
		const response = await request(`${repository}${path}`, {
			headers: {
				Authorization: `Bearer ${env.GITHUB_TOKEN}`,
				Accept: 'application/vnd.github+json',
				'X-GitHub-Api-Version': '2026-03-10',
			},
			redirect: 'error',
			signal: AbortSignal.timeout(10_000),
		});
		if (!response.ok || !response.body) {
			reason = response.ok ? `${source}: empty body` : `${source}: non-OK HTTP status ${response.status}`;
			await response.body?.cancel();
			throw new Error();
		}
		reason = `${source}: body processing`;
		const chunks = [];
		let bytes = 0;
		for await (const chunk of response.body) {
			bytes += chunk.byteLength;
			if (bytes > 1024 * 1024) {
				reason = `${source}: oversized body`;
				throw new Error();
			}
			chunks.push(chunk);
		}
		reason = `${source}: invalid JSON`;
		const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
		reason = `${source}: record validation`;
		return data;
	}

	try {
		const currentRun = env.GITHUB_RUN_ID;
		if (!env.GITHUB_TOKEN || !/^[1-9]\d*$/.test(currentRun ?? '')) throw new Error();
		const result = await readMetadata('runs', '/actions/workflows/runtime-monitor.yml/runs?branch=main&status=completed&per_page=10&page=1');
		if (!Array.isArray(result.workflow_runs) || result.workflow_runs.length > 10) throw new Error();
		let latestScan = null, latestRun = null;
		for (const run of result.workflow_runs) {
			if (!Number.isSafeInteger(run.id) || run.id <= 0 || run.head_branch !== 'main' || run.status !== 'completed') throw new Error();
			if (String(run.id) === currentRun) continue;
			// Only explains a gap, so a missing or odd creation time is left out, not a failure.
			const created = typeof run.created_at === 'string' ? Date.parse(run.created_at) : NaN;
			if (Number.isFinite(created)) latestRun = Math.max(latestRun ?? created, created);
			const result = await readMetadata('jobs', `/actions/runs/${run.id}/jobs?filter=latest&per_page=10&page=1`);
			if (!Array.isArray(result.jobs) || result.jobs.length > 10 || result.total_count !== result.jobs.length) throw new Error();
			for (const job of result.jobs) {
				if (job.name !== 'Production monitor') continue;
				if (!Array.isArray(job.steps)) throw new Error();
				for (const step of job.steps) {
					if (step.name !== 'Check runtime failures' || step.conclusion !== 'success') continue;
					const started = typeof step.started_at === 'string' ? Date.parse(step.started_at) : NaN;
					if (!Number.isFinite(started) || started > now()) throw new Error();
					latestScan = Math.max(latestScan ?? started, started);
				}
			}
		}
		// Step start is a conservative bound on the scan's 45-minute window end.
		// A successful scan counts even when the same run reported an earlier gap.
		if (latestScan === null) counts.missingBaseline = 1;
		else if (now() - latestScan > 2_700_000) counts.cadenceGaps = 1;
		// A recent listed run with an old scan points at failed scans or stale job steps;
		// an old listed run points at missed dispatches or a stale run list.
		if (counts.missingBaseline || counts.cadenceGaps) {
			if (latestRun !== null) details.newestRunCreatedAt = new Date(latestRun).toISOString();
			if (latestScan !== null) details.newestScanStartedAt = new Date(latestScan).toISOString();
		}
	} catch {
		// Response bodies and errors are never printed; only the step that failed is named.
		counts.readFailures = 1;
		details.readFailureReason = reason;
	}

	return { counts, details, exitCode: Object.values(counts).some(Boolean) ? 1 : 0 };
}

if (import.meta.main) {
	const { counts, details, exitCode } = await checkMonitorCadence();
	console.log(JSON.stringify({ ...counts, ...details }));
	process.exitCode = exitCode;
}
