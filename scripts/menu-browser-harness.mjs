import assert from 'node:assert/strict';
import { startStaticServer } from './static-test-server.mjs';
import { chromium } from 'playwright';
import { listenOnFreePort } from './vite-test-server.mjs';
import { curatedLibrary } from '../src/learning/curated-maps.ts';

export async function menuHarness() {
	const server = await startStaticServer();
	let browser;
	try {
		await listenOnFreePort(server);
		browser = await chromium.launch({ headless: true });
	} catch (error) {
		await server.close();
		throw error;
	}
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	return {
		/** With `library`, the session turns the curated library on and Home shows its shelf. */
		async page(t, width, { library = false } = {}) {
			const context = await browser.newContext({ viewport: { width, height: 900 }, reducedMotion: 'reduce' });
			t.after(() => context.close());
			const page = await context.newPage();
			page.setDefaultTimeout(15_000);
			const errors = [];
			page.on('pageerror', error => errors.push(error.message));
			t.after(() => assert.deepEqual(errors, []));
			await page.route('**/*', route => {
				const url = new URL(route.request().url());
				if (url.origin !== origin) return route.abort();
				if (url.pathname === '/api/session') return route.fulfill({ json: {
					userId: 'guest-menu-test', aliases: [], kind: 'guest', ...(library && { library: true }),
				} });
				if (library && url.pathname === '/api/library') return route.fulfill({ json: { library: curatedLibrary() } });
				// A learner with no maps: Home names no next step (discovery.tsx).
				if (library && url.pathname === '/api/maps') return route.fulfill({ json: { maps: [] } });
				if (url.pathname.startsWith('/api/agents/chat/')) return route.fulfill({ json: {
					v: 1, conversationId: 'synthetic', messages: [], settlements: [],
				} });
				if (url.pathname.startsWith('/api/')) return route.abort();
				return route.continue();
			});
			await page.goto(origin);
			if (library) await page.locator('#discovery-title').waitFor();
			else await page.locator('#message:enabled').waitFor();
			return page;
		},
		async close() {
			await browser.close();
			await server.close();
		},
	};
}

export async function pullMenu(page) {
	await page.emulateMedia({ reducedMotion: 'no-preference' });
	const touch = await page.context().newCDPSession(page);
	try {
		for (const [type, y] of [['touchStart', 10], ['touchMove', 90], ['touchEnd']]) {
			await touch.send('Input.dispatchTouchEvent', {
				type, touchPoints: y === undefined ? [] : [{ x: 195, y }],
			});
		}
	} finally {
		await touch.detach();
	}
}
