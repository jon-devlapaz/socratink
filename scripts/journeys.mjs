// Runs every scripted learner journey against one disposable app, so the browser proof does not
// depend on someone choosing to run it. production-guest is left out: it talks to the live tutor.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const skill = '.claude/skills/verify-socratink';
// --shard=i/n runs every n-th journey from the i-th, so CI can spread them over n runners.
const [index, count] = (process.argv.find((arg) => arg.startsWith('--shard='))?.slice('--shard='.length) ?? '1/1').split('/').map(Number);
if (!(Number.isInteger(index) && Number.isInteger(count) && index >= 1 && index <= count)) {
	console.error(`Journeys: there is no shard ${index} of ${count}.`);
	process.exit(1);
}
const run = (args) => spawnSync(process.execPath, args, { encoding: 'utf8' });

const launched = run([`${skill}/control.mjs`, 'launch']);
if (launched.status !== 0) {
	console.error(`Journeys: the app did not start.\n${launched.stdout}${launched.stderr}`);
	process.exit(1);
}

const failed = [];
try {
	for (const file of readdirSync(`${skill}/journeys`).filter((name) => name.endsWith('.mjs') && name !== 'production-guest.mjs').sort()
		.filter((_, position) => position % count === index - 1)) {
		const result = run([`${skill}/journeys/${file}`]);
		const verdict = `${result.stdout}${result.stderr}`.trim().split('\n').findLast((line) => /^(?:PASS|FAIL)\b/.test(line));
		console.log(verdict ?? `FAIL ${file}: exit ${result.status}, no verdict line`);
		if (result.status !== 0) failed.push({ file, output: `${result.stdout}${result.stderr}` });
	}
} finally {
	run([`${skill}/control.mjs`, 'stop']);
}

if (failed.length) {
	for (const { file, output } of failed) console.error(`\n--- ${file} ---\n${output.trim()}`);
	console.error(`\nJourneys: ${failed.length} failed. Open the result.json named above for the failed step and screenshots, then rerun one with: node ${skill}/journeys/<name>.mjs after "node ${skill}/control.mjs launch".`);
	process.exit(1);
}
console.log(count === 1 ? 'Journeys: every scripted learner journey passed.' : `Journeys: every journey in shard ${index}/${count} passed.`);
