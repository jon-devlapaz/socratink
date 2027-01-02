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

// The menu's orbs in a real browser. Since 2027-01-02 the drawer holds History and Feedback only (Jon: strip
// Socratink to its core). Keyboard focus on an orb once drew an ink underline where a key draws its teal ring
// (DESIGN.md: keys get the teal line, words get underlines). Failure cases: the two orbs wrap, even at 320px; an
// orb gets under 44px or its label overflows; a map here brings an orb back; focus on an orb is not the 2px teal
// ring around its face, or still draws the underline.
const userId = 'menu-orbs-test';
const view = { ...mapView(curatedById('recursion').map, []), id: `${userId}:curated-recursion`, title: 'Recursion' };

/** A conversation with one finished exchange; with `map`, it has a map. With `feedback`,
 * the build has a feedback token, as a deployment with Modem does, so the menu adds Feedback. */
async function openApp(t, { map = true, feedback = false } = {}) {
	// CI builds with a feedback token of its own, so a build without Feedback must clear it, then put it back.
	const inherited = process.env.VITE_MODEM_FEEDBACK_TOKEN;
	if (feedback) process.env.VITE_MODEM_FEEDBACK_TOKEN = 'menu-orbs-test';
	else delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)), cacheDir: new URL('../.cache/vite-menu-orbs', import.meta.url).pathname,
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
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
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

async function openMenu(page) {
	await page.locator('#menu-trigger').click();
	await page.locator('#menu-dialog:not([data-preview])').waitFor();
	await page.evaluate(() => document.activeElement?.blur());
}

async function closeMenu(page) {
	await page.keyboard.press('Escape');
	await page.locator('#menu-dialog').waitFor({ state: 'detached' });
}

/** Each orb's round face and label, grouped into rows by the face's top edge. */
function orbRows(page) {
	return page.evaluate(() => {
		const rows = [];
		for (const orb of document.querySelectorAll('#menu-dialog .menu-orbs > :is(a, button)')) {
			const face = orb.querySelector('svg').getBoundingClientRect();
			const box = orb.getBoundingClientRect();
			const entry = { name: orb.textContent.trim(), left: face.left, right: face.right, width: box.width, height: box.height,
				overflows: orb.scrollWidth > orb.clientWidth + 1 };
			const row = rows.find((each) => Math.abs(each.top - face.top) < 2);
			if (row) row.orbs.push(entry);
			else rows.push({ top: face.top, orbs: [entry] });
		}
		return rows.map((row) => row.orbs);
	});
}

const gapsOf = (row) => row.slice(1).map((orb, index) => orb.left - row[index].right);

test('History and Feedback share one evenly spaced row at every width, 320px too', async (t) => {
	const page = await openApp(t, { feedback: true });
	for (const width of [320, 360, 390, 430, 1440]) {
		await page.setViewportSize({ width, height: 844 });
		await openMenu(page);
		const rows = await orbRows(page);
		assert.deepEqual(rows.map((row) => row.map((orb) => orb.name)), [['History', 'Feedback']], `one row at ${width}px`);
		assert.ok(gapsOf(rows[0])[0] >= 8, `the faces keep apart at ${width}px`);
		for (const orb of rows[0]) {
			assert.ok(orb.width >= 44 && orb.height >= 44, `${orb.name} keeps a 44px target at ${width}px`);
			assert.equal(orb.overflows, false, `${orb.name}'s label stays inside its orb at ${width}px`);
		}
		await closeMenu(page);
	}
});

test('a build without Feedback shows History alone, even with a map here', async (t) => {
	const page = await openApp(t);
	await openMenu(page);
	assert.deepEqual((await orbRows(page)).map((row) => row.map((orb) => orb.name)), [['History']]);
});

test('the feedback fields show focus', async (t) => {
	const page = await openApp(t, { feedback: true });
	await openMenu(page);
	await page.locator('#feedback-trigger').click();
	await page.locator('#feedback-form').waitFor();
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
	await openMenu(page);
	await page.locator('#feedback-trigger').click();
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

test('keyboard focus on an orb is the 2px teal ring around its face, not an underline', async (t) => {
	const page = await openApp(t, { feedback: true });
	await page.locator('#menu-trigger').focus();
	await page.keyboard.press('Enter');
	await page.locator('#menu-dialog:not([data-preview])').waitFor();
	for (const step of ['opened', 'Tab']) {
		if (step === 'Tab') await page.keyboard.press('Tab');
		const cue = await page.evaluate(() => {
			const orb = document.activeElement;
			const face = getComputedStyle(orb.querySelector('svg'));
			const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
			const probe = document.createElement('i');
			probe.style.color = accent;
			document.body.append(probe);
			const teal = getComputedStyle(probe).color;
			probe.remove();
			return { name: orb.textContent.trim(), visible: orb.matches(':focus-visible'), style: face.outlineStyle, width: face.outlineWidth,
				color: face.outlineColor, teal, underline: getComputedStyle(orb, '::after').content };
		});
		assert.equal(cue.visible, true, `${cue.name} holds keyboard focus`);
		assert.deepEqual({ style: cue.style, width: cue.width, color: cue.color }, { style: 'solid', width: '2px', color: cue.teal }, `${cue.name}'s face gets the teal ring`);
		assert.ok(['none', 'normal'].includes(cue.underline), `${cue.name} draws no underline (::after content ${cue.underline})`);
	}
});
