import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { expect } from 'playwright/test';
import { createServer } from 'vite';
import { browserAt, inDirectory } from './grouping-test-support.mjs';
import { listenOnFreePort } from './vite-test-server.mjs';

async function openBoard(t, dir, viewport) {
	const server = await createServer({
		configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname,
		cacheDir: join(dir, 'vite-cache'),
		server: { port: 0, host: '127.0.0.1', hmr: false, watch: null },
	});
	t.after(() => server.close());
	await listenOnFreePort(server);
	const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
	const { page, context } = await browserAt(t, origin, dir);
	t.after(() => context.close());
	if (viewport) await page.setViewportSize(viewport);
	await page.goto(origin + '/true-false.html');
	return { page, context };
}

test('touch and keyboard judgements reach Socratink only through the A2UI board action', { timeout: 60_000 }, async t => {
	const dir = await inDirectory(t);
	const probe = join(dir, 'observe.mjs');
	await writeFile(probe, `
		import { SurfaceModel } from '@a2ui/web_core';
		const dispatch = SurfaceModel.prototype.dispatchAction;
		window.trace = { hold: true, attempted: 0, sent: [] };
		SurfaceModel.prototype.dispatchAction = async function (...args) {
			window.trace.attempted++;
			if (window.trace.hold) return;
			const sub = this.onAction.subscribe(action => window.trace.sent.push(action));
			try { return await dispatch.apply(this, args); }
			finally { sub.unsubscribe(); }
		};`);
	const { page, context } = await openBoard(t, dir);
	const board = page.getByRole('group', { name: 'Sort claims', exact: true });
	const active = board.locator('[data-active-claim]');
	const truePocket = board.getByRole('button', { name: 'True', exact: true });
	const falsePocket = board.getByRole('button', { name: 'False', exact: true });
	await expect(active).toBeVisible();
	await page.evaluate(path => import(path).then(() => {}), '/@fs' + probe);
	const [first, firstId] = await active.evaluate(el => [el.textContent, el.dataset.activeClaim]);
	const touch = await context.newCDPSession(page);
	await swipe(touch, await center(active), await center(truePocket));
	await expect(board.getByRole('group', { name: 'True', exact: true }).getByRole('button', { name: first, exact: true })).toBeVisible();

	await board.getByRole('button', { name: 'Undo' }).tap();
	await expect(active).toHaveText(first);
	await falsePocket.tap();
	const secondId = await active.getAttribute('data-active-claim');
	await truePocket.press('Space');
	const thirdId = await active.getAttribute('data-active-claim');
	await falsePocket.press('Enter');
	const previous = board.getByRole('group', { name: 'False', exact: true }).getByRole('button', { name: first, exact: true });
	await previous.press('Enter');
	await expect(active).toHaveText(first);
	await truePocket.press('Enter');
	await expect(previous).toHaveCount(0);

	const reason = '  I used the lengths of the sides.  ';
	await page.getByText('Add your reasoning', { exact: true }).tap();
	await page.getByRole('textbox').fill(reason);
	const submit = page.getByRole('button', { name: 'Submit', exact: true });
	await submit.tap();
	assert.deepEqual(await page.evaluate(() => window.trace), { hold: true, attempted: 1, sent: [] });
	await expect(board).toBeVisible();
	await page.evaluate(() => { window.trace.hold = false; });
	await submit.press('Enter');
	const saved = page.getByRole('group', { name: 'Submitted claims', exact: true });
	await expect(saved.getByRole('group', { name: 'True', exact: true }).getByText(first, { exact: true })).toBeVisible();
	const events = await page.evaluate(() => window.trace.sent);
	assert.equal(events.length, 1);
	assert.equal(events[0].name, 'submitTrueFalse');
	assert.deepEqual(events[0].context, { values: [firstId, secondId], falseValues: [thirdId], freeform: reason });
	await expect(saved.getByRole('button')).toHaveCount(0);
});

async function center(locator) {
	const { x, y, width, height } = await locator.boundingBox();
	return { x: x + width / 2, y: y + height / 2 };
}

async function swipe(touch, from, to) {
	await touch.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [from] });
	for (let i = 1; i <= 12; i++) {
		const x = from.x + (to.x - from.x) * i / 12;
		const y = from.y + (to.y - from.y) * i / 12;
		await touch.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y }] });
		await delay(16);
	}
	await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

test('dragging a filed claim across pockets makes one reversible move and keeps the page still', async t => {
	const { page, context } = await openBoard(t, await inDirectory(t), { width: 320, height: 550 });
	const touch = await context.newCDPSession(page);
	const board = page.getByRole('group', { name: 'Sort claims', exact: true });
	const active = board.locator('[data-active-claim]');
	const section = name => board.getByRole('group', { name, exact: true });
	await expect(active).toBeVisible();
	const claim = await active.innerText();
	const slip = name => section(name).getByRole('button', { name: claim, exact: true });
	const position = () => board.evaluate(el => el.getBoundingClientRect().top);
	const before = await position();
	await swipe(touch, await center(active), await center(section('True').getByRole('button', { name: 'True', exact: true })));
	await expect(slip('True')).toBeVisible();
	assert.ok(Math.abs(await position() - before) < 2, 'dragging a new claim must not scroll the board');
	const next = await active.innerText();
	const from = await center(slip('True'));
	const emptyPocketLabel = await section('False').getByRole('button', { name: 'False', exact: true }).boundingBox();
	assert.ok(from.y > emptyPocketLabel.y + emptyPocketLabel.height, 'the drop should be in the empty pocket below its label');
	await swipe(touch, from, { x: emptyPocketLabel.x + emptyPocketLabel.width / 2, y: from.y });
	await expect(slip('False')).toBeVisible();
	await expect(slip('True')).toHaveCount(0);
	await expect(active).toHaveText(next);
	assert.ok(Math.abs(await position() - before) < 2, 'dragging a filed claim must not scroll the board');
	await board.getByRole('button', { name: 'Undo' }).tap();
	await expect(slip('True')).toBeVisible();
	await expect(slip('False')).toHaveCount(0);
});

test('a learner on a short phone can reach Submit by swiping outside the slips', async t => {
	const viewport = { width: 320, height: 550 };
	const { page, context } = await openBoard(t, await inDirectory(t), viewport);
	const touch = await context.newCDPSession(page);
	const board = page.getByRole('group', { name: 'Sort claims', exact: true });
	await board.getByRole('button', { name: 'True', exact: true }).tap();
	const submit = page.getByRole('button', { name: 'Submit', exact: true });
	const box = await submit.boundingBox();
	assert.ok(box.y + box.height > viewport.height, 'the button must begin below the fold for this trial');
	await swipe(touch, { x: 8, y: viewport.height - 25 }, { x: 8, y: 170 });
	await expect(submit).toBeInViewport({ ratio: 1 });
	const active = board.locator('[data-active-claim]');
	const claim = await active.innerText();
	const pocket = board.getByRole('group', { name: 'False', exact: true });
	await expect(active).toBeInViewport();
	const before = await board.evaluate(el => el.getBoundingClientRect().top);
	await swipe(touch, await center(active), await center(pocket.getByRole('button', { name: 'False', exact: true })));
	await expect(pocket.getByRole('button', { name: claim, exact: true })).toBeVisible();
	const after = await board.evaluate(el => el.getBoundingClientRect().top);
	assert.ok(Math.abs(after - before) < 2, 'dragging a slip must preserve the scroll position reached by swiping');
});
