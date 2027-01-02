import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { listenOnFreePort } from './vite-test-server.mjs';

// #204 and #219 matched the app to the landing page with copy and CSS only, so no test
// failed without them. These checks hold the rules DESIGN.md states for that match.

async function openApp(t, viewport) {
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)), cacheDir: new URL('../.cache/vite-landing-match', import.meta.url).pathname,
		envDir: false,
		define: { 'import.meta.env.VITE_MODEM_FEEDBACK_TOKEN': JSON.stringify('synthetic-feedback-token') },
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const page = await (await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' })).newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: 'landing-match', aliases: [], kind: 'guest' } });
		if (url.pathname.startsWith('/api/agents/chat/')) {
			return route.fulfill({ json: { v: 1, conversationId: 'synthetic', messages: [], settlements: [] } });
		}
		return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
	});
	await page.goto(origin);
	await page.locator('#message:enabled').waitFor();
	await page.evaluate(() => document.fonts.ready.then(() => {}));
	return page;
}

// #219: the header shares the landing page's 72rem column, with a 1rem phone gutter and 2rem from 640px.
for (const [width, left] of [[390, 16], [1000, 32], [1440, (1440 - 72 * 16) / 2 + 32]]) {
	test(`${width}px: the wordmark sits on the landing page's header edge`, async (t) => {
		const page = await openApp(t, { width, height: 800 });
		const box = await page.locator('#home-trigger').boundingBox();
		assert.ok(Math.abs(box.x - left) <= 1, `wordmark starts at ${box.x}px, landing edge is ${left}px`);
	});
}

// Dogfood item 10: an empty Send looked live and a press showed the browser's
// "Please fill out this field". Empty, it is the same ink key, faded (Jon, 2027-01-01: ink, tint, text; it was a dashed
// cut line), and nothing is sent.
test('an empty composer keeps Send at rest and sends nothing', async (t) => {
	const page = await openApp(t, { width: 1280, height: 800 });
	const send = page.locator('.composer-send button[type="submit"]');
	const posts = [];
	page.on('request', (request) => { if (request.method() === 'POST') posts.push(request.url()); });
	assert.equal(await send.isDisabled(), true);
	assert.equal(await send.getAttribute('data-empty'), '');
	await page.waitForTimeout(200);
	const rest = await send.evaluate((node) => { const style = getComputedStyle(node); return { fill: style.backgroundColor, border: style.borderTopStyle, opacity: Number(style.opacity) }; });
	assert.notEqual(rest.fill, 'rgba(0, 0, 0, 0)', 'an empty Send keeps its ink');
	assert.equal(rest.border, 'none', 'an empty Send has no cut line');
	assert.ok(rest.opacity < 0.5, `an empty Send is faded (${rest.opacity})`);
	await page.locator('#message').focus();
	await page.keyboard.press('ControlOrMeta+Enter');
	assert.equal(await page.locator('#message').evaluate((node) => node.validationMessage), '');
	await page.locator('#message').fill('   ');
	assert.equal(await send.isDisabled(), true);
	await page.locator('#message').fill('tides');
	assert.equal(await send.isDisabled(), false);
	assert.equal(await send.getAttribute('data-empty'), null);
	await page.locator('#message').fill('');
	assert.equal(await send.isDisabled(), true);
	assert.deepEqual(posts, []);
});
