import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { createServer } from 'vite';
import { expect } from 'playwright/test';
import { browserAt, inDirectory } from './grouping-test-support.mjs';
import { listenOnFreePort } from './vite-test-server.mjs';

test('only a dispatched A2UI action submits the learner’s grouping', { timeout: 60_000 }, async t => {
	const dir = await inDirectory(t);
	const probe = join(dir, 'observe.mjs');
	await writeFile(probe, `
		import { SurfaceModel } from '@a2ui/web_core';
		const dispatch = SurfaceModel.prototype.dispatchAction;
		window.trace = { block: true, blocked: 0, actions: [] };
		SurfaceModel.prototype.dispatchAction = async function (...args) {
			if (window.trace.block) { window.trace.blocked++; return; }
			const subscription = this.onAction.subscribe(action =>
				window.trace.actions.push({ version: this.protocolVersion, ...action }));
			try { return await dispatch.apply(this, args); }
			finally { subscription.unsubscribe(); }
		};`);
	const server = await createServer({
		configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname,
		server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
	});
	t.after(() => server.close());
	await listenOnFreePort(server);
	const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
	const { page, context } = await browserAt(t, origin, dir);
	t.after(() => context.close());
	await page.goto(origin + '/grouping.html');
	await page.locator('[data-slip]').first().waitFor();
	await page.evaluate(path => import(path).then(() => {}), '/@fs' + probe);

	const ids = await page.locator('[data-slip]').evaluateAll(buttons => buttons.slice(0, 2).map(button => button.dataset.slip));
	const pile = page.getByRole('group', { name: 'Your stack' });
	const touch = await context.newCDPSession(page);
	for (const id of ids) {
		const from = await page.locator(`[data-slip="${id}"]`).boundingBox();
		const to = await pile.locator('.stack-count').boundingBox();
		assert.ok(from && to);
		const point = box => ({ x: box.x + box.width / 2, y: box.y + box.height / 2 });
		await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point(from)] });
		await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point(to)] });
		await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
		await expect(pile.locator(`[data-slip="${id}"]`)).toBeVisible();
	}
	await page.getByRole('button', { name: 'Undo' }).tap();
	await expect(pile.locator('[data-slip]')).toHaveCount(1);
	await page.locator(`[data-slip="${ids[1]}"]`).tap();
	const words = '  I think these belong together.  ';
	await page.getByText('Add your reasoning', { exact: true }).tap();
	await page.locator('textarea').fill(words);
	assert.deepEqual(await page.evaluate(() => window.trace), { block: true, blocked: 0, actions: [] });
	await page.getByRole('button', { name: 'Submit', exact: true }).tap();
	assert.equal(await page.evaluate(() => window.trace.blocked), 1);
	await expect(page.getByRole('group', { name: 'Submitted stack' })).toHaveCount(0);

	await page.evaluate(() => { window.trace.block = false; });
	await page.locator('textarea').press('Enter');
	await expect(page.getByRole('group', { name: 'Submitted stack' })).toBeVisible();
	const actions = await page.evaluate(() => window.trace.actions);
	assert.equal(actions.length, 1);
	assert.equal(actions[0].version, '1.0');
	assert.equal(actions[0].name, 'submitGrouping');
	assert.deepEqual(actions[0].context, { values: ids, freeform: words });
});
