import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { guestTurnLimit, guestTurnsHeader } from '../src/config/guest-turns.ts';
import { curatedFor, curatedLibrary } from '../src/learning/curated-maps.ts';
import { startStaticServer } from './static-test-server.mjs';

// Home in a real browser with the server's routes scripted, shared by discovery.test.mjs and begin.test.mjs.
export const expect = baseExpect.configure({ timeout: 15_000 });
export const userId = 'discovery-test';
export const home = `${userId}:curated-recursion`;
export const recursion = curatedFor('recursion');

/** `library`: true, false (off) or 'hangs'. `session`: true or 'hangs'. `remembered`: the learner saw the library last time.
 * `late`: how long the page's script, the session, the library or the map list takes to arrive, as on a slow phone.
 * `fresh`: the browser holds no session yet, so the first read is refused and Home mints a guest.
 * `invite: 'hangs'`: the claim of a study invite never answers. `scriptFails`: the page's script cannot load.
 * `goals`: what the server answers when a page is added; those requests are in `asked`, not in `posts`.
 * `open`: an unfinished page goal the map list names, `{ id, goal, at }`; its chat holds the goal and one reply. `maps`: the learner's maps.
 * `chats`: what the server holds for a conversation, by id: `{ history, opening, map, events }`, each a whole answer.
 * `guestTurns`: how many turns the guest has used, as the server tells it on each read of a conversation and each send; sign-in is then set up.
 * `asked` lists the requests in the order they left. */
