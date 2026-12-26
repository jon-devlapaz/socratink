import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { partOf, plan, runPlan, shard } from './check-fast.mjs';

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
