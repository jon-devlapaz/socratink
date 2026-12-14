import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { listingOf, mapView } from '../src/learning/skill-map-view.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The map page and "Your maps" in a real browser, with the server's routes scripted (map consolidation,
// 2026-12-11: "The maps and the views of the maps need to be consolidated", founder). Failure cases: a cover
// on the shelf opens a second, smaller map page instead of the map; the map page cannot rename or archive its
// map; Escape in the name field closes the page; Archive cannot be taken back; Practice on a map with no
// answers yet puts words in the composer in the learner's name instead of opening on the room.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'map-page-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');

async function openApp(t, { viewport = { width: 390, height: 844 }, due } = {}) {
	const server = await createServer({
		configFile: fileURLToPath(new URL('../vite.config.ui.ts', import.meta.url)),
		envDir: false,
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
	const saved = { title: undefined, archived: false };
	const patches = [];
	const posts = [];
	const linked = new Map();
	const view = () => ({ ...mapView(recursion.map, due?.checks ?? []), id: home, title: saved.title ?? 'Recursion', course: 'Harvard CS50x' });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) {
			return route.fulfill({ json: { maps: saved.archived ? [] : [{ ...listingOf(view(), Date.now()), id: home, title: view().title,
				lastActiveAt: new Date().toISOString(), library: 'recursion' }] } });
		}
		if (url.pathname.startsWith(`${appConfig.mapsPath}/`)) {
			const body = request.postDataJSON();
			patches.push({ id: decodeURIComponent(url.pathname.slice(appConfig.mapsPath.length + 1)), body });
			if (body.title !== undefined) saved.title = body.title || undefined;
			if (body.archived !== undefined) saved.archived = body.archived;
			return route.fulfill({ json: { saved: true } });
		}
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') {
			const body = request.postDataJSON();
			posts.push({ id, action, body });
			if (action === 'map/link') {
				// The scripted map above always serves the curated home, even for the current conversation.
				if (due) await due.store.linkMap(id, home, body.roomId);
				else linked.set(id, body.roomId);
			}
			return route.fulfill({ json: { linked: true } });
		}
		if (action === 'map') return route.fulfill({ json: { map: view() } });
		// The server's opening for a begun room (room-start.ts).
		if (action === 'opening') {
			if (due) {
				const response = await due.app.request(`/${encodeURIComponent(id)}/opening`);
				return route.fulfill({ status: response.status, json: await response.json() });
			}
			const room = recursion.map.rooms.find((entry) => entry.id === linked.get(id));
			if (!room) return route.fulfill({ status: 404, json: {} });
			return route.fulfill({ json: { opening: { roomTitle: room.title, canDo: room.canDo, move: 'finish',
				lesson: recursion.lessons.get(room.id), question: recursion.checks.get(room.id)[1].prompt } } });
		}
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
	return { page, patches, posts, view };
}

async function openMap(page) {
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

test('the map page renames and archives its own map, and Archive can be taken back', async (t) => {
	const { page, patches } = await openApp(t);
	await openMap(page);
	await expect(page.locator('#skill-map-dialog h2')).toHaveText('Recursion');
	const manage = page.getByRole('button', { name: 'Manage map' });
	await expect(manage).toHaveAttribute('aria-expanded', 'false');
	await manage.click();
	await expect(manage).toHaveAttribute('aria-expanded', 'true');

	// Escape leaves the name as it was and keeps the page open.
	await page.getByRole('button', { name: 'Rename' }).click();
	const name = page.getByRole('textbox', { name: 'Name' });
	await expect(name).toBeFocused();
	await expect(name).toHaveValue('Recursion');
	// The field takes the place of the two keys, so the map below does not move.
	await expect(page.locator('label[for="skill-map-name"]')).toHaveClass(/sr-only/);
	await name.press('Escape');
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Rename' })).toBeFocused();
	assert.deepEqual(patches, []);

	await page.getByRole('button', { name: 'Rename' }).click();
	await name.fill('Recursion for my exam');
	await page.getByRole('button', { name: 'Save' }).click();
	const news = page.locator('#skill-map-news');
	await expect(news).toHaveText('Name saved.');
	await expect(page.locator('#skill-map-dialog h2')).toHaveText('Recursion for my exam');

	await page.getByRole('button', { name: 'Archive' }).click();
	await expect(news).toHaveText('Recursion for my exam moved to Archived. Your answers are kept.');
	// Focus goes to the next thing to press, not to the page: Undo, then back to the map's tools.
	await expect(page.getByRole('button', { name: 'Undo' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(news).toHaveText('Recursion for my exam is back on your shelf.');
	await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);
	await expect(manage).toBeFocused();
	assert.deepEqual(patches, [
		{ id: home, body: { title: 'Recursion for my exam' } },
		{ id: home, body: { archived: true } },
		{ id: home, body: { archived: false } }]);
});

test('a cover on the shelf opens the map page itself, with no smaller page in between', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1280, height: 900 } });
	await openMap(page);
	// The map title opens the switcher; its last line goes to the whole shelf.
	await page.locator('#skill-map-switch').click();
	await page.getByRole('button', { name: 'Your maps' }).click();
	await expect(page.locator('#maps-dialog')).toBeVisible();
	await page.locator('.maps-book', { hasText: 'Recursion' }).click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
	await expect(page.locator('#skill-map-dialog h2')).toHaveText('Recursion');
	await expect(page.locator('#maps-dialog')).toHaveCount(0);
	await expect(page.locator('.maps-closeup')).toHaveCount(0);
});

