import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// Jon 2026-12-14, on Astra's map mockups: "i love those colors". The room the learner is in gets one colour wherever
// a map is drawn: the strip's pip, the rail, the map's node and name, the legend's Here, and the room's title, words
// and key when the page shows that room. Failure cases: the page has no here colour; the colour spreads to a room the
// learner is not in, or follows a room they only tapped; the key's words or the title lose contrast on it.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'map-here-colour-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');
// Base case is open and Recursive step is where the learner is (mapView's third argument, as skill-map-route.ts sends it).
const view = { ...mapView(recursion.map, [], 'recursive-step'), id: home, title: 'Recursion', course: 'Harvard CS50x' };

async function openApp(t, { viewport = { width: 390, height: 844 }, colorScheme = 'light' } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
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

/** A colour property of the page as the browser paints it (`rgb(…)`), or '' when the page does not set it. */
const paint = (page, name) => page.evaluate((name) => {
	if (!getComputedStyle(document.documentElement).getPropertyValue(name).trim()) return '';
	const probe = document.body.appendChild(document.createElement('i'));
	probe.style.color = `var(${name})`;
	const colour = getComputedStyle(probe).color;
	probe.remove();
	return colour;
}, name);

/** The here colour, checked to be its own colour: not the ink, and not teal (due and focus) or ochre (help). */
async function hereColour(page) {
	const here = await paint(page, '--here');
	assert.ok(here, 'the page has a here colour (--here)');
	for (const other of ['--ink', '--accent', '--tutor-help']) assert.notEqual(here, await paint(page, other), `the here colour is not ${other}`);
	return here;
}

/** WCAG contrast between two `rgb(…)` colours. */
function contrast(a, b) {
	const luminance = (rgb) => {
		const [r, g, b] = rgb.match(/\d+(\.\d+)?/g).slice(0, 3).map((part) => {
			const c = Number(part) / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * b;
	};
	const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
	return (light + 0.05) / (dark + 0.05);
}

const after = (locator) => locator.evaluate((node) => getComputedStyle(node, '::after').backgroundColor);

test('on a phone the strip and the map draw the room the learner is in in the here colour; other rooms stay ink', async (t) => {
	const page = await openApp(t);
	const here = await hereColour(page);
	const ink = await paint(page, '--ink');
	const pip = page.locator('.map-strip-pips > [data-here]');
	await expect(pip).toHaveCSS('border-top-color', here);
	assert.notEqual(await page.locator('.map-strip-pips > [data-room="open"]:not([data-here])').evaluate((node) => getComputedStyle(node).borderTopColor), here);

	await openMap(page);
	const room = page.locator('.skill-map-room[data-here]');
	await expect(room.locator('.skill-map-node')).toHaveCSS('border-top-color', here);
	assert.equal(await after(room.locator('.skill-map-node')), here, 'the bullseye\'s dot');
	await expect(room.locator('.skill-map-name')).toHaveCSS('color', here);
	await expect(room.locator('.skill-map-here')).toHaveText('You are here');
	await expect(room.locator('.skill-map-here')).toHaveCSS('color', here);
	await expect(page.locator('.skill-map-room[data-room="open"]:not([data-here]) .skill-map-node')).toHaveCSS('border-top-color', ink);
	await expect(page.locator('.skill-map-legend [data-here] .skill-map-node')).toHaveCSS('border-top-color', here);

	// The page opens on the room the learner is in: its title, its kicker and its key carry the colour.
	const details = page.locator('.skill-map-details');
	await expect(details.locator('h3')).toHaveText('Recursive step');
	await expect(details.locator('h3')).toHaveCSS('color', here);
	await expect(details.locator('.skill-map-kicker')).toHaveCSS('color', here);
	const key = page.locator('#skill-map-practice');
	await expect(key).toHaveCSS('background-color', here);
	const paper = await paint(page, '--paper');
	assert.ok(contrast(here, paper) >= 4.5, `the title reads on paper (${contrast(here, paper).toFixed(2)}:1)`);
	const label = await key.evaluate((node) => getComputedStyle(node).color);
	assert.ok(contrast(here, label) >= 4.5, `the key's words read on the colour (${contrast(here, label).toFixed(2)}:1)`);

	// The colour follows where the learner is, not what they tap: another room's page stays ink.
	await page.getByRole('button', { name: /^Base case/ }).click();
	await expect(details.locator('h3')).toHaveText('Base case');
	await expect(details.locator('h3')).toHaveCSS('color', ink);
	await expect(key).toHaveCSS('background-color', await paint(page, '--ink-face'));
});

test('in dark at desktop width the rail and the map use the dark here colour, and the key\'s words still read', async (t) => {
	const page = await openApp(t, { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' });
	const here = await hereColour(page);
	const paper = await paint(page, '--paper');
	assert.ok(contrast(here, paper) >= 4.5, `the here colour reads on dark paper (${contrast(here, paper).toFixed(2)}:1)`);
	const rail = page.locator('.map-rail-room[data-here]');
	await expect(rail.locator('.skill-map-node')).toHaveCSS('border-top-color', here);
	await expect(rail.locator('.map-rail-name')).toHaveCSS('color', here);
	await expect(page.locator('.map-rail-room[data-room="open"]:not([data-here]) .map-rail-name')).toHaveCSS('color', await paint(page, '--ink'));

	await openMap(page);
	await expect(page.locator('.skill-map-details h3')).toHaveCSS('color', here);
	const key = page.locator('#skill-map-practice');
	await expect(key).toHaveCSS('background-color', here);
	const label = await key.evaluate((node) => getComputedStyle(node).color);
	assert.ok(contrast(here, label) >= 4.5, `the key's words read on the colour (${contrast(here, label).toFixed(2)}:1)`);
});
