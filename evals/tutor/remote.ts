// `pnpm eval:tutor:ci [--suite tutor|skill-map-gold|skill-map-early|gauntlet-questions|open-set-grader|role-sweep] [--ref <ref>] [--compare <ref>] [--only a,b|all|guards] [--runs 3] [--tutor sol|gateway|claude|claude-5-6] [--compare-tutor sol|gateway|claude|claude-5-6] [--learner tutor|haiku] [--grader gateway|sol|claude|claude-5-6] [--roles grader,help,drafter,tutor] [--setups all|model@effort,jev-1.16.0@new:50,…] [--max-dollars 25] [--set gold|unseen] [--no-wait]`
//
// Starts the `Tutor eval` GitHub workflow, which runs the paid eval on the production
// model route with a budgeted key that never leaves GitHub. The run waits for approval
// in the `tutor-eval` environment; this prints the link. It then waits, downloads the
// transcripts, and prints the comparison table. --ref defaults to the current branch.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { parseRuns } from './ci.ts';
import { matchJobs, matchPlan, mostDollars, parseRoles, parseScenarios, parseSetups } from './role-sweep.ts';

export const workflowFile = 'tutor-eval.yml';
/** The workflow's `suite` choices: the tutor behaviour eval, the skill map gold set, or the early map test
 * (the last two ignore --only and --runs). */
export const suites = ['tutor', 'skill-map-gold', 'skill-map-early', 'gauntlet-questions', 'open-set-grader', 'role-sweep'];
export const tutors = ['sol', 'gateway', 'claude', 'claude-5-6'];
export const graders = ['gateway', 'sol', 'claude', 'claude-5-6'];

export type RemoteOptions = { suite: string; ref: string; compare: string; only: string; runs: string; tutor?: string; compareTutor?: string; learner?: string; grader?: string;
	/** For role-sweep: which jobs, which model@effort setups, and the spending limit in dollars. */
	roles?: string; setups?: string; maxDollars?: string; set?: string };

/** The `gh workflow run` arguments. Every input is passed as its own argument, never as shell text. */
export function dispatchArgs(options: RemoteOptions): string[] {
	const runs = parseRuns(options.runs);
	const only = options.only.trim() || 'all';
	if (!options.ref.trim()) throw new Error('Name the ref to evaluate with --ref.');
	if (options.compare.trim() === options.ref.trim()) throw new Error('--compare must differ from --ref.');
	if (!suites.includes(options.suite)) throw new Error(`--suite must be one of: ${suites.join(', ')}.`);
	const tutor = options.tutor?.trim() || 'sol';
	if (!tutors.includes(tutor)) throw new Error(`--tutor must be ${tutors.join(', ')}.`);
	const compareTutor = options.compareTutor?.trim() || 'none';
	if (compareTutor !== 'none' && !tutors.includes(compareTutor)) throw new Error(`--compare-tutor must be ${tutors.join(', ')}.`);
	if (compareTutor === tutor && !options.compare.trim()) throw new Error('--compare-tutor must differ from --tutor.');
	const learner = options.learner?.trim() || 'tutor';
	if (!['tutor', 'haiku'].includes(learner)) throw new Error('--learner must be tutor or haiku.');
	const grader = options.grader?.trim() || 'gateway';
	if (!graders.includes(grader)) throw new Error('--grader must be gateway, sol, claude or claude-5-6.');
	if (grader !== 'gateway' && options.suite !== 'skill-map-gold') throw new Error('--grader is only for --suite skill-map-gold.');
	const sweep = options.suite === 'role-sweep' ? sweepArgs(options) : [];
	return ['workflow', 'run', workflowFile, '--ref', 'main', '-f', `suite=${options.suite}`,
		'-f', `ref=${options.ref.trim()}`, '-f', `compare=${options.compare.trim()}`, '-f', `only=${only}`, '-f', `runs=${runs}`, '-f', `tutor=${tutor}`,
		...(compareTutor === 'none' ? [] : ['-f', `compare_tutor=${compareTutor}`]), ...(learner === 'tutor' ? [] : ['-f', `learner=${learner}`]), ...(grader === 'gateway' ? [] : ['-f', `grader=${grader}`]), ...sweep];
}

/** Checked here as the sweep checks them, so a wrong name fails before Jon is asked to approve. */
function sweepArgs({ roles = 'grader,drafter', setups = 'all', maxDollars = '25', set = 'gold', only, compare, runs }: RemoteOptions): string[] {
	const wanted = parseRoles(roles);
	if (wanted.includes('tutor')) parseScenarios(only);
	if (compare.trim()) throw new Error('role-sweep compares setups, not refs: leave --compare out.');
	matchJobs(wanted, parseSetups(setups));
	matchPlan(only, Number(runs), Number(maxDollars));
	if (!(Number(maxDollars) > 0 && Number(maxDollars) <= mostDollars)) throw new Error(`--max-dollars must be above 0 and at most ${mostDollars}.`);
	if (set !== 'gold' && set !== 'unseen') throw new Error('--set must be gold or unseen.');
	return ['-f', `conversations=${set}`, '-f', `roles=${roles}`, '-f', `setups=${setups.replaceAll(' ', '')}`, '-f', `max_dollars=${maxDollars}`];
}

