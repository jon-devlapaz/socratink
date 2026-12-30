import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { dispatchArgs, gitIn, refProblem } from './remote.ts';

// Failure cases: an unpushed branch is evaluated as its older GitHub copy, a
// typo'd ref runs nothing after approval, an input becomes shell text, and a
// run compares a ref with itself.
test('the workflow inputs are separate arguments, bounded and checked before anything starts', () => {
	assert.deepEqual(dispatchArgs({ suite: 'tutor', ref: 'fix', compare: 'main', only: 'a,b', runs: '3' }),
		['workflow', 'run', 'tutor-eval.yml', '--ref', 'main', '-f', 'suite=tutor', '-f', 'ref=fix', '-f', 'compare=main', '-f', 'only=a,b', '-f', 'runs=3', '-f', 'tutor=sol']);
	assert.equal(dispatchArgs({ suite: 'skill-map-gold', ref: 'fix', compare: '', only: 'all', runs: '3' })[6], 'suite=skill-map-gold');
	assert.equal(dispatchArgs({ suite: 'skill-map-early', ref: 'fix', compare: '', only: 'all', runs: '3' })[6], 'suite=skill-map-early');
	assert.equal(dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: ' ', runs: '1' }).at(-5), 'only=all');
	assert.equal(dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', tutor: 'gateway' }).at(-1), 'tutor=gateway');
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', tutor: 'astra' }), /sol, gateway, claude/);
	assert.deepEqual(dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '5', tutor: 'claude', compareTutor: 'sol' }).slice(-4),
		['-f', 'tutor=claude', '-f', 'compare_tutor=sol']);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', tutor: 'sol', compareTutor: 'sol' }), /must differ from --tutor/);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', compareTutor: 'astra' }), /--compare-tutor must be/);
	assert.deepEqual(dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', learner: 'haiku' }).slice(-2), ['-f', 'learner=haiku']);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', learner: 'gpt' }), /--learner must be tutor or haiku/);
	assert.deepEqual(dispatchArgs({ suite: 'skill-map-gold', ref: 'fix', compare: '', only: 'all', runs: '3', grader: 'sol' }).slice(-2), ['-f', 'grader=sol']);
	assert.ok(!dispatchArgs({ suite: 'skill-map-gold', ref: 'fix', compare: '', only: 'all', runs: '3' }).includes('grader=sol'), 'gold grades on the gateway unless asked');
	assert.deepEqual(dispatchArgs({ suite: 'skill-map-gold', ref: 'fix', compare: '', only: 'all', runs: '3', grader: 'claude' }).slice(-2), ['-f', 'grader=claude'],
		'production grades room answers on Claude since 2026-12-15, so the gold set can too');
	assert.throws(() => dispatchArgs({ suite: 'skill-map-gold', ref: 'fix', compare: '', only: 'all', runs: '3', grader: 'mimo' }), /--grader must be gateway, sol, claude or claude-5-6/);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '3', grader: 'sol' }), /only for --suite skill-map-gold/);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'fix', compare: '', only: 'all', runs: '9' }), /1 to 5/);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: 'main', compare: 'main', only: 'all', runs: '3' }), /must differ/);
	assert.throws(() => dispatchArgs({ suite: 'tutor', ref: ' ', compare: '', only: 'all', runs: '3' }), /--ref/);
	assert.throws(() => dispatchArgs({ suite: 'gold', ref: 'fix', compare: '', only: 'all', runs: '3' }), /--suite must be one of: tutor, skill-map-gold, skill-map-early, gauntlet-questions, open-set-grader/);
});

