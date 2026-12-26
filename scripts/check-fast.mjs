// Runs the stages of `pnpm check` several at a time. The stage list is read from the `check` script, so
// the two cannot drift. Stages before `pnpm build` do not need dist/; stages after it do, so the build is a barrier.
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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
			}
		}));
		if (failed.length) break; // Later groups need what this group made.
	}
	return failed;
}

const runStage = (name) => new Promise((done) => {
	let output = '';
	const child = spawn('pnpm', ['-s', ...name.split(' ')]);
	child.stdout.on('data', (chunk) => { output += chunk; });
	child.stderr.on('data', (chunk) => { output += chunk; });
	child.on('close', (code) => {
		console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name}`);
		done({ name, code, output });
	});
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const started = Date.now();
	const groups = plan(JSON.parse(readFileSync('package.json', 'utf8')).scripts.check);
	const part = partOf(process.argv);
	const listed = spawnSync(process.execPath, ['scripts/unlisted-tests.mjs', '--list'], { encoding: 'utf8' });
	if (listed.status !== 0) throw new Error(`Could not list the unlisted tests.\n${listed.stderr}`);
	const [index, count] = part.split('/').map(Number);
	const mine = shard(groups, index, count, listed.stdout.split('\n').filter(Boolean));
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
