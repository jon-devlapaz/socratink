import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { listingOf, mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The map page's card as it turns, and what Escape closes, in a real browser with the server's routes scripted (as
// map-page.test.mjs, which is at its size limit). The turn test runs with motion on: the fault it guards shows only
// while the card swings.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'map-turn-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');
const view = { ...mapView(recursion.map, []), id: home, title: 'Recursion', course: 'Harvard CS50x', field: recursion.field, hook: recursion.hook };

async function openApp(t, { reducedMotion = 'reduce' } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, serviceWorkers: 'block' });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) {
			return route.fulfill({ json: { maps: [{ ...listingOf(view, Date.now()), id: home, title: view.title, lastActiveAt: new Date().toISOString(), library: 'recursion' }] } });
		}
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (action === 'map') return route.fulfill({ json: { map: view } });
		if (action === 'events') return route.abort();
		if (action) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: { v: 1, conversationId: id, messages: [], settlements: [] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(origin);
	await expect(page.locator('#message')).toBeEnabled();
	return page;
}

async function openMap(page) {
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

// Phone dogfood of production (2026-12-17): after any card turn the doors came loose from their stones. The drawing was
// measured on screen while the turn still swung the card, so its size read 115 wide for a 332 wide map, and nothing
// measured it again once the card lay flat. Failure cases: the drawing after a turn differs from the first open; a
// door ends off its stone.
test('the doors meet their stones after the card turns, drawn as on the first open', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const face = dialog.locator('#skill-map-face');
	const drawing = async () => {
		await expect(dialog.locator('.skill-map-graph svg path').first()).toBeAttached();
		return dialog.locator('.skill-map-graph').evaluate(async (graph) => {
			// Read once the page is still: the turn and the page's own way in are over.
			for (let node = graph; node; node = node.parentElement) await Promise.all(node.getAnimations().map((animation) => animation.finished));
			await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
			const origin = graph.getBoundingClientRect();
			const svg = graph.querySelector('svg');
			return {
				viewBox: svg.getAttribute('viewBox'),
				size: [origin.width, origin.height].map((value) => Math.round(value)),
				doors: [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d')),
				stones: [...graph.querySelectorAll('.skill-map-node')].map((stone) => {
					const box = stone.getBoundingClientRect();
					return [(box.left + box.right) / 2 - origin.left, (box.top + box.bottom) / 2 - origin.top];
				}),
			};
		});
	};
	const meets = ({ viewBox, size, doors, stones }, when) => {
		assert.deepEqual(viewBox.split(' ').map((value) => Math.round(Number(value))), [0, 0, ...size], `${when}, the drawing is the map's size`);
		for (const d of doors) {
			const numbers = d.match(/-?\d+(?:\.\d+)?/gu).map(Number);
			for (const [x, y] of [numbers.slice(0, 2), numbers.slice(-2)]) {
				assert.ok(stones.some(([stoneX, stoneY]) => Math.abs(stoneX - x) <= 1 && Math.abs(stoneY - y) <= 1), `${when}, a door ends on a stone (${x} ${y} in ${d})`);
			}
		}
	};
	const first = await drawing();
	assert.ok(first.doors.length > 0);
	meets(first, 'on the first open');
	// To All rooms and back.
	await face.click();
	await expect(dialog.locator('.skill-map-rows')).toBeVisible();
	await face.click();
	const afterList = await drawing();
	meets(afterList, 'after All rooms');
	assert.deepEqual(afterList, first, 'the drawing after All rooms is the first drawing');
	// To the picked room's back and back.
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	await expect(dialog.locator('.skill-map-details')).toBeVisible();
	await face.click();
	const afterRoom = await drawing();
	meets(afterRoom, 'after a room\'s back');
	assert.deepEqual(afterRoom, first, 'the drawing after a room\'s back is the first drawing');
	// The read leaves the turn as it found it: the card still swings in from its start.
	await face.click();
	const turn = await face.evaluate(async (button) => {
		button.click();
		// React draws the new face in a microtask after a scripted click.
		await Promise.resolve();
		return document.querySelector('.skill-map-card[data-face="map"]').getAnimations().map((animation) => ({ state: animation.playState, at: animation.currentTime }));
	});
	assert.equal(turn.length, 1);
	assert.equal(turn[0].state, 'running');
	assert.ok(turn[0].at < 100, `the turn is at its start (${turn[0].at} ms of 260)`);
	meets(await drawing(), 'after a turn read at its start');
});

// Phone dogfood of production (2026-12-17): Escape with the map's tools open closed the whole page. Escape closes what
// is open on the page first: the tools row, or the title's list of maps; the page closes when neither is open.
test('Escape closes the map\'s tools or the list of maps first, and the page only when neither is open', async (t) => {
	const page = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const tools = page.locator('#skill-map-tools');
	await tools.click();
	await expect(page.locator('#skill-map-tool-row')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#skill-map-tool-row')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(tools).toBeFocused();
	await expect(tools).toHaveAttribute('aria-expanded', 'false');
	// The list of maps under the title, the same.
	const title = page.locator('#skill-map-switch');
	await title.click();
	await expect(page.locator('#skill-map-switcher')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#skill-map-switcher')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(title).toBeFocused();
	// With neither open, Escape closes the page.
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
});

// Failure case (interrupt-ui, 2026-12-17): a second turn inside the first one's 260ms began its swing from the
// start, so the card blinked from nearly flat (opacity 0.9) back to edge-on (0.35).
test('a card turned again mid-swing goes on from where the swing was', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	await page.locator('#skill-map-face').click();
	// Hold the first swing most of the way round, as a second tap finds it.
	const before = await page.evaluate(() => {
		const card = document.querySelector('.skill-map-card');
		const swing = card.getAnimations()[0];
		swing.pause();
		swing.currentTime = 200;
		return Number(getComputedStyle(card).opacity);
	});
	assert.ok(before > 0.8, `the held swing is nearly flat (opacity ${before})`);
	const after = await page.evaluate(async () => {
		document.getElementById('skill-map-face').click();
		await new Promise((done) => requestAnimationFrame(done));
		return Number(getComputedStyle(document.querySelector('.skill-map-card')).opacity);
	});
	assert.ok(after >= before - 0.1, `the next face starts where the swing was, not edge-on (opacity ${before}, then ${after})`);
	await expect(page.locator('.skill-map-card')).toHaveAttribute('data-face', 'map');
});
