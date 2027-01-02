import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { recordCheck } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// Jon 2026-12-14, on Astra's map mockups: "i love those colors", then "how could we utilize all of them". Each colour
// names one place wherever a map is drawn, like pins on a map: cobalt the room the learner is in, moss a room they have
// cleared, oxblood the goal. Failure cases: a colour is missing or doubles as ink, teal (due) or ochre (help); a colour
// spreads to a room it does not name, or follows a room the learner only tapped; words lose contrast on paper or on a key.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'map-colours-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedById('recursion');
const named = (view) => ({ ...view, id: home, title: 'Recursion', course: 'Harvard CS50x' });
// Base case is open and Recursive step is where the learner is (mapView's third argument, as skill-map-route.ts sends it).
const fresh = named(mapView(recursion.map, [], 'recursive-step'));

/** Base case cleared: four counting answers over a day and a half, as skill-map-view.test.mjs clears a room. They end a
 * minute ago, so its next check is weeks away and it never shows as due. */
function clearedBaseCase() {
	const checks = [];
	[{}, { kind: 'apply', unprompted: false }, { kind: 'explain' }, { kind: 'predict' }].forEach((fields, turn) => {
		const at = new Date(Date.now() - (3 - turn) * 12 * 3_600_000 - 60_000).toISOString();
		const result = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', roomId: 'base-case', ...fields },
			{ map: recursion.map, checks, reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn, at });
		assert.equal(result.ok, true, JSON.stringify(result.problems));
		checks.push(result.value);
	});
	return checks;
}

// Base case cleared, Recursive step where the learner is, and the goal (Write a recursion) still in fog but named.
const owned = named(mapView(recursion.map, clearedBaseCase(), 'recursive-step'));

async function openApp(t, { viewport = { width: 390, height: 844 }, colorScheme = 'light', view = fresh } = {}) {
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
	// The map opens from its rail or strip beside the conversation: the drawer holds no Map since 2027-01-02.
	await page.locator('.map-rail, .map-strip').filter({ visible: true }).first().click();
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

/** One of the map's colours, checked to be its own: not the ink, teal (due and focus), ochre (help), or `others`. */
async function ownColour(page, name, others = []) {
	const colour = await paint(page, name);
	assert.ok(colour, `the page has a colour ${name}`);
	for (const other of ['--ink', '--accent', '--tutor-help']) assert.notEqual(colour, await paint(page, other), `${name} is not ${other}`);
	for (const other of others) assert.notEqual(colour, other, `${name} is not another map colour`);
	return colour;
}

const hereColour = (page) => ownColour(page, '--here');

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

	// The page opens on the drawing with the room the learner is in on its key: the key's "You are here" and the key
	// carry the colour. Turned to that room's back (map page redesign, 2026-12-17), its title and the band's state do.
	await expect(page.locator('.skill-map-bar-state')).toHaveText('You are here');
	await expect(page.locator('.skill-map-bar-state')).toHaveCSS('color', here);
	const key = page.locator('#skill-map-practice');
	await room.locator('button').click();
	const details = page.locator('.skill-map-details');
	await expect(details.locator('h3')).toHaveText('Recursive step');
	await expect(details.locator('h3')).toHaveCSS('color', here);
	await expect(page.locator('.skill-map-card .skill-map-kicker')).toHaveText('You are here');
	await expect(page.locator('.skill-map-card .skill-map-kicker')).toHaveCSS('color', here);
	await expect(key).toHaveCSS('background-color', here);
	const paper = await paint(page, '--paper');
	assert.ok(contrast(here, paper) >= 4.5, `the title reads on paper (${contrast(here, paper).toFixed(2)}:1)`);
	const label = await key.evaluate((node) => getComputedStyle(node).color);
	assert.ok(contrast(here, label) >= 4.5, `the key's words read on the colour (${contrast(here, label).toFixed(2)}:1)`);

	// The colour follows where the learner is, not what they tap: another room's page stays ink.
	await page.locator('#skill-map-face').click();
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
	const key = page.locator('#skill-map-practice');
	await page.locator('.skill-map-room[data-here] button').click();
	await expect(page.locator('.skill-map-details h3')).toHaveCSS('color', here);
	await expect(key).toHaveCSS('background-color', here);
	const label = await key.evaluate((node) => getComputedStyle(node).color);
	assert.ok(contrast(here, label) >= 4.5, `the key's words read on the colour (${contrast(here, label).toFixed(2)}:1)`);
});

