import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { showsFocus } from './home-browser.mjs';
import { listenOnFreePort } from './vite-test-server.mjs';

// The header's keys in a real browser. The drawer that held History and Feedback is gone (Jon, 2027-01-02: Emil review,
// cut the drawer): History is a key beside Settings, and Feedback is a row in Settings. Failure cases: History hides
// on a touch phone (the drawer's key did, behind a pull-down handle nobody found), falls under 44px, or opens
// nothing; a drawer, its key or its handle comes back; Feedback shows in a build without it, or is missing from one with it.
const userId = 'header-keys-test';
const view = { ...mapView(curatedById('recursion').map, []), id: `${userId}:curated-recursion`, title: 'Recursion' };

/** A conversation with one finished exchange; with `map`, it has a map. With `feedback`,
 * the build has a feedback token, as a deployment with Modem does, so Settings adds Feedback. With `touch`, a phone
 * with no hover. */
async function openApp(t, { map = true, feedback = false, touch = false } = {}) {
	// CI builds with a feedback token of its own, so a build without Feedback must clear it, then put it back.
	const inherited = process.env.VITE_MODEM_FEEDBACK_TOKEN;
	if (feedback) process.env.VITE_MODEM_FEEDBACK_TOKEN = 'header-keys-test';
	else delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)), cacheDir: new URL('../.cache/vite-header-keys', import.meta.url).pathname,
		envDir: false,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	if (inherited === undefined) delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
	else process.env.VITE_MODEM_FEEDBACK_TOKEN = inherited;
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block', hasTouch: touch, isMobile: touch });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map') return route.fulfill({ json: { map: map ? view : null } });
		if (rest.length) return route.fulfill({ status: 404, json: {} });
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
	await page.goto(origin);
	await page.getByText('What must it check first?').waitFor();
	return page;
}

async function openFeedback(page) {
	await page.locator('#settings-trigger').click();
	await page.locator('#settings-dialog').waitFor();
	await page.locator('#feedback-trigger').click();
	await page.locator('#feedback-form').waitFor();
}

test('History is a key beside Settings at every width, on a touch phone too, and opens History', async (t) => {
	for (const touch of [false, true]) {
		const page = await openApp(t, { touch });
		for (const width of [320, 390, 1440]) {
			await page.setViewportSize({ width, height: 844 });
			const key = page.getByRole('button', { name: 'History', exact: true });
			await expect(key).toBeVisible();
			const box = await key.boundingBox();
			assert.ok(box.width >= 44 && box.height >= 44, `History keeps a 44px target at ${width}px${touch ? ' on touch' : ''}`);
			const settings = await page.locator('#settings-trigger').boundingBox();
			assert.ok(box.x + box.width <= settings.x + 1, `History stands left of Settings at ${width}px`);
		}
		await page.getByRole('button', { name: 'History', exact: true }).click();
		await page.locator('#history-dialog').waitFor();
		await page.keyboard.press('Escape');
		await page.locator('#history-dialog').waitFor({ state: 'detached' });
		await expect(page.locator('#history-trigger')).toBeFocused();
	}
});

test('no drawer: no menu key, no pull-down handle, no Open menu', async (t) => {
	const page = await openApp(t, { feedback: true, touch: true });
	for (const gone of ['#menu-trigger', '#menu-dialog', '#peek-handle', '#menu-handle']) {
		assert.equal(await page.locator(gone).count(), 0, `${gone} is gone`);
	}
	assert.equal(await page.getByRole('button', { name: 'Open menu' }).count(), 0);
});

test('Feedback is a row in Settings in a build with it, and absent without it', async (t) => {
	const built = await openApp(t, { feedback: true });
	await built.locator('#settings-trigger').click();
	await expect(built.locator('#settings-dialog #feedback-trigger')).toBeVisible();
	const plain = await openApp(t);
	await plain.locator('#settings-trigger').click();
	await plain.locator('#settings-dialog').waitFor();
	assert.equal(await plain.locator('#feedback-trigger').count(), 0);
});

test('closing Feedback puts focus back on Settings', async (t) => {
	const page = await openApp(t, { feedback: true });
	await openFeedback(page);
	await page.keyboard.press('Escape');
	await page.locator('#feedback-form').waitFor({ state: 'detached' });
	await expect(page.locator('#settings-trigger')).toBeFocused();
});

test('the feedback fields show focus', async (t) => {
	const page = await openApp(t, { feedback: true });
	await openFeedback(page);
	for (const name of ['message', 'name']) await showsFocus(page, page.locator(`#feedback-form [name="${name}"]`), `feedback ${name}`);
});

test('editing feedback while the service asks for a wait keeps the wait, then sends the edited words once (#312)', async (t) => {
	const page = await openApp(t, { feedback: true });
	const sent = [];
	await page.route('**/api/feedback', (route) => {
		sent.push(route.request().postDataJSON());
		return sent.length === 1 ? route.fulfill({ status: 503, headers: { 'Retry-After': '6' } })
			: route.fulfill({ status: 202, json: { id: 'accepted' } });
	});
	await openFeedback(page);
	const message = page.locator('#feedback-form [name="message"]');
	const send = page.locator('#feedback-send');
	const status = page.locator('#feedback-status');
	const wait = 'Feedback could not be sent. Try again in a moment.';
	await message.fill('The map did not open.');
	await send.click();
	await expect(status).toHaveText(wait);
	await message.fill('The map did not open on my phone.');
	assert.equal(await status.innerText(), wait, 'the wait still shows after an edit');
	assert.equal(await send.isDisabled(), true, 'the send key still waits after an edit');
	await expect(send).toBeEnabled({ timeout: 15_000 });
	assert.equal(await message.inputValue(), 'The map did not open on my phone.');
	await send.click();
	await expect(status).toHaveText('Thanks. Your feedback was sent.');
	assert.deepEqual(sent.map((body) => body.message), ['The map did not open.', 'The map did not open on my phone.']);
	assert.notEqual(sent[0].submission_id, sent[1].submission_id, 'edited words are a new report');
});