test('Practice on a map with no answers yet opens on the room, with nothing in the learner\'s name', async (t) => {
	const { page, posts } = await openApp(t);
	await openMap(page);
	await page.locator('#skill-map-practice').click();
	await expect(page.locator('#skill-map-dialog')).toHaveCount(0);
	const link = posts.find((post) => post.action === 'map/link');
	assert.equal(link.body.roomId, recursion.map.rooms[0].id, 'the map opens on its first room');
	await expect(page.getByRole('region', { name: `Room: ${recursion.map.rooms[0].title}` })).toBeVisible();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get(recursion.map.rooms[0].id)[1].prompt);
	await expect(page.locator('#message')).toHaveValue('');
	assert.equal(posts.filter((post) => post.action === '').length, 0, 'no message is sent for the learner');
});

// Sal Khan lens review, 2026-12-11 ("Is it the best possible version?", founder): on a phone the map opened on its
// drawing and the room's Practice key sat a scroll below it, under the map's Rename and Archive. The next step
// comes first now: the room and its key above the drawing, and the map's own tools at the foot of the page.
test('on a phone the map page opens on the next step, with the map\'s tools at the foot', async (t) => {
	const { page } = await openApp(t);
	await openMap(page);
	const practice = page.locator('#skill-map-practice');
	await expect(practice).toBeVisible();
	const box = await practice.boundingBox();
	assert.ok(box && box.y + box.height <= 844, `Practice shows without a scroll (bottom at ${box && box.y + box.height})`);
	const order = await page.locator('#skill-map-dialog').evaluate((dialog) => {
		const at = (selector) => [...dialog.querySelectorAll('*')].indexOf(dialog.querySelector(selector));
		return { details: at('.skill-map-details'), graph: at('.skill-map-graph'), tools: at('#skill-map-tools') };
	});
	assert.ok(order.details < order.graph, 'the room and its key come before the drawing');
	assert.ok(order.graph < order.tools, 'Manage map comes after the drawing');

	// A room tapped in the drawing shows its details where the learner can read them.
	await page.getByRole('button', { name: /^Write a recursion, goal/ }).click();
	await expect(page.locator('.skill-map-details h3')).toHaveText('Write a recursion');
	await expect(page.locator('.skill-map-details h3')).toBeInViewport();
});

async function placedRooms(t, rooms = ['base-case']) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const app = new Hono();
	const now = new Date();
	let clock = now;
	mountPlacementRoute(app, { store, now: () => clock, modelFor: async () => ({ model: 'test', complete: async () => '' }) });
	for (const [index, roomId] of rooms.entries()) {
		clock = new Date(now.getTime() - (48 + 24 * index) * 60 * 60 * 1000);
		const placement = await app.request(`/${encodeURIComponent(home)}/placement`, {
			method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ roomId, dontKnow: true }),
		});
		assert.equal(placement.status, 200);
	}
	clock = now;
	const checks = await store.mapChecks(home, [userId]);
	return { app, store, checks };
}