test('on a phone a cleared room is moss and the goal is oxblood, on the strip and the map; where the learner is stays cobalt', async (t) => {
	const page = await openApp(t, { view: owned });
	const here = await hereColour(page);
	const cleared = await ownColour(page, '--cleared', [here]);
	const goal = await ownColour(page, '--goal', [here, cleared]);
	const ink = await paint(page, '--ink');
	const paper = await paint(page, '--paper');
	for (const [name, colour] of [['moss', cleared], ['oxblood', goal]]) {
		assert.ok(contrast(colour, paper) >= 4.5, `${name} reads on paper (${contrast(colour, paper).toFixed(2)}:1)`);
	}
	await expect(page.locator('.map-strip-pips > [data-room="cleared"]')).toHaveCSS('background-color', cleared);
	await expect(page.locator('.map-strip-pips > [data-goal]')).toHaveCSS('border-top-color', goal);
	await expect(page.locator('.map-strip-pips > [data-here]')).toHaveCSS('border-top-color', here);

	await openMap(page);
	// A cleared room: a moss stone with its check. Its name stays ink, as many rooms clear and the names must stay quiet.
	const base = page.locator('.skill-map-room[data-room="cleared"]');
	await expect(base.locator('.skill-map-node')).toHaveCSS('background-color', cleared);
	await expect(base.locator('.skill-map-name')).toHaveCSS('color', ink);
	// The goal: an oxblood ring and name, and the word Goal under it, as "You are here" sits under the learner's room.
	const top = page.locator('.skill-map-room[data-goal]');
	await expect(top.locator('.skill-map-node')).toHaveCSS('border-top-color', goal);
	await expect(top.locator('.skill-map-name')).toHaveCSS('color', goal);
	await expect(top.locator('.skill-map-here')).toHaveText('Goal');
	await expect(top.locator('.skill-map-here')).toHaveCSS('color', goal);
	await expect(page.locator('.skill-map-room[data-here] .skill-map-node')).toHaveCSS('border-top-color', here);
	await expect(page.locator('.skill-map-room[data-room="later"]:not([data-goal]) .skill-map-name').first()).not.toHaveCSS('color', goal);

	// A room's back says what the room is in its colour: Cleared in moss on its band, the goal's title in oxblood.
	const details = page.locator('.skill-map-details');
	await page.getByRole('button', { name: /^Base case/ }).click();
	await expect(page.locator('.skill-map-card .skill-map-kicker')).toHaveText('Cleared');
	await expect(page.locator('.skill-map-card .skill-map-kicker')).toHaveCSS('color', cleared);
	await expect(details.locator('h3')).toHaveCSS('color', ink);
	await page.locator('#skill-map-face').click();
	await page.getByRole('button', { name: /^Write a recursion/ }).click();
	await expect(details.locator('h3')).toHaveText('Write a recursion');
	await expect(details.locator('h3')).toHaveCSS('color', goal);
});

test('in dark at desktop width the rail draws a cleared room in moss and the goal in oxblood, and both read', async (t) => {
	const page = await openApp(t, { viewport: { width: 1440, height: 900 }, colorScheme: 'dark', view: owned });
	const here = await hereColour(page);
	const cleared = await ownColour(page, '--cleared', [here]);
	const goal = await ownColour(page, '--goal', [here, cleared]);
	const paper = await paint(page, '--paper');
	for (const [name, colour] of [['moss', cleared], ['oxblood', goal]]) {
		assert.ok(contrast(colour, paper) >= 4.5, `${name} reads on dark paper (${contrast(colour, paper).toFixed(2)}:1)`);
	}
	await expect(page.locator('.map-rail-room[data-room="cleared"] .skill-map-node')).toHaveCSS('background-color', cleared);
	await expect(page.locator('.map-rail-room[data-goal] .skill-map-node')).toHaveCSS('border-top-color', goal);
	await expect(page.locator('.map-rail-room[data-here] .skill-map-node')).toHaveCSS('border-top-color', here);

	await openMap(page);
	await expect(page.locator('.skill-map-room[data-room="cleared"] .skill-map-node')).toHaveCSS('background-color', cleared);
	await expect(page.locator('.skill-map-room[data-goal] .skill-map-name')).toHaveCSS('color', goal);
});
