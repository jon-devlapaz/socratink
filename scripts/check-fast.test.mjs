import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import test from 'node:test';
import { spawn, spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { browserProblem, partOf, plan, runPlan, runStage, shard, stopStagesWithRun } from './check-fast.mjs';

test('plan keeps every stage of the real check script, with the build alone between its two groups', () => {
	const check = JSON.parse(readFileSync('package.json', 'utf8')).scripts.check;
	const groups = plan(check);
	assert.deepEqual(groups[1], ['build']);
	assert.deepEqual(groups.flat().map((stage) => `pnpm ${stage}`).join(' && '), check);
});

test('runPlan runs at most the given number at once and never starts a stage before the build ends', async () => {
	let running = 0;
	let most = 0;
	const order = [];
	const run = async (name) => {
		most = Math.max(most, ++running);
		await new Promise((done) => setTimeout(done, 5));
		running--;
		order.push(name);
		return { name, code: 0 };
	};
	assert.deepEqual(await runPlan(plan('pnpm a && pnpm b && pnpm c && pnpm build && pnpm d'), run, 2), []);
	assert.equal(most, 2);
	assert.deepEqual(order.slice(3), ['build', 'd']);
});

test('runPlan reports each failed stage and skips the groups after it', async () => {
	const ran = [];
	const run = async (name) => { ran.push(name); return { name, code: name === 'b' ? 1 : 0 }; };
	const failed = await runPlan(plan('pnpm a && pnpm b && pnpm build && pnpm d'), run, 2);
	assert.deepEqual(failed.map(({ name }) => name), ['b']);
	assert.deepEqual(ran.sort(), ['a', 'b']);
});

test('shard runs every stage and every unlisted file exactly once across the shards, with the static checks on shard 1 and the build on each', () => {
	const groups = plan('pnpm lint && pnpm types && pnpm build && pnpm test:unlisted && pnpm test:slow && pnpm test:quick');
	const files = ['scripts/heavy.test.mjs', 'scripts/new.test.mjs'];
	const shards = [1, 2, 3].map((index) => shard(groups, index, 3, files, { 'test:slow': 50, 'scripts/heavy.test.mjs': 70 }));
	assert.deepEqual(shards[0][0], ['lint', 'types']);
	assert.deepEqual(shards.slice(1).map((groups) => groups[0]), [[], []]);
	for (const groups of shards) assert.deepEqual(groups[1], ['build']);
	const ran = shards.flatMap((groups) => groups[2]).sort();
	assert.deepEqual(ran, ['test:quick', 'test:slow', 'test:unlisted scripts/heavy.test.mjs', 'test:unlisted scripts/new.test.mjs']);
	assert.notEqual(shards.findIndex((groups) => groups[2].includes('test:slow')), shards.findIndex((groups) => groups[2].includes('test:unlisted scripts/heavy.test.mjs')));
});

test('shard keeps the plain stage when nothing is unlisted, and refuses a shard outside the count', () => {
	const groups = plan('pnpm build && pnpm test:unlisted');
	assert.deepEqual(shard(groups, 1, 2, [], {})[2], ['test:unlisted']);
	assert.throws(() => shard(groups, 3, 2, [], {}), /shard/);
});

test('a run with no shard named still runs every unlisted file as its own stage', () => {
	const groups = plan('pnpm types && pnpm build && pnpm test:unlisted && pnpm test:quick');
	const [index, count] = partOf(['node', 'scripts/check-fast.mjs']).split('/').map(Number);
	assert.deepEqual(shard(groups, index, count, ['scripts/a.test.mjs', 'scripts/b.test.mjs'], {}), [['types'], ['build'],
		['test:quick', 'test:unlisted scripts/a.test.mjs', 'test:unlisted scripts/b.test.mjs']]);
	assert.equal(partOf(['node', 'scripts/check-fast.mjs', '--shard=2/3']), '2/3');
});

test('a stage past its limit is stopped with the processes it started, and reported as failed', async () => {
	// The stage starts a second process that holds the output pipe open and would run for a minute: the shape of a hung test under pnpm.
	const hung = () => [process.execPath, ['-e', `
		const { spawn } = require('node:child_process');
		const inner = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { stdio: 'inherit' });
		console.log('inner ' + inner.pid);
		setTimeout(() => {}, 60000);`]];
	const started = Date.now();
	const result = await runStage('hung', { limitMs: 3000, command: hung });
	assert.ok(Date.now() - started < 10_000, 'the run does not wait for the hung stage');
	assert.notEqual(result.code, 0);
	assert.equal(result.timedOut, true);
	assert.match(result.output, /Stopped: no exit after 3s/);
	const inner = Number(result.output.match(/inner (\d+)/)?.[1]);
	assert.ok(inner, 'the stage printed the id of the process it started before it was stopped');
	// A stopped process stays in the process table until its new parent collects it. In a container whose first process
	// never collects (the CI gate image), it stays for good as a zombie (state Z), which holds nothing and runs nothing.
	const zombie = () => { try { return readFileSync(`/proc/${inner}/stat`, 'utf8').split(') ').at(-1)[0] === 'Z'; } catch { return false; } };
	const gone = () => { try { process.kill(inner, 0); return zombie(); } catch (error) { return error.code === 'ESRCH'; } };
	for (let attempt = 0; attempt < 100 && !gone(); attempt++) await new Promise((resolve) => setTimeout(resolve, 50));
	assert.ok(gone(), 'the process the stage started is gone too');
});

test('a stage that ends in time keeps its exit code and output', async () => {
	const stage = (name) => [process.execPath, ['-e', `console.log('${name}'); process.exit(${name === 'bad' ? 3 : 0})`]];
	assert.deepEqual(await runStage('good', { command: stage }), { name: 'good', code: 0, output: 'good\n' });
	assert.deepEqual(await runStage('bad', { command: stage }), { name: 'bad', code: 3, output: 'bad\n' });
});

test('a stopped stage ends even when a helper outside its group still holds its output', async () => {
	// The helper starts its own group and inherits the pipe, so stopping the stage's group leaves it running with the pipe open.
	const escaped = () => [process.execPath, ['-e', `
		const { spawn } = require('node:child_process');
		const helper = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 20000)'], { detached: true, stdio: 'inherit' });
		console.log('helper ' + helper.pid);
		setTimeout(() => {}, 60000);`]];
	const started = Date.now();
	const result = await runStage('escaped', { limitMs: 2000, command: escaped });
	try {
		assert.ok(Date.now() - started < 8000, `the run waited ${Date.now() - started} ms for a pipe the helper holds`);
		assert.equal(result.timedOut, true);
	} finally { try { process.kill(Number(result.output.match(/helper (\d+)/)?.[1]), 'SIGKILL'); } catch { /* already gone */ } }
});

test('after a stage is stopped for time no new stage starts, so several hung stages cannot outlast the CI job', async () => {
	const ran = [];
	const run = async (name) => { ran.push(name); return name === 'a' ? { name, code: 1, output: '', timedOut: true } : { name, code: 0, output: '' }; };
	const failed = await runPlan([['a', 'b', 'c'], ['d']], run, 1);
	assert.deepEqual(ran, ['a']);
	assert.deepEqual(failed.map(({ name }) => name), ['a']);
});

test('a run told to stop asks its stages to stop, then stops them for certain when it exits', async () => {
	const runner = Object.assign(new EventEmitter(), { exit(code) { this.exited = code; this.emit('exit'); } });
	stopStagesWithRun(runner, 300);
	// The stage ignores the polite signal, like a test stuck in a wait.
	const stuck = () => [process.execPath, ['-e', "process.on('SIGINT', () => console.log('asked')); console.log('up'); setTimeout(() => {}, 60000);"]];
	const stage = runStage('stuck', { command: stuck });
	await new Promise((resolve) => setTimeout(resolve, 1500));
	runner.emit('SIGHUP');
	const result = await stage;
	assert.equal(runner.exited, 1);
	assert.match(result.output, /up\nasked/);
	assert.notEqual(result.code, 0);
});

test('no headless Chromium stops the run before it starts; no WebKit alone lets it go on and says why those stages will fail', () => {
	const webkit = '/browsers/webkit-2/pw_run.sh';
	assert.equal(browserProblem({ webkit }, () => true), undefined);
	const none = browserProblem({ chromiumError: "browserType.launch: Executable doesn't exist at /browsers/shell\nrun npx playwright install", webkit }, () => false, '/browsers');
	assert.equal(none.fatal, true);
	assert.match(none.message, /did not start.*Executable doesn't exist at \/browsers\/shell\)\. WebKit is not at \/browsers\/webkit-2\/pw_run\.sh either\. PLAYWRIGHT_BROWSERS_PATH is \/browsers\./);
	assert.doesNotMatch(none.message, /npx playwright install/, 'only the first line of the launch error is kept');
	assert.equal(browserProblem({ chromiumError: 'no launch', webkit }, () => true).fatal, true);
	const noWebkit = browserProblem({ webkit }, () => false);
	assert.equal(noWebkit.fatal, false);
	assert.match(noWebkit.message, /goes on without WebKit.*\/browsers\/webkit-2\/pw_run\.sh.*CI gate has WebKit/);
});

test('on a machine with no browser the fast check says so and starts no stage', () => {
	const empty = mkdtempSync(join(tmpdir(), 'no-browser-'));
	// A pnpm that does nothing stands first on the path, so a run that wrongly goes on ends at once.
	writeFileSync(join(empty, 'pnpm'), '#!/bin/sh\nexit 1\n');
	chmodSync(join(empty, 'pnpm'), 0o755);
	const { NODE_TEST_CONTEXT, ...env } = process.env;
	const run = spawnSync(process.execPath, ['scripts/check-fast.mjs'], { encoding: 'utf8', timeout: 60_000,
		env: { ...env, PATH: `${empty}${delimiter}${env.PATH}`, PLAYWRIGHT_BROWSERS_PATH: empty } });
	assert.equal(run.status, 1);
	assert.match(run.stderr, /did not start: headless Chromium does not launch here/);
	assert.doesNotMatch(run.stdout, /Shard|FAIL/);
});
