const project = 'prj_RRYb5o7zx5CaHbmCAYzzDY8bb33Q', team = 'team_bOdbOHK6yluaErCcwM1iZaUD';

// The app's fixed failure categories (src/server/logging.ts). Only these words leave a log line.
export const failureCategories = ['submission_failed', 'submission_recovery', 'request_failed', 'conversation_index_failed',
	'probe_failed', 'repeated_send', 'tool_text_hidden', 'question_round_hidden', 'due_lookup_failed', 'room_handover_failed', 'room_mark_failed', 'room_tutor_lookup_failed', 'kept_questions_failed', 'trace_write_failed'];

// A signal is counted for error analysis, but it is not an outage, so it never fails the run.
const signalCategories = ['repeated_send', 'tool_text_hidden', 'question_round_hidden'];
// Categories are counted per fixed 10-minute bucket, and only for buckets that ended inside
// this run's 45-minute read. Several runs report the same bucket with the same count, so a
// total takes one value per bucket, and late or skipped runs lose nothing.
const bucketMs = 600_000;
const marker = '{"event":"socratink_failure"';

function failureCategory(message) {
	const at = message.indexOf(marker); // A log service prefix before the JSON line is ignored.
	if (at < 0) return undefined;
	try {
		const line = JSON.parse(message.slice(at));
		return line?.event === 'socratink_failure' && failureCategories.includes(line.category) ? line.category : undefined;
	} catch { return undefined; }
}

export async function checkRuntimeLogs({ env = process.env, request = fetch, now = Date.now,
	wait = (ms) => new Promise((done) => setTimeout(done, ms)) } = {}) {
	const counts = { runtimeErrors: 0, http5xx: 0, readFailures: 0, incompleteReads: 0, invalidTarget: 0 };
	const readFailureReasons = [];
	const failures = {};
	const preview = env.MONITOR_PREVIEW_DEPLOYMENT;
	if (preview && !/^dpl_[A-Za-z0-9]+$/.test(preview)) counts.invalidTarget = 1;
	const end = now(), start = end - 2_700_000;
	const environment = preview ? 'preview' : 'production';

	for (const source of counts.invalidTarget ? [] : ['runtime', 'requests']) {
		let step = 'missing credentials';
		try {
			if (!env.VERCEL_TOKEN) throw new Error();
			step = 'request rejected';
			const query = new URLSearchParams({ projectId: project, ownerId: team, teamId: team,
				page: '0', startDate: String(start), endDate: String(end),
				...(preview ? { deploymentId: preview } : { environment }),
				...(source === 'runtime' ? { level: 'error,fatal' } : { statusCode: '5xx' }) });
			// A busy (429) or server (5xx) answer is retried once; a second one, or any other status, fails the read.
			let response;
			for (let attempt = 1; ; attempt++) {
				response = await request(`https://api.vercel.com/v1/projects/${project}/request-logs?${query}`, {
					headers: { Authorization: `Bearer ${env.VERCEL_TOKEN}` }, redirect: 'error', signal: AbortSignal.timeout(45_000),
				});
				if (response.ok || attempt === 2 || (response.status !== 429 && response.status < 500)) break;
				await response.body?.cancel();
				await wait(1_000);
			}
			if (!response.ok) {
				step = `non-OK HTTP status ${response.status}`;
				await response.body?.cancel();
				throw new Error();
			}
			step = 'body processing';
			let bytes = 0, body = '';
			const decoder = new TextDecoder();
			for await (const chunk of response.body) {
				bytes += chunk.byteLength;
				if (bytes > 4 * 1024 * 1024) break;
				body += decoder.decode(chunk, { stream: true });
			}
			if (bytes > 4 * 1024 * 1024) { counts.incompleteReads++; continue; }
			const text = body + decoder.decode();
			step = 'invalid JSON';
			const data = JSON.parse(text);
			step = 'record validation';
			if (!Array.isArray(data?.rows) || data.hasMoreRows !== false || data.rows.length > 100) {
				counts.incompleteReads++; continue;
			}
			let incomplete = false;
			for (const row of data.rows) {
				if (!row || typeof row.timestamp !== 'string' || !Number.isFinite(Date.parse(row.timestamp))) throw new Error();
				if (Date.parse(row.timestamp) < start || Date.parse(row.timestamp) > end) { incomplete = true; continue; }
				if (row.environment !== undefined && row.environment !== environment) throw new Error();
				if (row.projectId !== undefined && row.projectId !== project) throw new Error();
				if (row.deploymentId !== undefined && (typeof row.deploymentId !== 'string' || !/^dpl_[A-Za-z0-9]+$/.test(row.deploymentId)
					|| (preview && row.deploymentId !== preview))) throw new Error();
				if (source === 'runtime' && row.logs === undefined) { incomplete = true; continue; }
				if (row.logs !== undefined && !Array.isArray(row.logs)) throw new Error();
				for (const log of row.logs ?? []) {
					if (!log || !['error', 'fatal', 'info', 'warning'].includes(log.level) || typeof log.message !== 'string'
						|| (log.messageTruncated !== undefined && typeof log.messageTruncated !== 'boolean')) throw new Error();
					if (log.messageTruncated === true) { incomplete = true; continue; }
					if (source !== 'runtime' || !['error', 'fatal'].includes(log.level)) continue;
					const category = failureCategory(log.message);
					if (!signalCategories.includes(category)) counts.runtimeErrors++;
					const bucket = Math.floor(Date.parse(row.timestamp) / bucketMs) * bucketMs;
					if (category && bucket >= start && bucket + bucketMs <= end) {
						const key = new Date(bucket).toISOString();
						failures[key] = { ...failures[key], [category]: (failures[key]?.[category] ?? 0) + 1 };
					}
				}
				if (source === 'requests') {
					if (!Number.isInteger(row.statusCode) || row.statusCode < 500 || row.statusCode > 599) throw new Error();
					counts.http5xx++;
				}
			}
			if (incomplete) counts.incompleteReads++;
		} catch {
			// Response bodies and errors can contain private learner/provider content.
			readFailureReasons.push(`${source}: ${step}`);
		}
	}

	counts.readFailures = readFailureReasons.length;
	return { counts, exitCode: counts.runtimeErrors + counts.http5xx + counts.readFailures + counts.incompleteReads + counts.invalidTarget > 0 ? 1 : 0, readFailureReasons, failures };
}

if (import.meta.main) {
	const { counts, exitCode, readFailureReasons, failures } = await checkRuntimeLogs();
	console.log(JSON.stringify({ ...counts, ...(readFailureReasons.length ? { readFailureReasons } : {}),
		...(Object.keys(failures).length ? { failures } : {}) }));
	process.exitCode = exitCode;
}
