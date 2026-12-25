import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { pageMap } from './page-room-fixture.mjs';
import { startStaticServer } from './static-test-server.mjs';

// Dogfood, 2026-12-24: on a phone, a page room's ending kept the learner's own answer at the top, so "Open your map" sat
// behind the answer box. Failure case: the learner has to scroll to find the way on.
const userId = 'page-room-ending-test';
const answer = 'Water crosses the membrane both ways all the time. On the side with more salt dissolved in it, the salt particles cling to some of the water, so fewer water molecules are free to cross back from that side. So that side gets more water than it sends back, and the water ends up moving toward it. Nothing pumps it. The same thing makes a salted cucumber leave a pool of water on the plate, and salted meat keeps because bacteria on it dry out.';
const ending = 'That was the last written question. I\'m still here. Ask me about this room. Your replies here won\'t be graded.';
const feedback = 'That holds. Fewer water molecules are free to cross back, which is the idea in the line on your page.';

/** The app on a phone, on a chat that just ended its room, with the map's answer held until `release`. */
async function openEnding(t, { kind, map = pageMap(), reply = feedback }) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	browser = await chromium.launch();
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: 'reduce', serviceWorkers: 'block' });
	let release;
	const held = new Promise((done) => { release = done; });
	const at = new Date(Date.now() + 24 * 3_600_000).toISOString();
	const say = (role, text) => ({ role, display: 'visible', submissionId: 's1', parts: [{ type: 'text', text, state: 'done' }] });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== server.origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map') {
			await held;
			const view = mapView(map, []);
			const rooms = view.rooms.map((room, index) => index ? { ...room, here: false } : { ...room, here: true, nextCheckAt: at });
			return route.fulfill({ json: { map: { ...view, id, rooms } } });
		}
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: 's1', outcome: 'completed' }],
			messages: [say('user', answer), say('assistant', `${reply}\n\n${ending}`)] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(server.origin);
	await page.getByText('That was the last written question.').waitFor();
	release();
	await page.locator('#room-done-map').waitFor({ state: 'attached' });
	await page.waitForTimeout(400);
	return page.evaluate(() => {
		const box = (selector) => document.querySelector(selector).getBoundingClientRect();
		const view = box('.active-scroll');
		return { view: { top: view.top, bottom: view.bottom }, key: box('#room-done-map').bottom,
			reply: box('#active-turn > .turn.assistant').top, scrolled: document.querySelector('.active-scroll').scrollTop };
	});
}

for (const kind of ['guest', 'registered']) {
	test(`the ending of a page room shows the map key without scrolling (${kind})`, async (t) => {
		const at = await openEnding(t, { kind });
		assert.ok(at.key <= at.view.bottom, `the key ends at ${at.key}, the view at ${at.view.bottom}`);
		assert.ok(at.reply >= at.view.top, 'the reply is read from its start');
	});
}

test('a reply longer than the view keeps its first line in view', async (t) => {
	const at = await openEnding(t, { kind: 'guest', reply: Array(6).fill(answer).join('\n\n') });
	assert.ok(at.reply >= at.view.top, `the reply starts at ${at.reply}, the view at ${at.view.top}`);
	assert.ok(at.reply - at.view.top < 60, 'and it starts at the top of the view');
});

test('the ending of any other room lands on the learner\'s answer, as it always has', async (t) => {
	const at = await openEnding(t, { kind: 'guest', map: curatedFor('recursion').map });
	assert.equal(at.scrolled, 0);
});
