// The trusted half of the `Tutor eval` GitHub workflow (.github/workflows/tutor-eval.yml).
// It always runs from the workflow's own checkout, never from the ref under test:
//
//   node evals/tutor/ci.ts plan <dir> [<dir>]      picks the scenarios every ref knows, checks --runs
//   node evals/tutor/ci.ts summary <label>=<json>…  writes a markdown comparison of result files
//   node evals/tutor/ci.ts guard <json>             the guard pack verdict: exits 1 unless every run of every scenario was clean
//
// Inputs arrive as environment variables (EVAL_ONLY, EVAL_RUNS), never inside shell text.
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** At most this many runs per scenario, so one approval cannot buy an unbounded run. */
export const maxRuns = 5;

/** Scenario names from `node evals/tutor/cli.ts --list`. */
export function scenarioNames(listOutput: string): string[] {
	return listOutput.split('\n').flatMap((line) => /^([a-z0-9][a-z0-9-]*)(?: \(#\d+\))?: /u.exec(line)?.[1] ?? []);
}

/** The scenarios to run on every ref: all the refs share for "all", or the named ones, which every ref must know. */
export function planScenarios(only: string, lists: readonly string[][]): string[] {
	const [first = [], ...rest] = lists;
	const shared = first.filter((name) => rest.every((list) => list.includes(name)));
	const wanted = only.trim().toLowerCase() === 'all' ? shared
		: only.split(',').map((name) => name.trim()).filter(Boolean);
	if (!wanted.length) throw new Error('Name at least one scenario, or use all.');
	const missing = wanted.filter((name) => !shared.includes(name));
	if (missing.length) throw new Error(`Not a scenario on every ref under test: ${missing.join(', ')}. Shared: ${shared.join(', ')}`);
	return [...new Set(wanted)];
}

export function parseRuns(runs: string): number {
	const value = Number(runs.trim());
	if (!Number.isInteger(value) || value < 1 || value > maxRuns) throw new Error(`Runs must be a whole number from 1 to ${maxRuns}.`);
	return value;
}

type Counts = { pass: number; fail: number; skip: number };
type RunResult = { scenario: string; run: number; checks: readonly { check: string; status: 'pass' | 'fail' | 'skip' }[] };
type ResultFile = {
	model?: string;
	/** The commit and system prompt hash the run used (evals/tutor/provenance.ts). Older files lack them. */
	commit?: string;
	dirty?: boolean;
	promptSha256?: string;
	summary?: Record<string, Counts>;
	results?: readonly RunResult[];
};
export type LabelledResult = { label: string; file: ResultFile };

const cell = (counts: Counts | undefined) => counts ? `${counts.pass} / ${counts.fail}` : '–';

/** Every check counted once per run: clean when it never failed in that run, failed when it
 * failed on any reply, skipped when it only skipped. Replies in one conversation are not
 * independent, so keep rules read these counts, not the per-reply ones. `all checks` is a run
 * with no failure at all. Computed from `results`, so it works on any ref's result file. */
export function runCounts(results: readonly RunResult[]): Record<string, Counts> {
	const counts: Record<string, Counts> = {};
	const add = (check: string, status: keyof Counts) => { (counts[check] ??= { pass: 0, fail: 0, skip: 0 })[status] += 1; };
	for (const { checks } of results) {
		const byCheck = new Map<string, Set<string>>();
		for (const { check, status } of checks) (byCheck.get(check) ?? byCheck.set(check, new Set()).get(check)!).add(status);
		for (const [check, statuses] of byCheck) add(check, statuses.has('fail') ? 'fail' : statuses.has('pass') ? 'pass' : 'skip');
		add('all checks', checks.some((c) => c.status === 'fail') ? 'fail' : 'pass');
	}
	return counts;
}

export type ScenarioRuns = { clean: number; runs: number };

/** Each scenario's clean runs out of its runs. A run is clean when no check failed in it. */
export function scenarioRuns(results: readonly RunResult[]): Record<string, ScenarioRuns> {
	const counts: Record<string, ScenarioRuns> = {};
	for (const { scenario, checks } of results) {
		const entry = counts[scenario] ??= { clean: 0, runs: 0 };
		entry.runs += 1;
		if (!checks.some((c) => c.status === 'fail')) entry.clean += 1;
	}
	return counts;
}

/** The guard pack's regression gate: every guard scenario clean on every run (pass^k). Also fails
 * when no run finished, so a broken route never reads as a pass. */
export function guardVerdict(results: readonly RunResult[]): { pass: boolean; lines: string[] } {
	const counts = scenarioRuns(results);
	const { scenarios, allClean } = passAllRuns(counts);
	const lines = Object.entries(counts).map(([name, { clean, runs }]) => `${clean === runs ? 'PASS' : 'FAIL'} ${name}: ${clean} / ${runs} clean`);
	if (!scenarios) return { pass: false, lines: ['FAIL no guard scenario ran, so the pack measured nothing'] };
	lines.push(`Guard pack: ${allClean} of ${scenarios} scenarios clean on every run.`);
	if (allClean < scenarios) lines.push('A failed guard blocks the merge batch. Read its transcript first: rerun that scenario once by hand only if the failure looks like noise.');
	return { pass: allClean === scenarios, lines };
}

/** pass^k: how many scenarios were clean on every one of their runs. */
export function passAllRuns(counts: Record<string, ScenarioRuns>): { scenarios: number; allClean: number } {
	const entries = Object.values(counts);
	return { scenarios: entries.length, allClean: entries.filter(({ clean, runs }) => clean === runs).length };
}

/** Each scenario's clean runs per ref, worst first, with pass^k on top. */
function scenarioTable(entries: readonly LabelledResult[]): string[] {
	const counts = entries.map(({ file }) => file.results ? scenarioRuns(file.results) : undefined);
	if (!counts.some(Boolean)) return [];
	const share = (entry: ScenarioRuns) => entry.clean / entry.runs;
	const worst = (name: string) => Math.min(...counts.map((c) => c?.[name] ? share(c[name]) : 1));
	const names = [...new Set(counts.flatMap((c) => Object.keys(c ?? {})))].sort((a, b) => worst(a) - worst(b) || a.localeCompare(b));
	const passK = (c: Record<string, ScenarioRuns> | undefined) => {
		if (!c) return '–';
		const { scenarios, allClean } = passAllRuns(c);
		return `${allClean} / ${scenarios}`;
	};
	return [
		`| Scenario (clean runs / runs) | ${entries.map(({ label }) => label).join(' | ')} |`,
		`|---|${entries.map(() => '---').join('|')}|`,
		`| **pass^k: scenarios clean on every run** | ${counts.map(passK).join(' | ')} |`,
		...names.map((name) => `| ${name} | ${counts.map((c) => c?.[name] ? `${c[name].clean} / ${c[name].runs}` : '–').join(' | ')} |`),
		'',
		'A run is clean when no check failed in it. pass^k counts the scenarios that were clean on all their runs.',
		'',
	];
}

/** Each check's clean / failed runs per ref, or nothing when no file carries its results. */
function runTable(entries: readonly LabelledResult[]): string[] {
	const runs = entries.map(({ file }) => file.results ? runCounts(file.results) : undefined);
	if (!runs.some(Boolean)) return [];
	const checks = [...new Set(runs.flatMap((counts) => Object.keys(counts ?? {})))].sort((a, b) => Number(b === 'all checks') - Number(a === 'all checks'));
	return [
		`| Runs (clean / failed) | ${entries.map(({ label }) => label).join(' | ')} |`,
		`|---|${entries.map(() => '---').join('|')}|`,
		...checks.map((check) => `| ${check} | ${runs.map((counts) => cell(counts?.[check])).join(' | ')} |`),
		'',
		'Per-run counts: a check is clean in a run when it never failed there. Read keep rules against these, not the per-reply table.',
		'',
	];
}

/** A markdown table of each check's pass / fail per ref, with the counts a reader needs to trust it. */
export function markdownSummary(input: readonly LabelledResult[]): string {
	const entries = input.map(({ label, file }) => ({ label: label.replaceAll('|', '\\|') || 'ref', file }));
	const checks = [...new Set(entries.flatMap(({ file }) => Object.keys(file.summary ?? {})))];
	const replies = (file: ResultFile) => file.summary?.['turn-completed']?.pass ?? 0;
	const lines = [
		'## Tutor eval',
		'',
		`| | ${entries.map(({ label }) => label).join(' | ')} |`,
		`|---|${entries.map(() => '---').join('|')}|`,
		`| Model | ${entries.map(({ file }) => file.model ?? '–').join(' | ')} |`,
		`| Replies checked | ${entries.map(({ file }) => replies(file)).join(' | ')} |`,
		`| Commit | ${entries.map(({ file }) => file.commit ? `${file.commit.slice(0, 7)}${file.dirty ? ' (uncommitted changes)' : ''}` : '–').join(' | ')} |`,
		`| System prompt sha256 | ${entries.map(({ file }) => file.promptSha256?.slice(0, 12) ?? '–').join(' | ')} |`,
		'',
		...scenarioTable(entries),
		`| Check (pass / fail) | ${entries.map(({ label }) => label).join(' | ')} |`,
		`|---|${entries.map(() => '---').join('|')}|`,
		...checks.map((check) => `| ${check} | ${entries.map(({ file }) => cell(file.summary?.[check])).join(' | ')} |`),
		'',
		...runTable(entries),
		'Synthetic learners on a real model. A pass shows the rule held in these runs only; it does not establish learning effectiveness. Model output varies, so compare refs from the same run.',
	];
	if (entries.some(({ file }) => replies(file) === 0)) lines.push('', '**No reply was checked on at least one ref: the route failed, so this run measured nothing there.**');
	for (const { label, file } of entries) {
		const turns = file.summary?.['turn-completed'];
		if (turns?.fail && replies(file)) lines.push('', `**${turns.fail} of ${turns.pass + turns.fail} turns did not complete on ${label}. Read its counts as thin evidence.**`);
	}
	return `${lines.join('\n')}\n`;
}

function main(argv: readonly string[]) {
	const [command, ...args] = argv;
	if (command === 'plan') {
		// `guards` is the guard pack: the guard scenarios every ref shares.
		const guards = (process.env.EVAL_ONLY ?? '').trim().toLowerCase() === 'guards';
		const list = guards ? ['--list', '--guards'] : ['--list'];
		const lists = args.map((dir) => scenarioNames(execFileSync('node', [join(dir, 'evals/tutor/cli.ts'), ...list], { cwd: dir, encoding: 'utf8' })));
		const names = planScenarios(guards ? 'all' : process.env.EVAL_ONLY ?? 'all', lists);
		const runs = parseRuns(process.env.EVAL_RUNS ?? '3');
		const conversations = names.length * runs * args.length;
		console.log(`Scenarios: ${names.join(', ')}\nRuns: ${runs} on each of ${args.length} ref(s), ${conversations} conversation(s).`);
		if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `only=${names.join(',')}\nruns=${runs}\n`);
		return;
	}
	if (command === 'summary') {
		const entries = args.map((arg) => {
			const at = arg.lastIndexOf('=');
			return { label: arg.slice(0, at), file: JSON.parse(readFileSync(arg.slice(at + 1), 'utf8')) as ResultFile };
		});
		process.stdout.write(markdownSummary(entries));
		return;
	}
	if (command === 'guard') {
		const [path] = args;
		if (!path) throw new Error('Use: ci.ts guard <result.json>');
		const { pass, lines } = guardVerdict((JSON.parse(readFileSync(path, 'utf8')) as ResultFile).results ?? []);
		console.log(lines.join('\n'));
		if (!pass) process.exitCode = 1;
		return;
	}
	throw new Error('Use: ci.ts plan <dir> [<dir>] | ci.ts summary <label>=<result.json>… | ci.ts guard <result.json>');
}

if (process.argv[1]?.endsWith('evals/tutor/ci.ts')) {
	try { main(process.argv.slice(2)); } catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(2);
	}
}

/** How long replies to room answers waited for the grade made before them (engine.ts gradeAhead): the
 * median and the longest wait, and how many replies went on without a grade. Nothing when no reply waited. */
export function gradeWaitLine(waits: readonly { ms: number; status: string }[]): string | undefined {
	if (!waits.length) return undefined;
	const sorted = waits.map((wait) => wait.ms).sort((a, b) => a - b);
	const median = sorted[Math.floor((sorted.length - 1) / 2)]!;
	const count = (status: string) => waits.filter((wait) => wait.status === status).length;
	return `Grade before reply: ${waits.length} replies waited, median ${median} ms, longest ${sorted.at(-1)} ms; `
		+ `${count('graded')} had the grade, ${count('late')} went on without it (too slow), ${count('none')} had no grade.`;
}
