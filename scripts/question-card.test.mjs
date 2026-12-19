import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { startStaticServer } from './static-test-server.mjs';

// Home's question page as the paper map card, in a real browser with the server's routes scripted (as
// discovery.test.mjs, which is at its size limit). Failure cases: the question is not the card's title; a stone does
// not lift its room, or the sheet leaves focus behind; the card does not turn under its key or a finger, or stays
// tilted; a swipe also picks a room; the back loses what the learner wrote; Reduce Motion still moves the card.
const expect = baseExpect.configure({ timeout: 15_000 });

async function openApp(t, { reducedMotion = 'reduce' } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	browser = await chromium.launch();
	const { origin } = server;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, serviceWorkers: 'block' });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId: 'question-card-test', aliases: [], kind: 'registered', library: true } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ json: { library: curatedLibrary() } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') return route.fulfill({ json: { saved: true } });
		if (action === 'map') return route.fulfill({ json: { map: null } });
		if (action === 'events') return route.abort();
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

/** Press the card asked for: on a phone, deal through the deck until it is in front and at rest. */
async function openTopic(page, hook) {
	const card = page.locator('.discovery-cards > li[data-front] .discovery-card', { hasText: hook });
	await page.locator('.discovery-card:visible').first().waitFor();
	for (let flips = 0; flips < 5 && await card.count() === 0; flips += 1) {
		await page.getByRole('button', { name: 'Next card' }).click();
		await page.waitForTimeout(400);
	}
	await card.click();
}

test('the question page is the map card: a stone lifts its room, and the card turns to its back under a key or a finger', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openTopic(page, /How can a function solve a problem/);
	const card = page.locator('.question-card');
	const title = page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' });
	await expect(title).toBeFocused();
	assert.ok(await card.evaluate((element) => element.contains(document.getElementById('discovery-title'))), 'the question is the card\'s title');
	// The page's keys are in reach on a phone with no scrolling, each at least 44px to the finger.
	for (const name of ['All questions', 'About', 'Find where I stand', 'Start at the beginning']) {
		const key = page.getByRole('button', { name, exact: true });
		await expect(key).toBeInViewport({ ratio: 1 });
		assert.ok((await key.boundingBox()).height >= 44, `${name} is ${(await key.boundingBox()).height}px high`);
	}
	// The wordmark is its ink dot here, still Home's key, and the way back sits beside it, so the card starts at the top.
	await expect(page.locator('#home-trigger')).toBeVisible();
	await expect(page.locator('#home-trigger .brand-name')).toBeHidden();
	assert.ok((await card.boundingBox()).y < 90, 'the card starts under the header');

	// A stone lifts its room's sheet off the card, with focus on the room's name.
	const stone = page.getByRole('button', { name: 'Infinite recursion', exact: true });
	await stone.click();
	const sheet = page.locator('.skill-map-sheet');
	await expect(sheet.getByRole('heading', { level: 3, name: 'Infinite recursion' })).toBeFocused();
	await expect(sheet).toContainText('Explain why a missing or unreachable base case crashes the program');
	await expect(sheet).toContainText('Room 4 of 7');
	// Once lifted the sheet lies flat on the card; Escape settles it back on its stone, and focus goes with it.
	await expect.poll(() => sheet.evaluate((element) => element.style.transform)).toBe('');
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(stone).toBeFocused();

	// The key turns the card over. It comes to rest flat, with its back up, and the title stays the page's heading.
	const atRest = () => card.evaluate((element) => element.style.transform === '' && !element.parentElement.style.getPropertyValue('--turn-lift'));
	await page.getByRole('button', { name: 'About', exact: true }).click();
	const use = page.getByRole('textbox', { name: 'Where will you use this?' });
	await expect(use).toBeVisible();
	await expect.poll(atRest).toBe(true);
	await expect(title).toBeVisible();
	await use.fill('A coding interview');

	// A finger turns it back: part way, the card is off the table and shows its edge; let go past half, it lands on the map.
	const box = await card.boundingBox();
	const y = box.y + box.height * 0.75;
	await page.mouse.move(box.x + 40, y);
	await page.mouse.down();
	for (let x = 0; x <= 120; x += 12) { await page.mouse.move(box.x + 40 + x, y); await page.waitForTimeout(16); }
	const held = await card.evaluate((element) => ({ transform: element.style.transform, lift: Number(element.parentElement.style.getPropertyValue('--turn-lift')),
		edge: element.parentElement.style.getPropertyValue('--turn-edge-left') + element.parentElement.style.getPropertyValue('--turn-edge-right') }));
	assert.match(held.transform, /rotateY\(/);
	assert.ok(held.lift > 0.3 && held.lift < 1, `the card is lifted ${held.lift}`);
	assert.match(held.edge, /[1-9]/, 'the card shows its edge');
	for (let x = 132; x <= 260; x += 16) { await page.mouse.move(box.x + 40 + x, y); await page.waitForTimeout(16); }
	await page.mouse.up();
	await expect(card.getByRole('list', { name: 'Rooms, goal first' })).toBeVisible();
	await expect.poll(atRest).toBe(true);
	// The swipe that turned the card picked no room.
	await expect(sheet).toHaveCount(0);
	// What the learner wrote on the back is kept through the turn.
	await page.getByRole('button', { name: 'About', exact: true }).click();
	await expect(use).toHaveValue('A coding interview');
});

test('with Reduce Motion the question card turns and its sheets lift at once, with nothing left moving', async (t) => {
	const page = await openApp(t);
	await openTopic(page, /Why can a positive test/);
	const card = page.locator('.question-card');
	await page.getByRole('button', { name: 'About', exact: true }).click();
	await expect(page.getByRole('textbox', { name: 'Where will you use this?' })).toBeVisible();
	assert.equal(await card.evaluate((element) => element.style.transform), '');
	await page.getByRole('button', { name: 'Map', exact: true }).click();
	await page.getByRole('button', { name: /^Judge new evidence, goal/ }).click();
	const sheet = page.locator('.skill-map-sheet');
	await expect(sheet).toContainText('Goal');
	assert.equal(await sheet.evaluate((element) => element.style.transform), '');
	await sheet.getByRole('button', { name: 'Map', exact: true }).click();
	await expect(sheet).toHaveCount(0);
});