/** Why a ref cannot be evaluated in GitHub as it is here, or undefined. */
export function refProblem(ref: string, git: Git): string | undefined {
	if (/^[0-9a-f]{7,40}$/iu.test(ref)) {
		return git(['branch', '-r', '--contains', ref])?.trim() ? undefined : `Commit ${ref} is not on GitHub yet. Push it first.`;
	}
	const listed = git(['ls-remote', 'origin', `refs/heads/${ref}`, `refs/tags/${ref}`]);
	if (listed === undefined) return `Could not reach GitHub to check ${ref}. Check your connection and that git fetch origin works, then try again.`;
	const remote = listed.split(/\s+/u)[0];
	if (!remote) return `${ref} is not on GitHub yet. Push it first: git push -u origin ${ref}`;
	const local = git(['rev-parse', '--verify', '--quiet', `refs/heads/${ref}`])?.trim();
	if (!local || local === remote) return undefined;
	// GitHub's commit may be newer than anything fetched here; get it before comparing.
	const known = () => git(['cat-file', '-e', `${remote}^{commit}`]) !== undefined;
	if (!known() && (git(['fetch', '--quiet', '--no-tags', 'origin', remote]) === undefined || !known())) {
		return `Could not get GitHub's copy of ${ref} to compare with yours. Run git fetch origin, then try again.`;
	}
	// A local copy that is only behind GitHub's is fine: GitHub's is what runs.
	if (git(['merge-base', '--is-ancestor', local, remote]) !== undefined) return undefined;
	return `Your local ${ref} has commits GitHub does not have. Push it first, so the eval tests what you have: git push origin ${ref}`;
}

type Git = (args: string[]) => string | undefined;

/** Runs git in `cwd`; undefined when git fails. */
export function gitIn(cwd?: string): Git {
	return (args) => {
		try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return undefined; }
	};
}

const git = gitIn();

function gh(args: string[]): string {
	return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
}

async function main() {
	const { values } = parseArgs({ options: {
		suite: { type: 'string', default: 'tutor' }, ref: { type: 'string' }, compare: { type: 'string', default: '' }, only: { type: 'string', default: 'all' },
		runs: { type: 'string', default: '3' }, tutor: { type: 'string', default: 'sol' }, 'compare-tutor': { type: 'string', default: 'none' }, learner: { type: 'string', default: 'tutor' }, grader: { type: 'string', default: 'gateway' },
		roles: { type: 'string' }, setups: { type: 'string' }, 'max-dollars': { type: 'string' }, set: { type: 'string' }, 'no-wait': { type: 'boolean', default: false },
	} });
	const ref = values.ref ?? git(['rev-parse', '--abbrev-ref', 'HEAD'])?.trim() ?? '';
	const options = { suite: values.suite ?? 'tutor', ref, compare: values.compare ?? '', only: values.only ?? 'all', runs: values.runs ?? '3', tutor: values.tutor ?? 'sol',
		compareTutor: values['compare-tutor'] ?? 'none', learner: values.learner ?? 'tutor', grader: values.grader ?? 'gateway',
		roles: values.roles, setups: values.setups, maxDollars: values['max-dollars'], set: values.set };
	const args = dispatchArgs(options);
	for (const name of [options.ref, options.compare].filter(Boolean)) {
		const problem = refProblem(name, git);
		if (problem) throw new Error(problem);
	}
	try { gh(['workflow', 'view', workflowFile, '--ref', 'main', '--yaml']); } catch {
		throw new Error('The Tutor eval workflow is not on main yet. Merge .github/workflows/tutor-eval.yml first.');
	}
	const started = Date.now();
	gh(args);
	let run: { databaseId: number; url: string } | undefined;
	for (let attempt = 0; attempt < 20 && !run; attempt += 1) {
		await delay(3_000);
		const runs = JSON.parse(gh(['run', 'list', '--workflow', workflowFile, '--event', 'workflow_dispatch', '--limit', '10',
			'--json', 'databaseId,url,createdAt'])) as { databaseId: number; url: string; createdAt: string }[];
		run = runs.find((candidate) => Date.parse(candidate.createdAt) >= started - 10_000);
	}
	if (!run) throw new Error('The run did not appear. Open the Actions tab and look for "Tutor eval".');
	console.log(`Started: ${run.url}`);
	console.log(`Evaluating ${options.ref}${options.compare ? ` against ${options.compare}` : ''}, `
		+ ({ tutor: `scenarios: ${options.only}, runs: ${options.runs}.`, 'skill-map-gold': `the skill map gold set, 3 repeats, graded on ${options.grader}.`,
			'gauntlet-questions': 'the gauntlet question test, about 350 calls.',
			'open-set-grader': 'the open-set grader test, at most 240 calls.',
			'role-sweep': `the model sweep: ${options.roles ?? 'grader,drafter'} on ${options.setups ?? 'all'}, at most $${options.maxDollars ?? '25'}.` }[options.suite]
			?? 'the early map test, about 64 calls.'));
	console.log('It waits for approval in the tutor-eval environment: open the link and choose "Review deployments", then "Approve and deploy".');
	if (values['no-wait']) return;
	const watched = spawnSync('gh', ['run', 'watch', String(run.databaseId), '--interval', '30', '--exit-status'], { stdio: 'inherit' });
	const directory = join('.cache', 'tutor-eval', `ci-${run.databaseId}`);
	spawnSync('gh', ['run', 'download', String(run.databaseId), '--name', 'tutor-eval-results', '--dir', directory], { stdio: 'inherit' });
	const summary = join(directory, 'summary.md');
	if (existsSync(summary)) console.log(`\n${readFileSync(summary, 'utf8')}\nTranscripts: ${directory}`);
	else if (existsSync(join(directory, 'skill-map-early.json'))) console.log(`\nResults: ${join(directory, 'skill-map-early.json')}`);
	else console.log(`\nNo summary was produced. See ${run.url}`);
	process.exit(watched.status ?? 1);
}

if (process.argv[1]?.endsWith('evals/tutor/remote.ts')) {
	try { await main(); } catch (error) {
		console.error(error instanceof Error ? error.message : String(error));
		process.exit(2);
	}
}
