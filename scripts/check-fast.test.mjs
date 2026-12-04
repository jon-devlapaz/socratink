import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { plan, runPlan } from './check-fast.mjs';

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