export async function openApp(t, { motion = false, library = true, remembered = false, session = true, open, linkAfterMs = 0, viewport = { width: 390, height: 844 }, openingFails = 0, init,
	late = {}, fresh = false, guest = fresh, guestTurns, mapsFail = false, maps, chats = {}, invite, path = '/', scriptFails = false, goals = () => ({ json: { goals: [] } }), grade = () => ({ json: { mark: 'solid' } }), shelf = curatedLibrary } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	browser = await chromium.launch();
	const { origin } = server;
	const context = await browser.newContext({ viewport, reducedMotion: motion ? 'no-preference' : 'reduce', serviceWorkers: 'block' });
	const posts = [];
	const messages = [];
	const settlements = [];
	const linked = new Map();
	if (init) await context.addInitScript(init);
	if (remembered) await context.addInitScript((key) => localStorage.setItem(key, '1'), appConfig.libraryStorageKey);
	const asked = [];
	const turnsUsed = (more = 0) => guestTurns === undefined ? {} : { [guestTurnsHeader]: String(guestTurns += more) };
	const wait = (ms = 0) => new Promise((resolve) => { setTimeout(resolve, ms); });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		asked.push(`${request.method()} ${url.pathname}`);
		if (scriptFails && /^\/assets\/main-[\w-]+\.js$/.test(url.pathname)) return route.abort();
		if (late.script && /^\/assets\/main-[\w-]+\.js$/.test(url.pathname)) return wait(late.script).then(() => route.continue());
		if (url.pathname === appConfig.sessionPath) {
			if (session === 'hangs') return;
			await wait(late.session);
			if (fresh && request.method() === 'GET') return route.fulfill({ status: 401, json: {} });
			return route.fulfill({ json: { userId, aliases: [], kind: guest ? 'guest' : 'registered', ...(library ? { library: true } : {}) } });
		}
		if (url.pathname === `${appConfig.sessionPath}/invite` && invite === 'hangs') return;
		if (url.pathname === appConfig.mapsPath && mapsFail) return route.fulfill({ status: 500, json: {} });
		if (url.pathname === appConfig.mapsPath && late.maps) return wait(late.maps).then(() => route.fulfill({ json: { maps: [] } }));
		if (url.pathname === appConfig.mapsPath && (open || maps)) return route.fulfill({ json: { maps: maps ?? [], ...(open && url.searchParams.get('open') !== open.id && { open }) } });
		if (url.pathname === appConfig.libraryPath && library === 'hangs') return;
		if (url.pathname === appConfig.libraryPath) await wait(late.library);
		if (url.pathname === appConfig.libraryPath) return library ? route.fulfill({ json: { library: shelf() } }) : route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.authProvidersPath && guestTurns !== undefined) return route.fulfill({ json: { google: true, github: true } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') {
			const body = request.postDataJSON();
			if (action === 'goals') return route.fulfill(await goals(body, id));
			posts.push({ id, action, body });
			if (action === 'placement') return body.roomId ? route.fulfill(await grade(body)) : route.fulfill({ json: { saved: true } });
			if (action === 'map/link') {
				linked.set(id, body.roomId);
				await new Promise((resolve) => { setTimeout(resolve, linkAfterMs); });
				return route.fulfill({ json: { linked: true } });
			}
			messages.push({ role: 'user', display: 'visible', submissionId: 'first', parts: [{ type: 'text', text: body.body }] });
			return route.fulfill({ status: 202, json: { submissionId: 'first' }, headers: turnsUsed(1) });
		}
		const held = request.method() === 'GET' && chats[id]?.[action || 'history'];
		if (held) return route.fulfill(action === 'events' ? { contentType: 'text/event-stream', body: held } : { json: held, headers: action ? {} : turnsUsed() });
		// The server's opening for a begun room (room-start.ts): a half-there room finishes on its lesson.
		if (action === 'opening') {
			if (openingFails > 0 && linked.has(id)) { openingFails -= 1; return route.fulfill({ status: 500, json: {} }); }
			const roomId = linked.get(id);
			if (!roomId) return route.fulfill({ status: 404, json: {} });
			const room = recursion.map.rooms.find((entry) => entry.id === roomId);
			return route.fulfill({ json: { opening: { roomTitle: room.title, canDo: room.canDo, move: 'finish',
				lesson: recursion.lessons.get(roomId), question: recursion.checks.get(roomId)[1].prompt } } });
		}
		if (action === 'map') return route.fulfill({ json: { map: null } });
		if (action === 'events') return route.abort();
		if (open && id === open.id) return route.fulfill({ json: { v: 1, conversationId: id, settlements: [{ submissionId: 'goal', outcome: 'completed' }], messages: [
			{ role: 'user', display: 'visible', submissionId: 'goal', parts: [{ type: 'text', text: open.goal, state: 'done' }] },
			{ role: 'assistant', display: 'visible', submissionId: 'goal', parts: [{ type: 'text', text: 'What do you think happens?', state: 'done' }] },
		] } });
		return route.fulfill({ json: { v: 1, conversationId: id, messages: [...messages], settlements: [...settlements] },
			headers: turnsUsed() });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${origin}${path}`);
	if (session === true && !(guestTurns >= guestTurnLimit)) await expect(page.locator('#message')).toBeEnabled();
	return { page, posts, context, origin, asked };
}

/** Pass as `init`: records whether the plain Home ever showed, and where the stage stood on each frame once the
 * library showed (offsetTop, so a card's own lift or fade does not count). */
export const watchHome = () => {
	window.homeSeen = { plain: false, stageTops: [] };
	const look = () => {
		const layout = document.querySelector('.conversation-layout');
		const styled = getComputedStyle(document.documentElement).getPropertyValue('--paper').trim() !== '';
		if (styled && layout && getComputedStyle(layout).visibility === 'visible') {
			if (document.body.classList.contains('discovery-on')) window.homeSeen.stageTops.push(document.querySelector('.stage').offsetTop);
			else if (document.querySelector('.intro')?.checkVisibility()) window.homeSeen.plain = true;
		}
		requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
};
export const libraryHeading = (page) => page.getByRole('heading', { name: 'Pick one. Socratink asks, you answer.' });

/** Press the card asked for: on a phone, deal through the deck until it is in front. */
export async function openTopic(page, hook) {
	const card = page.locator('.discovery-card:visible', { hasText: hook });
	await page.locator('.discovery-card:visible').first().waitFor();
	for (let flips = 0; await card.count() === 0; flips += 1) {
		assert.ok(flips < 4, `no library question matches ${hook}`);
		await page.getByRole('button', { name: 'Next card' }).click();
	}
	await card.click();
}

/** The card in front of the phone deck. */
export const front = (page) => page.locator('.discovery-cards > li[data-front] .discovery-card');

/** The placement card's head: one mark per question, its grade once landed, else the question asked now or open. */
export const cardMarks = (page) => page.locator('.discovery-sheet-marks .discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? (mark.dataset.here ? 'here' : 'open')));

const edges = (field) => field.evaluate((element) => {
	const { borderTopColor, outlineStyle, outlineWidth, outlineColor } = getComputedStyle(element);
	return { border: borderTopColor, outline: outlineStyle === 'none' ? 'none' : `${outlineWidth} ${outlineStyle} ${outlineColor}` };
});

/** A typed field draws a 2px ink line while it has focus, light and dark, and keeps its resting border under it. */
export async function showsFocus(page, field, name) {
	for (const [colorScheme, ink] of [['light', 'rgb(16, 15, 15)'], ['dark', 'rgb(206, 205, 195)']]) {
		await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
		await field.evaluate((element) => element.blur());
		const rest = await edges(field);
		assert.equal(rest.outline, 'none', `${name}, ${colorScheme}: no line at rest`);
		await field.focus();
		await expect(field).toBeFocused();
		assert.deepEqual(await edges(field), { border: rest.border, outline: `2px solid ${ink}` }, `${name}, ${colorScheme}`);
	}
}
