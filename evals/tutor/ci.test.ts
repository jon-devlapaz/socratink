import assert from 'node:assert/strict';
import test from 'node:test';
import { guardVerdict, markdownSummary, passAllRuns, runCounts, maxRuns, parseRuns, planScenarios, scenarioNames, scenarioRuns } from './ci.ts';

// Failure cases: a ref under test lacks a named scenario and the run fails late,
// "all" runs scenarios one ref cannot run, an unbounded --runs, and a summary
// that hides that a route measured nothing.
const list = [
	'no-choice-position: After a card answer, match choice letters.',
	'first-turn-diagnostic (#163): A first message starts with one question.',
	'',
	'This eval calls the real tutor model. Add --live to run it.',
].join('\n');

test('scenario names are read from the eval list output', () => {
	assert.deepEqual(scenarioNames(list), ['no-choice-position', 'first-turn-diagnostic']);
});

test('"all" runs the scenarios every ref shares; named ones must exist on every ref', () => {
	const candidate = ['a', 'b', 'new-one'];
	const base = ['a', 'b'];
	assert.deepEqual(planScenarios('all', [candidate, base]), ['a', 'b']);
	assert.deepEqual(planScenarios(' ALL ', [candidate]), ['a', 'b', 'new-one']);
	assert.deepEqual(planScenarios('b, a, b', [candidate, base]), ['b', 'a']);
	assert.throws(() => planScenarios('new-one', [candidate, base]), /Not a scenario on every ref under test: new-one/);
	assert.throws(() => planScenarios(' , ', [candidate]), /at least one scenario/);
});

test('runs are bounded so one approval cannot buy an unbounded paid run', () => {
	assert.equal(parseRuns('3'), 3);
	for (const bad of ['0', String(maxRuns + 1), '1.5', 'three', '']) assert.throws(() => parseRuns(bad), /whole number/);
});

test('the summary compares refs check by check and says when a route measured nothing', () => {
	const candidate = { model: 'm', summary: { 'turn-completed': { pass: 9, fail: 0, skip: 0 }, 'one-question': { pass: 9, fail: 0, skip: 0 } } };
	const base = { model: 'm', summary: { 'turn-completed': { pass: 9, fail: 0, skip: 0 }, 'one-question': { pass: 7, fail: 2, skip: 0 } } };
	const text = markdownSummary([{ label: 'candidate', file: candidate }, { label: 'base', file: base }]);
	assert.match(text, /\| one-question \| 9 \/ 0 \| 7 \/ 2 \|/);
	assert.doesNotMatch(text, /measured nothing|did not complete/);
	const thin = markdownSummary([{ label: 'fix', file: { summary: { 'turn-completed': { pass: 7, fail: 21, skip: 0 } } } }]);
	assert.match(thin, /21 of 28 turns did not complete on fix/);
	const empty = markdownSummary([{ label: 'candidate', file: { summary: { 'turn-completed': { pass: 0, fail: 24, skip: 0 } } } }]);
	assert.match(empty, /measured nothing/);
});

