import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// Failure case (dogfood swarm on prod, 2026-12-17): on a cold first visit the library answered after Home's 3 s limit
// in 10 of 29 loads. Home then showed without its question cards and never asked again, so a new learner saw only
// "What do you want to learn?" until a reload.
test('a library that answers after Home stopped waiting still brings its cards, from a second ask', async (t) => {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
	let asks = 0;
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin || request.method() !== 'GET') return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId: 'late-library', aliases: [], kind: 'registered', library: true } });
		if (url.pathname === appConfig.authProvidersPath) return route.fulfill({ json: { google: false, github: false } });
		if (url.pathname === appConfig.libraryPath) {
			asks += 1;
			// The first ask is answered too late: the page has given up on it by then.
			if (asks === 1) {
				await new Promise((done) => setTimeout(done, 4_000));
				return route.fulfill({ json: { library: curatedLibrary() } }).catch(() => undefined);
			}
			return route.fulfill({ json: { library: curatedLibrary() } });
		}
		if (url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) {
			const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/');
			if (rest[0] === 'map') return route.fulfill({ json: { map: null } });
			if (rest.length) return route.fulfill({ status: 404, json: {} });
			return route.fulfill({ json: { v: 1, conversationId: id, messages: [], settlements: [] } });
		}
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	await page.goto(origin);
	// Home shows as it is once the first ask runs out of time, with no cards yet.
	await page.locator('#message').waitFor({ state: 'visible', timeout: 10_000 });
	await page.locator('[id^="discovery-topic-"]').first().waitFor({ state: 'visible', timeout: 10_000 });
	assert.equal(asks, 2, 'one ask at the start, one more when it got no answer');
	assert.ok(await page.locator('[id^="discovery-topic-"]').count() >= 1);
	assert.deepEqual(errors, []);
});