test('a ref must be on GitHub, and the check says what to do when it cannot tell', () => {
	const repo = (answers: Record<string, string | undefined>) => (args: string[]) => answers[args.join(' ')];
	const listed = { 'ls-remote origin refs/heads/fix refs/tags/fix': 'aaa\trefs/heads/fix\n' };
	assert.match(refProblem('fix', repo({ 'ls-remote origin refs/heads/fix refs/tags/fix': '' })) ?? '',
		/not on GitHub yet\. Push it first: git push -u origin fix/);
	assert.match(refProblem('fix', repo({})) ?? '', /Could not reach GitHub to check fix/, 'an unreachable GitHub is not "push it"');
	assert.equal(refProblem('fix', repo({ ...listed, 'rev-parse --verify --quiet refs/heads/fix': 'aaa\n' })), undefined);
	assert.equal(refProblem('fix', repo(listed)), undefined, 'no local branch: GitHub\'s copy runs');
	assert.match(refProblem('fix', repo({ ...listed, 'rev-parse --verify --quiet refs/heads/fix': 'bbb\n' })) ?? '',
		/Could not get GitHub's copy of fix to compare with yours\. Run git fetch origin/, 'a failed fetch is not "push it"');
	assert.match(refProblem('abc1234', repo({ 'branch -r --contains abc1234': '' })) ?? '', /Commit abc1234 is not on GitHub/);
	assert.equal(refProblem('abc1234', repo({ 'branch -r --contains abc1234': '  origin/main\n' })), undefined);
});

test('a branch only behind a GitHub commit it never fetched runs; unpublished local commits are refused', () => {
	const root = mkdtempSync(join(tmpdir(), 'tutor-eval-ref-'));
	try {
		const run = (cwd: string, ...args: string[]) => execFileSync('git',
			['-c', 'user.name=Eval Test', '-c', 'user.email=eval@example.invalid', '-c', 'commit.gpgsign=false', ...args],
			{ cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
		const commit = (cwd: string, text: string) => {
			writeFileSync(join(cwd, 'file.txt'), text);
			run(cwd, 'add', 'file.txt');
			run(cwd, 'commit', '-q', '-m', text);
		};
		const remote = join(root, 'remote.git');
		const ahead = join(root, 'ahead');
		const behind = join(root, 'behind');
		run(root, 'init', '-q', '--bare', '--initial-branch=main', remote);
		run(root, 'clone', '-q', remote, ahead);
		commit(ahead, 'one');
		run(ahead, 'push', '-q', 'origin', 'HEAD:main');
		run(root, 'clone', '-q', remote, behind);
		commit(ahead, 'two');
		run(ahead, 'push', '-q', 'origin', 'HEAD:main');
		const newest = run(ahead, 'rev-parse', 'HEAD').trim();

		const git = gitIn(behind);
		assert.equal(git(['cat-file', '-e', `${newest}^{commit}`]), undefined, 'the second clone has never fetched the new commit');
		assert.equal(refProblem('main', git), undefined);

		commit(behind, 'local only');
		assert.match(refProblem('main', git) ?? '', /local main has commits GitHub does not have\. Push it first/);
	} finally {
		rmSync(root, { recursive: true, force: true });
	}
});

test('a workflow that is on main is started, not called missing', () => {
	const bin = mkdtempSync(join(tmpdir(), 'tutor-eval-gh-'));
	try {
		// Stand-ins for git and gh. As the real gh does, this one refuses `workflow view --ref` without --yaml. It ends at the start, so nothing waits.
		writeFileSync(join(bin, 'git'), '#!/bin/sh\n[ "$1" = ls-remote ] && echo "aaa refs/heads/fix"\n', { mode: 0o755 });
		writeFileSync(join(bin, 'gh'), '#!/bin/sh\ncase "$*" in "workflow view"*--yaml*) exit 0;; "workflow view"*--ref*) exit 1;; "workflow run"*) echo STARTED >&2; exit 1;; esac\n', { mode: 0o755 });
		const { stderr } = spawnSync(process.execPath, [fileURLToPath(new URL('./remote.ts', import.meta.url)), '--ref', 'fix', '--no-wait'],
			{ encoding: 'utf8', env: { PATH: `${bin}:${process.env.PATH}` } });
		assert.match(stderr, /STARTED/);
	} finally { rmSync(bin, { recursive: true, force: true }); }
});

test('a model sweep passes its jobs, setups and limit, and a wrong one is refused before anyone approves it', () => {
	const options = { suite: 'role-sweep', ref: 'main', compare: '', only: 'all', runs: '1' };
	assert.deepEqual(dispatchArgs({ ...options, roles: 'grader', setups: 'claude-opus-5-6@low', maxDollars: '40' }).slice(-6),
		['-f', 'roles=grader', '-f', 'setups=claude-opus-5-6@low', '-f', 'max_dollars=40']);
	assert.ok(dispatchArgs({ ...options, roles: 'help', setups: 'claude-opus-5-6@low, jev-1.16.0@new:50' }).includes('setups=claude-opus-5-6@low,jev-1.16.0@new:50'), 'the workflow looks for ,jev- before it gives the key');
	assert.ok(!dispatchArgs({ ...options, suite: 'tutor' }).some((arg) => arg.startsWith('roles=')));
	assert.throws(() => dispatchArgs({ ...options, setups: 'claude-opus-5-6' }), /Unknown setup/u);
	assert.ok(dispatchArgs({ ...options, set: 'unseen' }).includes('conversations=unseen'));
	assert.throws(() => dispatchArgs({ ...options, roles: 'tutor' }), /Unknown: all/u);
	assert.ok(dispatchArgs({ ...options, roles: 'tutor', only: 'pack' }).includes('only=pack'));
	assert.throws(() => dispatchArgs({ ...options, compare: 'other' }), /leave --compare out/u);
	assert.throws(() => dispatchArgs({ ...options, set: 'all' }), /gold or unseen/u);
	assert.throws(() => dispatchArgs({ ...options, roles: 'judge' }), /Name the roles/u);
	assert.throws(() => dispatchArgs({ ...options, maxDollars: '121' }), /at most 120/u);
	const three = { ...options, only: 'three-markers', roles: 'help', setups: 'claude-sonnet-5-5@low,claude-opus-5-6@low,jev-1.16.0@plain:50', runs: '3', maxDollars: '15' };
	assert.ok(dispatchArgs(three).includes('only=three-markers'));
	assert.throws(() => dispatchArgs({ ...three, runs: '1' }), /--runs 3/u);
	assert.throws(() => dispatchArgs({ ...three, maxDollars: undefined }), /at most 15/u);
});
