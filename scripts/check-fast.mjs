// Runs the stages of `pnpm check` several at a time. The stage list is read from the `check` script, so
// the two cannot drift. Stages before `pnpm build` do not need dist/; stages after it do, so the build is a barrier.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Three at a time passed 3 of 3 full runs on a 4-core machine. Browser tests wait up to 15 seconds for an element: at 5
 * seconds a WebKit tap in test:composer timed out once on a CI gate runner with two other browser stages beside it
 * (PR 583, 2026-12-18). Do not raise this without the same proof. */
export const WIDTH = 3;

export function plan(checkScript) {
	const stages = checkScript.split('&&').map((stage) => stage.trim().replace(/^pnpm (?:run )?/, ''));
	const build = stages.indexOf('build');
	return build === -1 ? [stages] : [stages.slice(0, build), ['build'], stages.slice(build + 1)];
}

/** Seconds each slow stage or unlisted file took alone, measured 2026-12-18. They only balance the CI shards; anything not
 * listed counts as 1 second and still runs. Update a number when a shard runs much longer than the others. */
export const WEIGHTS = {
	'scripts/discovery.test.mjs': 74, 'test:sign-in': 49, 'test:cross-tab': 34, 'test:durable': 25, 'scripts/room-lab-page.test.mjs': 25,
	'scripts/map-page.test.mjs': 23, 'test:ask-before-reveal': 22, 'test:sound-cues': 16, 'test:menu': 15, 'test:conversation': 14,
	'test:composer': 13, 'test:tutor-probe': 11, 'test:skill-map': 8, 'scripts/menu-orbs.test.mjs': 7,
	'scripts/questionnaire-edge.test.mjs': 7, 'scripts/landing-match.test.mjs': 7,
};

/**
 * One CI runner's part of the plan (index counts from 1). The static checks run on shard 1, every shard builds, and the
 * stages after the build are dealt out heaviest first to the lightest shard. test:unlisted is split into one stage per file.
 */
export function shard(groups, index, count, unlistedFiles, weights = WEIGHTS) {
	if (!(Number.isInteger(index) && Number.isInteger(count) && index >= 1 && index <= count)) {
		throw new Error(`There is no shard ${index} of ${count}.`);
	}
	const [before, build, after] = groups.length === 3 ? groups : [[], [], groups[0]];
	const stages = after.flatMap((stage) => (stage === 'test:unlisted' && unlistedFiles.length
		? unlistedFiles.map((file) => `test:unlisted ${file}`) : [stage]));
	const weight = (stage) => weights[stage.replace(/^test:unlisted /, '')] ?? 1;
	const loads = Array.from({ length: count }, () => ({ total: 0, stages: [] }));
	for (const stage of [...stages].sort((a, b) => weight(b) - weight(a) || a.localeCompare(b))) {
		const lightest = loads.reduce((least, load) => (load.total < least.total ? load : least));
		lightest.total += weight(stage);
		lightest.stages.push(stage);
	}
	return [index === 1 ? before : [], build, loads[index - 1].stages];
}

/** The shard to run. A plain local run is the only shard, so its unlisted files also run several at a time, not in a row. */
export const partOf = (args) => args.find((arg) => arg.startsWith('--shard='))?.slice('--shard='.length) ?? '1/1';

export async function runPlan(groups, run, width = WIDTH) {
	const failed = [];
	for (const group of groups) {
		const queue = [...group];
		await Promise.all(Array.from({ length: Math.min(width, queue.length) }, async () => {
			while (queue.length) {
				const result = await run(queue.shift());
				if (result.code !== 0) failed.push(result);
				// One hung stage costs the whole stage limit. More of them, one after another, would pass the CI job's own
				// limit, which ends the job before any kept output is printed. So nothing new starts after the first.
				if (result.timedOut) queue.length = 0;
			}
		}));
		if (failed.length) break; // Later groups need what this group made.
	}
	return failed;
}

/** A stage that has not exited by now is hung, not slow: the slowest stage took 105 s alone (scripts/discovery.test.mjs,
 * 2026-12-26) and about three times that beside two others. A test file that kept a server open after its browser failed
 * to launch once held this run for 40 minutes with no output. */
export const STAGE_LIMIT_MS = 600_000;

const pnpmStage = (name) => ['pnpm', ['-s', ...name.split(' ')]];
const live = new Set();
const signalGroup = (child, signal) => { try { process.kill(-child.pid, signal); } catch { /* already gone */ } };

/** Runs one stage and keeps its output. The stage gets its own process group, so a stage past the limit is stopped with
 * every process it started: stopping pnpm alone left the test processes holding the pipe, and the run still never ended.
 * A stopped stage ends when its first process exits, not when its output closes, so a helper that left the group and
 * still holds the pipe cannot keep the run waiting. */
