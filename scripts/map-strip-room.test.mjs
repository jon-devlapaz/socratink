import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// On a phone the map strip sits under the header and the conversation starts below it. The strip arrives with
// the map, after the conversation, so a return visit pushed the conversation down 47px (phone audit, 2026-12-12:
// "Come back to a lesson and tap the right thing"). Failure cases: the conversation moves when the strip
// arrives; a conversation whose map is gone keeps an empty band under the header; the conversation rises into
// place on every load (a 13px rise was still seen in a new room after the strip fix, 2026-12-12).
const userId = 'map-strip-room-test';
const view = { ...mapView(curatedFor('recursion').map, []), id: `${userId}:curated-recursion`, title: 'Recursion' };

async function openApp(t, { motion = 'reduce' } = {}) {
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)),
		envDir: false,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: motion, serviceWorkers: 'block' });
	// The map answer: the map, none, or held until `release` runs.
	const map = { answer: view, held: undefined };
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map') {
			if (map.held) await map.held;
			return route.fulfill({ json: { map: map.answer } });
		}
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		// One finished exchange, so the conversation shows instead of Home (an empty one lays out without the stage's top).
		return route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: 's1', outcome: 'completed' }], messages: [
			{ role: 'user', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: 'A function calls itself with n - 1.', state: 'done' }] },
			{ role: 'assistant', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: 'What must it check first?', state: 'done' }] },
		] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	const hold = () => {
		let release;
		map.held = new Promise((done) => { release = done; });
		return () => { map.held = undefined; release(); };
	};
	return { page, origin, map, hold };
}

/** Where the conversation starts: the top of the stage's content, after any slide has settled. */
async function conversationTop(page) {
	await page.getByText('What must it check first?').waitFor();
	await page.waitForTimeout(400);
	return page.locator('.stage').first().evaluate((stage) => Number.parseFloat(getComputedStyle(stage).paddingTop));
}

test('a conversation with a map does not move when the strip arrives', async (t) => {
	const { page, origin, hold } = await openApp(t);
	await page.goto(origin);
	await page.locator('.map-strip').waitFor();
	const withStrip = await conversationTop(page);
	assert.ok(withStrip > 0, 'the conversation shows, with the stage top in use');

	const release = hold();
	await page.reload();
	await page.locator('#message:enabled').waitFor();
	assert.equal(await page.locator('.map-strip').count(), 0, 'the map is still held');
	assert.equal(await conversationTop(page), withStrip, 'the strip room is held before the map arrives');
	release();
	await page.locator('.map-strip').waitFor();
	assert.equal(await conversationTop(page), withStrip);
});

test('a conversation whose map is gone gives the strip room back', async (t) => {
	const { page, origin, map } = await openApp(t);
	await page.goto(origin);
	await page.locator('.map-strip').waitFor();
	const withStrip = await conversationTop(page);

	map.answer = null;
	await page.reload();
	await page.locator('#message:enabled').waitFor();
	await page.waitForFunction(() => !document.documentElement.dataset.mapStrip);
	assert.ok(await conversationTop(page) < withStrip, 'the strip room is given back');
	assert.equal(await page.evaluate((key) => localStorage.getItem(key), appConfig.mapStripStorageKey), null);
});

test('the conversation does not rise into place when the page loads', async (t) => {
	const { page, origin, map } = await openApp(t, { motion: 'no-preference' });
	map.answer = null; // no strip, so only the conversation's own entrance could move it
	// From the first frame the tutor's question shows, note where its step sits, for a second.
	await page.addInitScript(() => {
		const tops = [];
		window.activeTops = tops;
		let first;
		const look = (now) => {
			const node = document.querySelector('.active-node');
			const box = node?.getBoundingClientRect();
			if (box && box.height > 0 && node.textContent.includes('What must it check first?')) {
				first ??= now;
				tops.push(box.top);
			}
			if (first === undefined || now - first < 1000) requestAnimationFrame(look);
		};
		requestAnimationFrame(look);
	});
	await page.goto(origin);
	await page.getByText('What must it check first?').waitFor();
	await page.waitForFunction(() => window.activeTops.length > 0);
	await page.waitForTimeout(1200);
	const tops = await page.evaluate(() => window.activeTops);
	assert.ok(Math.max(...tops) - Math.min(...tops) < 2, `the step moved: ${tops.map(Math.round).join(' ')}`);
});
