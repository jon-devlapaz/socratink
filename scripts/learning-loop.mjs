// The learning loop is "flawless" only when it runs start to finish many times in a row with no failure: pass^k, not an
// average (Jon, 2026-12-15, pilot on hold until then). Launches one disposable app on the scripted model and runs the
// learning-loop journey k times, each as a new learner, alternating desktop and phone widths. Free: no paid model.
//   node scripts/learning-loop.mjs [k] [map]     default k = 10, map = base-rates (a file name in src/learning/curated-maps)
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const skill = '.claude/skills/verify-socratink';
const k = Number(process.argv[2] ?? 10);
if (!Number.isInteger(k) || k < 1) {
	console.error('Usage: node scripts/learning-loop.mjs [k], with k a whole number of runs.');
	process.exit(2);
}
const run = (args, env = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...process.env, ...env } });

const launched = run([`${skill}/control.mjs`, 'launch']);
if (launched.status !== 0) {
	console.error(`Learning loop: the app did not start.\n${launched.stdout}${launched.stderr}`);
	process.exit(1);
}

const { evidenceDir } = JSON.parse(launched.stdout.slice(launched.stdout.indexOf('{')));
const runs = [];
try {
	for (let round = 0; round < k; round += 1) {
		const started = Date.now();
		const result = run([`${skill}/journeys/learning-loop.mjs`], { LOOP_ROUND: String(round), ...(process.argv[3] ? { LOOP_MAP: process.argv[3] } : {}) });
		const output = `${result.stdout}${result.stderr}`;
		const passed = result.status === 0;
		runs.push({ round, passed, seconds: Math.round((Date.now() - started) / 1000), output });
		// Each run writes the same result.json; keep a copy per run, so a failure stays readable after the next run.
		const resultFile = join(evidenceDir, 'learning-loop', 'result.json');
		if (existsSync(resultFile)) copyFileSync(resultFile, join(evidenceDir, 'learning-loop', `result-run-${round + 1}.json`));
		const width = round % 2 ? 390 : 1440;
		console.log(`${passed ? 'PASS' : 'FAIL'} run ${round + 1}/${k} at ${width} px, ${runs.at(-1).seconds} s`);
		if (!passed) console.error(output.trim().split('\n').filter((line) => !/ExperimentalWarning|trace-warnings/.test(line)).slice(0, 12).join('\n'));
	}
} finally {
	run([`${skill}/control.mjs`, 'stop']);
}

const passes = runs.filter((entry) => entry.passed).length;
let streak = 0;
let best = 0;
for (const entry of runs) { streak = entry.passed ? streak + 1 : 0; best = Math.max(best, streak); }
console.log(`Learning loop: ${passes}/${k} passed, longest run without a failure ${best}. pass^${k} ${passes === k ? 'holds' : 'fails'}.`);
console.log(`Evidence: ${join(evidenceDir, 'learning-loop')} (result-run-N.json and rN-* screenshots for each run).`);
if (passes !== k) process.exit(1);