test('on a phone, Check this room opens on the room\'s question with an empty draft', async (t) => {
	const { page, posts } = await openApp(t, { due: await placedRooms(t) });
	await openMap(page);
	await page.getByRole('button', { name: 'Check this room', exact: true }).click();
	await expect(page.locator('#skill-map-dialog')).toHaveCount(0);
	const room = page.getByRole('region', { name: 'Room: Base case', exact: true });
	await expect(room).toHaveAttribute('aria-busy', 'false');
	await expect(room.locator('.room-opening-question')).toBeVisible();
	assert.equal(posts.find((post) => post.action === 'map/link')?.body.roomId, 'base-case');
	await expect(page.locator('.room-opening-question')).toHaveText(/^Can you .+\?$/u);
	await expect(page.locator('.room-opening-hint')).toHaveText('Answer from memory, without help.');
	await expect(page.locator('.room-opening-lesson, .room-opening-goal')).toHaveCount(0);
	const draft = page.locator('#message');
	await expect(draft).toHaveValue('');
	await expect(draft).toHaveAttribute('placeholder', 'Answer from memory');
	await draft.fill('It stops at the base case.');
	await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeEnabled();
	assert.equal(posts.filter((post) => post.action === '').length, 0, 'no message is sent for the learner');
});

async function openShelf(page) {
	await page.locator('#skill-map-switch').click();
	await page.getByRole('button', { name: 'Your maps' }).click();
}

test('the offered check opens the oldest due room and waits for consent before linking it', async (t) => {
	const { page, posts } = await openApp(t, { due: await placedRooms(t, ['base-case', 'recursive-step']) });
	await openMap(page);
	await openShelf(page);
	await page.getByRole('button', { name: 'Check Recursive step' }).click();
	const heading = page.locator('.skill-map-details h3');
	await expect(heading).toHaveText('Recursive step');
	assert.deepEqual(posts, []);
	await page.getByRole('button', { name: 'Check this room' }).click();
	await expect(page.locator('#skill-map-dialog')).toHaveCount(0);
	assert.deepEqual(posts.find((post) => post.action === 'map/link')?.body, { from: home, roomId: 'recursive-step' });
	await expect(page.getByRole('region', { name: 'Room: Recursive step' })).toHaveAttribute('aria-busy', 'false');
	await expect(page.locator('.room-opening-question')).toHaveText(/^Can you .+\?$/u);
	await expect(page.locator('#message')).toHaveValue('');
	assert.equal(posts.filter((post) => post.action === '').length, 0);
});

test('the offered check survives a failed map read but not a normal cover open', async (t) => {
	const { page, posts } = await openApp(t, { due: await placedRooms(t, ['base-case', 'recursive-step']) });
	await openMap(page);
	await openShelf(page);
	await page.route(`**/${encodeURIComponent(home)}/map`, (route) => route.abort('internetdisconnected'), { times: 1 });
	await page.locator('#maps-ready button').click();
	await expect(page.locator('#skill-map-summary')).toContainText('could not load');
	await page.locator('.skill-map-retry').click();
	const heading = page.locator('.skill-map-details h3');
	await expect(heading).toHaveText('Recursive step');
	await openShelf(page);
	await page.locator('.maps-book').click();
	await expect(heading).toHaveText('Base case');
	assert.deepEqual(posts, []);
});

test('switching maps drops the offered check even when both maps use the same room IDs', async (t) => {
	const { page, view, posts } = await openApp(t, { due: await placedRooms(t, ['base-case', 'recursive-step']) });
	await openMap(page);
	await openShelf(page);
	await page.locator('#maps-ready button').click();
	const heading = page.locator('.skill-map-details h3');
	await expect(heading).toHaveText('Recursive step');

	const other = { ...view(), id: `${userId}:other`, title: 'Other map' };
	const listing = { ...listingOf(other, Date.now()), id: other.id, title: other.title, lastActiveAt: new Date().toISOString() };
	await page.route(`**${appConfig.mapsPath}`, (route) => route.fulfill({ json: { maps: [listing] } }));
	await page.route(`**/${encodeURIComponent(other.id)}/map`, (route) => route.fulfill({ json: { map: other } }));
	await page.locator('#skill-map-switch').click();
	await page.locator('.skill-map-switch-map').click();
	await expect(page.locator('#skill-map-switch')).toHaveText(other.title);
	await expect(heading).toHaveText('Base case');
	assert.deepEqual(posts, []);
});
