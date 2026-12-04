// Runs every scripted learner journey against one disposable app, so the browser proof does not
// depend on someone choosing to run it. production-guest is left out: it talks to the live tutor.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';

const skill = '.claude/skills/verify-socratink';
const env = { ...process.env, SOCRATINK_SKILL_MAP: '1' };
const run = (args) => spawnSync(process.execPath, args, { env, encoding: 'utf8' });

const launched = run([`${skill}/control.mjs`, 'launch']);
if (launched.status !== 0) {
	console.error(`Journeys: the app did not start.\n${launched.stdout}${launched.stderr}`);
	process.exit(1);
}

const failed = [];
try {
	for (const file of readdirSync(`${skill}/journeys`).filter((name) => name.endsWith('.mjs') && name !== 'production-guest.mjs').sort()) {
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
	console.error(`\nJourneys: ${failed.length} failed. Open the result.json named above for the failed step and screenshots, then rerun one with: node ${skill}/journeys/<name>.mjs after "node ${skill}/control.mjs launch" with SOCRATINK_SKILL_MAP=1.`);
	process.exit(1);
}
console.log('Journeys: every scripted learner journey passed.');