export const runStage = (name, { limitMs = STAGE_LIMIT_MS, command = pnpmStage } = {}) => new Promise((done) => {
	let output = '';
	let timedOut = false;
	let finished = false;
	const [file, args] = command(name);
	const child = spawn(file, args, { detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
	live.add(child);
	const finish = (code) => {
		if (finished) return;
		finished = true;
		clearTimeout(timer);
		live.delete(child);
		const seconds = Math.round(limitMs / 1000);
		if (timedOut) {
			child.stdout.destroy(); child.stderr.destroy();
			output += `\nStopped: no exit after ${seconds}s. A stage this late is hung. Run it alone to see where it waits.\n`;
		}
		const failed = timedOut || code !== 0;
		console.log(`${failed ? 'FAIL' : 'ok  '} ${name}${timedOut ? ` (stopped after ${seconds}s; no new stage starts after this)` : ''}`);
		done({ name, code: failed ? code || 1 : 0, output, ...(timedOut ? { timedOut } : {}) });
	};
	const timer = setTimeout(() => { timedOut = true; signalGroup(child, 'SIGKILL'); setTimeout(() => finish(1), 2000).unref(); }, limitMs);
	child.stdout.on('data', (chunk) => { output += chunk; });
	child.stderr.on('data', (chunk) => { output += chunk; });
	child.on('error', (error) => { output += `${error.message}\n`; });
	child.on('exit', (code) => { if (timedOut) finish(code); });
	child.on('close', (code) => finish(code));
});

/** Stops every running stage when this run is told to stop or ends early. The stages are in their own groups, so the
 * terminal's Ctrl-C or hangup no longer reaches them: they are asked to stop first, so Playwright can close its browsers
 * and remove its temp folders, then stopped for certain. A run killed outright (SIGKILL) cannot do this. */
export function stopStagesWithRun(target = process, graceMs = 2000) {
	for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']) target.once(signal, () => {
		for (const child of live) signalGroup(child, 'SIGINT');
		setTimeout(() => target.exit(1), graceMs);
	});
	target.on('exit', () => { for (const child of live) signalGroup(child, 'SIGKILL'); });
}

/**
 * What the browsers on this machine mean for the run. `chromiumError` is what one headless Chromium launch said, or
 * undefined when it worked: the tests launch the headless shell, a different file from the one executablePath() names, so
 * only a launch tells. Without it most browser stages fail one by one with the same message, so the run stops before it
 * starts. Without WebKit only a few stages fail, so the run goes on and says so first.
 */
export function browserProblem({ chromiumError, webkit }, exists, browsersPath = '') {
	const noWebkit = !exists(webkit);
	if (!chromiumError && !noWebkit) return undefined;
	const where = browsersPath ? ` PLAYWRIGHT_BROWSERS_PATH is ${browsersPath}.` : '';
	const install = ' `pnpm exec playwright install chromium webkit` downloads the browsers from cdn.playwright.dev, which a machine with a network allowlist may refuse.';
	if (chromiumError) return { fatal: true, message: `Fast check did not start: headless Chromium does not launch here (${chromiumError.split('\n')[0]}).`
		+ `${noWebkit ? ` WebKit is not at ${webkit} either.` : ''}${where}${install} Every browser stage would fail on this, so nothing was run.` };
	return { fatal: false, message: `Fast check goes on without WebKit: this Playwright wants it at ${webkit}, and it is not there.${where}${install}`
		+ ' The stages that launch WebKit will fail here for that reason alone; the CI gate has WebKit and runs them.' };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const started = Date.now();
	const groups = plan(JSON.parse(readFileSync('package.json', 'utf8')).scripts.check);
	const part = partOf(process.argv);
	const listed = spawnSync(process.execPath, ['scripts/unlisted-tests.mjs', '--list'], { encoding: 'utf8' });
	if (listed.status !== 0) throw new Error(`Could not list the unlisted tests.\n${listed.stderr}`);
	const [index, count] = part.split('/').map(Number);
	const mine = shard(groups, index, count, listed.stdout.split('\n').filter(Boolean));
	const { chromium, webkit } = await import('playwright');
	const chromiumError = await chromium.launch().then((browser) => browser.close().then(() => undefined), (error) => String(error.message));
	const browsers = browserProblem({ chromiumError, webkit: webkit.executablePath() }, existsSync, process.env.PLAYWRIGHT_BROWSERS_PATH);
	if (browsers) console.error(browsers.message);
	if (browsers?.fatal) process.exit(1);
	stopStagesWithRun();
	console.log(`Shard ${part}: ${mine.flat().join(', ')}`);
	const failed = await runPlan(mine, runStage);
	const seconds = Math.round((Date.now() - started) / 1000);
	if (failed.length) {
		for (const { name, output } of failed) console.error(`\n--- pnpm ${name} ---\n${output.trim()}`);
		console.error(`\nFast check failed after ${seconds}s: ${failed.map(({ name }) => `pnpm ${name}`).join(', ')}. Fix, rerun only those, then run this again. `
			+ 'If a stage passes alone and fails here, it does not tolerate load: fix its wait, do not lower WIDTH.');
		process.exit(1);
	}
	console.log(`Fast check: every stage of pnpm check passed in ${seconds}s.`);
}