test('runs count each check once per run, so many replies in one conversation are one result', () => {
	const results = [
		{ scenario: 'a', run: 1, checks: [{ check: 'one-question', status: 'pass' as const }, { check: 'one-question', status: 'fail' as const }, { check: 'one-question', status: 'pass' as const }] },
		{ scenario: 'a', run: 2, checks: [{ check: 'one-question', status: 'pass' as const }, { check: 'one-question', status: 'pass' as const }, { check: 'hint-marked', status: 'skip' as const }] },
	];
	assert.deepEqual(runCounts(results), {
		'one-question': { pass: 1, fail: 1, skip: 0 },
		'hint-marked': { pass: 0, fail: 0, skip: 1 },
		'all checks': { pass: 1, fail: 1, skip: 0 },
	});
	const text = markdownSummary([{ label: 'candidate', file: { summary: { 'turn-completed': { pass: 6, fail: 0, skip: 0 } }, results } }, { label: 'old', file: { summary: { 'turn-completed': { pass: 6, fail: 0, skip: 0 } } } }]);
	assert.match(text, /\| Runs \(clean \/ failed\) \| candidate \| old \|\n\|---\|---\|---\|\n\| all checks \| 1 \/ 1 \| – \|/);
	assert.match(text, /\| one-question \| 1 \/ 1 \| – \|/);
	assert.doesNotMatch(markdownSummary([{ label: 'x', file: { summary: { 'turn-completed': { pass: 1, fail: 0, skip: 0 } } } }]), /Runs \(clean/);
});

// Failure case: pooled per-check counts hide that one scenario failed every run while the
// others were clean, and a reader cannot tell which commit or prompt a column measured.
test('each scenario reports clean runs out of runs, worst first, under a pass^k line', () => {
	const run = (scenario: string, n: number, failed: boolean) => ({ scenario, run: n,
		checks: [{ check: 'one-question', status: failed ? 'fail' as const : 'pass' as const }, { check: 'hint-marked', status: 'skip' as const }] });
	const results = [run('steady', 1, false), run('steady', 2, false), run('steady', 3, false),
		run('flaky', 1, false), run('flaky', 2, true), run('flaky', 3, false),
		run('broken', 1, true), run('broken', 2, true), run('broken', 3, true)];
	const counts = scenarioRuns(results);
	assert.deepEqual(counts, { steady: { clean: 3, runs: 3, skipped: 3 }, flaky: { clean: 2, runs: 3, skipped: 3 }, broken: { clean: 0, runs: 3, skipped: 3 } });
	assert.deepEqual(passAllRuns(counts), { scenarios: 3, allClean: 1 });
	const base = [run('steady', 1, false), run('flaky', 1, false), run('broken', 1, false)];
	const text = markdownSummary([
		{ label: 'fix', file: { summary: { 'turn-completed': { pass: 9, fail: 0, skip: 0 } }, results, commit: 'abcdef1234567890', dirty: false, promptSha256: '0123456789abcdef0123' } },
		{ label: 'main', file: { summary: { 'turn-completed': { pass: 3, fail: 0, skip: 0 } }, results: base, commit: '1111111222222', dirty: true } },
	]);
	assert.match(text, /\| \*\*pass\^k: scenarios clean on every run\*\* \| 1 \/ 3 \| 3 \/ 3 \|\n\| broken \| 0 \/ 3, 3 with a skipped check \| 1 \/ 1, 1 with a skipped check \|\n\| flaky \| 2 \/ 3, 3 with a skipped check \| 1 \/ 1, 1 with a skipped check \|\n\| steady \| 3 \/ 3, 3 with a skipped check \| 1 \/ 1, 1 with a skipped check \|/);
	assert.match(text, /\| Commit \| abcdef1 \| 1111111 \(uncommitted changes\) \|/);
	assert.match(text, /\| System prompt sha256 \| 0123456789ab \| – \|/);
	assert.doesNotMatch(markdownSummary([{ label: 'old', file: { summary: { 'turn-completed': { pass: 1, fail: 0, skip: 0 } } } }]), /Scenario \(clean runs/);
});

test('the guard pack passes only when every guard scenario is clean on every run', () => {
	const run = (scenario: string, n: number, status: 'pass' | 'fail' | 'skip') => ({ scenario, run: n, checks: [{ check: 'c', status }] });
	const clean = [run('a', 1, 'pass'), run('a', 2, 'pass'), run('b', 1, 'pass'), run('b', 2, 'skip')];
	assert.equal(guardVerdict(clean).pass, true);
	const broken = guardVerdict([...clean, run('b', 3, 'fail')]);
	assert.equal(broken.pass, false);
	assert.ok(broken.lines.includes('FAIL b: 2 / 3 clean'));
	assert.ok(broken.lines.includes('Guard pack: 1 of 2 scenarios clean on every run.'));
	assert.equal(guardVerdict([]).pass, false, 'a run that measured nothing is not a pass');
});

// Failure case: a check that only skipped printed "0 / 0", and a run whose check skipped counted as clean with nothing to show it.
test('the summary shows skipped checks, and the runs of a scenario that had one', () => {
	const run = (n: number, status: 'pass' | 'skip') => ({ scenario: 'a', run: n, checks: [{ check: 'one-question', status: 'pass' as const }, { check: 'guess-asked', status }] });
	const results = [run(1, 'pass'), run(2, 'skip'), run(3, 'skip')];
	assert.deepEqual(scenarioRuns(results), { a: { clean: 3, runs: 3, skipped: 2 } });
	const text = markdownSummary([{ label: 'main', file: { summary: { 'turn-completed': { pass: 3, fail: 0, skip: 0 }, 'guess-asked': { pass: 1, fail: 0, skip: 2 } }, results } }]);
	assert.match(text, /\| guess-asked \| 1 \/ 0, 2 skipped \|/);
	assert.match(text, /\| a \| 3 \/ 3, 2 with a skipped check \|/);
	assert.match(text, /\| turn-completed \| 3 \/ 0 \|/);
	assert.match(text, /A skipped check measured nothing/);
});
