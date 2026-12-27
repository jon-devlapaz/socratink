import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor, curatedLibrary } from '../src/learning/curated-maps.ts';
import { listingOf, mapView } from '../src/learning/skill-map-view.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The map page and Home's desk in a real browser with the server's routes scripted, shared by map-page.test.mjs and slow-room.test.mjs.
export const expect = baseExpect.configure({ timeout: 15_000 });
export const userId = 'map-page-test';
export const home = `${userId}:curated-recursion`;
export const recursion = curatedFor('recursion');

export async function openApp(t, { viewport = { width: 390, height: 844 }, due, title, source = recursion, shape = (view) => view, library = false, colorScheme = 'light' } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport, colorScheme, reducedMotion: 'reduce', serviceWorkers: 'block' });
	const saved = { title, archived: false };
	const patches = [];
	const posts = [];
	const linked = new Map();
	let libraryAsks = 0;
	// As the map route sends a library map: its course, and the Home card's field and question.
	const view = () => shape({ ...mapView(source.map, due?.checks ?? []), id: home, title: saved.title ?? 'Recursion', course: 'Harvard CS50x',
		field: source.field, hook: source.hook });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered', library } });
		// Home asks first, and is answered at once. The shelf asks again, apart from the learner's maps, and its cards come half
		// a second later here: a test that measures them without waiting then fails every time, not once in many runs (#558, #670).
		if (library && url.pathname === appConfig.libraryPath && libraryAsks++) {
			await new Promise((done) => setTimeout(done, 500));
			return route.fulfill({ json: { library: curatedLibrary() } }).catch(() => undefined);
		}
		if (url.pathname === appConfig.libraryPath) return library ? route.fulfill({ json: { library: curatedLibrary() } }) : route.fulfill({ status: 404, json: {} });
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

export async function openMap(page) {
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

export async function placedRooms(t, rooms = ['base-case']) {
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
		// The learner then studied the room that day: a spaced check comes back to a room they studied, never one only placed in.
		const earlier = `${userId}:earlier-${roomId}`;
		await store.linkMap(earlier, home, roomId);
		const placed = (await store.checks(home, [userId])).find((check) => check.roomId === roomId);
		await store.recordCheck(earlier, { ...placed, kind: 'recall', submissionId: 'answer-1', callId: 'grade-1', turn: 0 });
	}
	clock = now;
	const checks = await store.mapChecks(home, [userId]);
	return { app, store, checks };
}
