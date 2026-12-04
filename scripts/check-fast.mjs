// Runs the stages of `pnpm check` several at a time. The stage list is read from the `check` script, so
// the two cannot drift. Stages before `pnpm build` do not need dist/; stages after it do, so the build is a barrier.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** Three at a time passed 3 of 3 full runs on a 4-core machine. The browser tests have 5-second waits, so do not raise this without that proof. */
export const WIDTH = 3;

export function plan(checkScript) {
	const stages = checkScript.split('&&').map((stage) => stage.trim().replace(/^pnpm (?:run )?/, ''));
	const build = stages.indexOf('build');
	return build === -1 ? [stages] : [stages.slice(0, build), ['build'], stages.slice(build + 1)];
}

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
	const child = spawn('pnpm', ['-s', name]);
	child.stdout.on('data', (chunk) => { output += chunk; });
	child.stderr.on('data', (chunk) => { output += chunk; });
	child.on('close', (code) => {
		console.log(`${code === 0 ? 'ok  ' : 'FAIL'} ${name}`);
		done({ name, code, output });
	});
});

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
	const started = Date.now();
	const failed = await runPlan(plan(JSON.parse(readFileSync('package.json', 'utf8')).scripts.check), runStage);
	const seconds = Math.round((Date.now() - started) / 1000);
	if (failed.length) {
		for (const { name, output } of failed) console.error(`\n--- pnpm ${name} ---\n${output.trim()}`);
		console.error(`\nFast check failed after ${seconds}s: ${failed.map(({ name }) => `pnpm ${name}`).join(', ')}. Fix, rerun only those, then run this again. `
			+ 'If a stage passes alone and fails here, it does not tolerate load: fix its wait, do not lower WIDTH.');
		process.exit(1);
	}
	console.log(`Fast check: every stage of pnpm check passed in ${seconds}s.`);
}
