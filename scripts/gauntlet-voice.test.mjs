import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { listenOnFreePort } from './vite-test-server.mjs';

// The gauntlet reads each question aloud. On a phone in a quiet room the learner needs it silent,
// so Voice is a switch on the page that this browser remembers, and silent questions wait for nothing.
async function gauntlet(t) {
	const server = await createServer({
		configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	await listenOnFreePort(server);
	const browser = await chromium.launch({ headless: true });
	t.after(async () => { await browser.close(); await server.close(); });
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true, reducedMotion: 'reduce' });
	await context.addInitScript(() => {
		window.spoken = [];
		// Speech that never ends on its own: only a cancel ends it, as a stalled voice would.
		const utterances = [];
		Object.defineProperty(window, 'speechSynthesis', { value: {
			speak(utterance) { window.spoken.push(utterance.text); utterances.push(utterance); },
			cancel() { for (const utterance of utterances.splice(0)) utterance.onend?.(); },
		} });
	});
	await context.route('**/*', (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: 'guest-gauntlet-test', aliases: [], kind: 'guest' } });
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(5000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${origin}/gauntlet.html`);
	await expect(page.locator('#begin')).toBeEnabled();
	return page;
}

test('Voice off: the question is not read aloud, the answer opens at once, and the choice survives a reload', async (t) => {
	const page = await gauntlet(t);
	const voice = page.getByRole('switch', { name: 'Voice' });
	await expect(voice).toHaveAttribute('aria-checked', 'true');
	await voice.tap();
	await expect(voice).toHaveAttribute('aria-checked', 'false');
	await page.reload();
	await expect(page.locator('#begin')).toBeEnabled();
	await expect(voice).toHaveAttribute('aria-checked', 'false');
	await page.locator('#begin').tap();
	await expect(page.locator('#answer')).toBeVisible();
	assert.deepEqual(await page.evaluate(() => window.spoken), []);
});

test('Voice on reads the question; turning it off mid-question stops the voice and opens the answer', async (t) => {
	const page = await gauntlet(t);
	await page.locator('#begin').tap();
	await expect.poll(() => page.evaluate(() => window.spoken.length)).toBe(1);
	await expect(page.locator('#answer')).toBeHidden();
	await page.getByRole('switch', { name: 'Voice' }).tap();
	await expect(page.locator('#answer')).toBeVisible();
});
