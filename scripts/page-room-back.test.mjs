import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { pageMap } from './page-room-fixture.mjs';
import { startStaticServer } from './static-test-server.mjs';

// The page room's question waits in the chat the learner is already in. Failure case: "Study this room" on its map
// reloaded that same chat and reset the learner's other tabs. It should only close the map.
const userId = 'page-room-back-test';
const question = 'What pushes the water in?';

/** The app on a chat with this map, one room unless said, whose link route answers with the conversation `resumed(current)` names. */
async function openMap(t, resumed, map = pageMap()) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	browser = await chromium.launch();
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== server.origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map') return route.fulfill({ json: { map: { ...mapView(map, []), id } } });
		if (rest.join('/') === 'map/link') return route.fulfill({ json: { resume: resumed(route.request().postDataJSON().from), opening: true } });
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: 's1', outcome: 'completed' }], messages: [
			{ role: 'user', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: 'Water goes in.', state: 'done' }] },
			{ role: 'assistant', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: question, state: 'done' }] },
		] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(server.origin);
	await page.locator('.map-strip').click();
	await page.locator('#skill-map-practice').waitFor();
	await page.evaluate(() => { window.sameLoad = true; });
	const stored = () => page.evaluate(([chat, reset]) => [localStorage.getItem(chat), localStorage.getItem(reset)],
		[appConfig.chatConversationStorageKey, appConfig.chatConversationResetKey]);
	return { page, stored };
}

test('going back to the chat already open closes the map, with no reload and no reset of other tabs', async (t) => {
	const { page, stored } = await openMap(t, (current) => current);
	const [before] = await stored();
	await page.locator('#skill-map-practice').click();
	await page.locator('#skill-map-practice').waitFor({ state: 'detached' });
	await page.getByText(question).waitFor();
	assert.equal(await page.evaluate(() => window.sameLoad), true, 'the page did not reload');
	assert.deepEqual(await stored(), [before, null], 'the chat is the same and no other tab is told to switch');
});

test('going back to another chat still switches to it', async (t) => {
	const other = `${userId}:other`;
	const { page, stored } = await openMap(t, () => other);
	await page.locator('#skill-map-practice').click();
	await page.waitForFunction(() => !window.sameLoad);
	await page.getByText(question).waitFor();
	assert.deepEqual(await stored(), [other, other]);
	assert.equal(await page.evaluate(() => document.activeElement.id), 'conversation-title', 'focus goes to the heading of the chat the learner opened');
});

test('a map of more rooms opens its room again as it always has', async (t) => {
	const { page, stored } = await openMap(t, (current) => current, curatedById('recursion').map);
	const [before] = await stored();
	await page.locator('#skill-map-practice').click();
	await page.waitForFunction(() => !window.sameLoad);
	await page.getByText(question).waitFor();
	assert.deepEqual(await stored(), [before, before]);
});
