import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedById } from '../src/learning/curated-maps.ts';
import { listingOf, mapView } from '../src/learning/skill-map-view.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { mountOpeningRoute } from '../src/server/opening-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The map page and Home's next step in a real browser with the server's routes scripted, shared by map-page.test.mjs and slow-room.test.mjs.
export const expect = baseExpect.configure({ timeout: 15_000 });
export const userId = 'map-page-test';
export const home = `${userId}:curated-recursion`;
export const recursion = curatedById('recursion');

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
	const view = () => shape({ ...mapView(source.map, due?.checks ?? []), id: home, title: saved.title ?? 'Recursion' });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered', library } });
		if (url.pathname === appConfig.mapsPath) {
			return route.fulfill({ json: { maps: saved.archived ? [] : [{ ...listingOf(view(), Date.now()), id: home, title: view().title,
				lastActiveAt: new Date().toISOString() }] } });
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
	// The map opens from its rail or strip beside the conversation: the drawer holds no Map since 2027-01-02.
	await page.locator('.map-rail, .map-strip').filter({ visible: true }).first().click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

/** Every room's words: from Your words in the map page's tools, since the drawer holds no Your words (2027-01-02). */
export async function openWords(page) {
	await openMap(page);
	await page.getByRole('button', { name: 'Manage map' }).click();
	await page.locator('#skill-map-journal').click();
	await expect(page.locator('#journal-dialog')).toBeVisible();
}

export async function placedRooms(t, rooms = ['base-case']) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const app = new Hono();
	const now = new Date();
	let clock = now;
	mountOpeningRoute(app, { store, now: () => clock });
	await store.saveMap(home, recursion.map);
	for (const [index, roomId] of rooms.entries()) {
		clock = new Date(now.getTime() - (48 + 24 * index) * 60 * 60 * 1000);
		await store.recordCheck(home, await gradePlacement(async () => '', { map: recursion.map, checks: await store.checks(home, [userId]), roomId,
			check: recursion.checks.get(roomId)[0], answer: '', at: clock.toISOString(), model: 'test' }));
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
