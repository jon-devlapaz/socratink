// What a pull request runs: a check, a test or a store that no pull request reaches is found here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';

const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
const tracked = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], { encoding: 'utf8' }).split('\0').filter((file) => file && existsSync(file));
const workflows = readdirSync('.github/workflows').map((name) => readFileSync(`.github/workflows/${name}`, 'utf8').replace(/^\s*#.*$/gm, ''))
	.filter((text) => /^\s+pull_request:/m.test(text)).join('\n');
const names = (command) => [...command.matchAll(/\bpnpm (?:-s )?(?:run )?([\w:-]+)/g)].map((match) => match[1]);
const programs = (command) => command.match(/[\w./-]+\.(?:mjs|ts)\b/g) ?? [];

/** Scripts a pull request runs: by name, by the file they start, or through check-fast, which runs every stage of `check`. */
const ran = new Set();
for (const queue = [...names(workflows), ...(workflows.includes('scripts/check-fast.mjs') ? ['check'] : []),
	...Object.keys(scripts).filter((name) => programs(scripts[name]).some((file) => workflows.includes(file)))]; queue.length;) {
	const name = queue.pop();
	if (ran.has(name) || !scripts[name]) continue;
	ran.add(name);
	queue.push(...names(scripts[name]));
}

const byHand = {
	'smoke:postgres': 'compares two built versions; needs --baseline',
	'test:for': 'a tool that picks the tests for a changed file',
};

test('every check, smoke and journey runs on a pull request', () => {
	// A script that only starts test files may be left out: test:unlisted then runs those files.
	const onlyTests = (command) => /^node (?:--[\w-]+(?:=\S+| tsx)? )*(?:\S+\.test\.(?:mjs|tsx?)(?: |$))+$/.test(command);
	const missed = Object.keys(scripts).filter((name) => /^(?:check|test|smoke|journeys|verify)\b/.test(name) && !ran.has(name) && !byHand[name] && !onlyTests(scripts[name]));
	assert.deepEqual(missed, [], `no pull request runs: ${missed.join(', ')}`);
});

test('every shard the gate and the journeys are split into has a runner', () => {
	const jobs = workflows.split(/^(?= {2}[\w-]+:\s*$)/m).filter((job) => job.includes('--shard='));
	assert.ok(jobs.length);
	for (const job of jobs) {
		const [, count] = job.match(/--shard=\$\{\{ matrix\.shard \}\}\/(\d+)/);
		assert.deepEqual(job.match(/shard: \[([^\]]*)\]/)[1].split(',').map(Number), Array.from({ length: Number(count) }, (_, index) => index + 1));
	}
});

test('every test file has a name the gate looks for', () => {
	const odd = tracked.filter((file) => /[.-](?:test|spec)\.[cm]?[jt]sx?$/.test(file) && !/\.test\.(?:mjs|tsx?)$/.test(file) && !/^\.(?:claude|agents)\//.test(file));
	assert.deepEqual(odd, [], `scripts/unlisted-tests.mjs does not look for: ${odd.join(', ')}`);
});

test('every store with its own Postgres code is tested on Postgres', () => {
	// Not tested there yet (2026-12-27). Take a store off this list when its test joins test:durable:postgres; add none.
	const untested = ['src/server/revision-store.ts', 'src/server/room-lab-store.ts', 'src/server/trace-store.ts'];
	const onPostgres = programs(scripts['test:durable:postgres']).filter((file) => readFileSync(file, 'utf8').includes('DURABLE_TEST_POSTGRES'));
	const missed = tracked.filter((file) => /^src\/server\/[^/]+\.ts$/.test(file) && /function createPostgres\w+\(/.test(readFileSync(file, 'utf8'))
		&& !onPostgres.includes(file.replace(/^src\/server\/(.*)\.ts$/, 'scripts/$1.test.mjs')));
	assert.deepEqual(missed.sort(), untested);
});
