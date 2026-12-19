import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor, curatedLibrary } from '../src/learning/curated-maps.ts';
import { startStaticServer } from './static-test-server.mjs';

// The discovery start in a real browser, with the server's routes scripted. Failure cases: the library
// shows while curated maps are off, or hides the composer, or stops reading as paper flash cards
// (founder, 2026-12-09); Send works on an empty answer; typed text
// carries into the next question; fog stays on an answered room; a failed grade stops the learner or
// reads as wrong; "Start with" opens no room, or sends words in the learner's name instead of opening on
// the room (founder, 2026-12-06: "it just puts a prompt in the box"); Home stays blank when the
// library hangs or the session fails; words typed during the hold land on the next question; focus
// leaves the result headline when grades land; Back drops the learner's answers; the Start with button
// is below the fold on a phone; long answers push the third writing field off a phone screen; a first
// visit shows the plain Home and then swaps the whole page for the library.
// The fast check runs three stages at once, and each step here loads a page from Vite.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'discovery-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');

/** `library`: true, false (off) or 'hangs'. `session`: true or 'hangs'. `remembered`: the learner saw the library last time.
 * `late`: how long the page's script, the session, the library or the map list takes to arrive, as on a slow phone.
 * `fresh`: the browser holds no session yet, so the first read is refused and Home mints a guest.
 * `invite: 'hangs'`: the claim of a study invite never answers. `scriptFails`: the page's script cannot load.
 * `asked` lists the requests in the order they left. */
async function openApp(t, { motion = false, library = true, remembered = false, session = true, linkAfterMs = 0, viewport = { width: 390, height: 844 }, openingFails = 0, init,
	late = {}, fresh = false, invite, path = '/', scriptFails = false, grade = () => ({ json: { mark: 'solid' } }) } = {}) {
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
			return route.fulfill({ json: { userId, aliases: [], kind: fresh ? 'guest' : 'registered', ...(library ? { library: true } : {}) } });
		}
		if (url.pathname === `${appConfig.sessionPath}/invite` && invite === 'hangs') return;
		if (url.pathname === appConfig.mapsPath && late.maps) return wait(late.maps).then(() => route.fulfill({ json: { maps: [] } }));
		if (url.pathname === appConfig.libraryPath && library === 'hangs') return;
		if (url.pathname === appConfig.libraryPath) await wait(late.library);
		if (url.pathname === appConfig.libraryPath) return library ? route.fulfill({ json: { library: curatedLibrary() } }) : route.fulfill({ status: 404, json: {} });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		const action = rest.join('/');
		if (request.method() === 'POST') {
			const body = request.postDataJSON();
			posts.push({ id, action, body });
			if (action === 'placement') return body.roomId ? route.fulfill(await grade(body)) : route.fulfill({ json: { saved: true } });
			if (action === 'map/link') {
				linked.set(id, body.roomId);
				await new Promise((resolve) => { setTimeout(resolve, linkAfterMs); });
				return route.fulfill({ json: { linked: true } });
			}
			messages.push({ role: 'user', display: 'visible', submissionId: 'first', parts: [{ type: 'text', text: body.body }] });
			return route.fulfill({ status: 202, json: { submissionId: 'first' } });
		}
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
		return route.fulfill({ json: { v: 1, conversationId: id, messages: [...messages], settlements: [...settlements] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(`${origin}${path}`);
	if (session === true) await expect(page.locator('#message')).toBeEnabled();
	return { page, posts, context, origin, asked };
}

/** Pass as `init`: records whether the plain Home ever showed, and where the stage stood on each frame once the
 * library showed (offsetTop, so a card's own lift or fade does not count). */
const watchHome = () => {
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
const libraryHeading = (page) => page.getByRole('heading', { name: 'Pick one. Socratink asks, you answer.' });

/** Press the card asked for: on a phone, deal through the deck until it is in front. */
async function openTopic(page, hook) {
	const card = page.locator('.discovery-card:visible', { hasText: hook });
	await page.locator('.discovery-card:visible').first().waitFor();
	for (let flips = 0; await card.count() === 0; flips += 1) {
		assert.ok(flips < 4, `no library question matches ${hook}`);
		await page.getByRole('button', { name: 'Next card' }).click();
	}
	await card.click();
}

/** The card in front of the phone deck. */
const front = (page) => page.locator('.discovery-cards > li[data-front] .discovery-card');

/** The placement card's head: one mark per question, its grade once landed, else the question asked now or open. */
const cardMarks = (page) => page.locator('.discovery-sheet-marks .discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? (mark.dataset.here ? 'here' : 'open')));

test('with curated maps off, Home is the plain composer', async (t) => {
	const { page } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	await expect(page.getByRole('list', { name: 'Ways to start' })).toBeVisible();
	assert.equal(await page.locator('.discovery, .home-drawer').count(), 0);
	assert.equal(await page.locator('#message').getAttribute('placeholder'), 'e.g. recursion, or why tides happen');
});

test('on a phone the library is a deck of flash cards over the composer, which still starts any topic', async (t) => {
	const { page } = await openApp(t);
	await expect(page.getByRole('heading', { name: 'Pick one. Socratink asks, you answer.' })).toBeVisible();
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeHidden();
	const card = front(page);
	const seen = [];
	for (let n = 0; n < 4; n += 1) {
		await expect(page.locator('.discovery-card:visible')).toHaveCount(1);
		seen.push(await page.locator('.discovery-cards > li[data-front]').locator('.discovery-field, .discovery-tab-count, .discovery-ideas, .discovery-hook, .discovery-caption').evaluateAll((each) => each.map((line) => line.textContent)));
		await page.getByRole('button', { name: 'Next card' }).click();
	}
	assert.deepEqual(seen, [
		['Computer science', '1 map', '7 rooms', 'How can a function solve a problem by calling itself?', 'Harvard CS50x'],
		['Psychology', '1 map', '7 rooms', 'Why can a positive test still mean you are probably fine?', 'Yale PSYC\u00a0110'],
		['Humanities', '1 map', '7 rooms', 'Is the right act the one that makes the most people happy?', 'Harvard Justice'],
		['Artificial intelligence', '2 maps', '8 rooms', 'What turns a language model into an agent that can do real work?', 'Stanford CS329Z']]);
	// A paper card: the header's ink rule sits over the question, and cards peek out behind the front one.
	assert.ok((await card.locator('.discovery-ideas').boundingBox()).y < (await card.locator('.discovery-hook').boundingBox()).y);
	// The last pile in the deck holds two maps: a press opens it onto a deck of its own cards, and the way back shuts it.
	for (let n = 0; n < 3; n += 1) {
		await page.getByRole('button', { name: 'Next card' }).click();
		await expect(page.locator('.discovery-pager i[data-on]')).toHaveCount(1);
		await expect(page.locator('.discovery-pager i').nth(n + 1)).toHaveAttribute('data-on', /.*/);
	}
	await expect(page.locator('.discovery-cards > li[data-front] .discovery-tab')).toHaveText('Artificial intelligence 2 maps');
	await card.click();
	await expect(page.getByRole('button', { name: 'All subjects' })).toBeVisible();
	await expect(card.locator('.discovery-hook')).toHaveText('What turns a language model into an agent that can do real work?');
	await page.getByRole('button', { name: 'Next card' }).click();
	await expect(card.locator('.discovery-hook')).toHaveText('What is a chatbot doing when it answers you?');
	await expect(page.locator('.discovery-pager i')).toHaveCount(2);
	await page.getByRole('button', { name: 'All subjects' }).click();
	await expect(page.locator('.discovery-pager i')).toHaveCount(4);
	await expect(page.locator('.discovery-cards > li[data-front] .discovery-tab')).toHaveText('Artificial intelligence 2 maps');
	// The deck goes round: the first pile comes after the last.
	await page.getByRole('button', { name: 'Next card' }).click();
	await expect(card.locator('.discovery-hook')).toHaveText(/How can a function/);
	assert.notEqual(await page.locator('.discovery-cards > li[data-front]').evaluate((li) => getComputedStyle(li, '::after').content), 'none');
	// Round again, and a swipe left deals the next card.
	await expect(card.locator('.discovery-hook')).toHaveText(/How can a function/);
	await expect(page.getByRole('button', { name: 'Next card' })).toBeFocused();
	const box = await card.boundingBox();
	await page.mouse.move(box.x + box.width - 20, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(box.x + 20, box.y + box.height / 2, { steps: 4 });
	await page.mouse.up();
	await expect(card.locator('.discovery-hook')).toHaveText(/Why can a positive test/);
	// The swipe was not a press: the deck is still there. A press on the card opens its map.
	await expect(page.getByRole('heading', { name: 'Pick one. Socratink asks, you answer.' })).toBeVisible();
	assert.ok((await card.boundingBox()).height >= 44);
	await card.click();
	await expect(page.getByRole('heading', { level: 1, name: 'Why can a positive test still mean you are probably fine?' })).toBeFocused();
});

test('the composer waits in a drawer at the foot of Home, and still starts any topic', async (t) => {
	const { page, posts } = await openApp(t, { motion: true });
	const drawer = page.getByRole('button', { name: 'Or name your own' });
	const field = page.locator('#message');
	// Shut: the handle shows at the foot, the box is below the screen.
	await expect(drawer).toHaveAttribute('aria-expanded', 'false');
	await expect(drawer).toBeInViewport({ ratio: 1 });
	await expect.poll(async () => (await field.boundingBox()).y).toBeGreaterThanOrEqual(844);
	// A tap opens it with the caret in the box.
	await drawer.click();
	await expect(drawer).toHaveAttribute('aria-expanded', 'true');
	await expect(field).toBeFocused();
	await expect(field).toBeInViewport({ ratio: 1 });
	// Escape on an empty box shuts it and gives focus back to the handle.
	await page.keyboard.press('Escape');
	await expect(drawer).toHaveAttribute('aria-expanded', 'false');
	await expect(drawer).toBeFocused();
	// A tap off the drawer puts it away too, and keeps what was typed.
	await drawer.click();
	await field.fill('tides');
	const paper = page.locator('.discovery-library h1');
	await paper.click();
	const state = () => page.evaluate(() => ({ active: document.activeElement?.outerHTML.slice(0, 80), open: document.body.classList.contains('home-drawer-open') }));
	await expect(drawer, JSON.stringify(await state())).toHaveAttribute('aria-expanded', 'false');
	await expect(field).toHaveValue('tides');
	await field.fill('');
	await drawer.focus();
	// Tab into the box opens it too, so it is never typed into unseen.
	await page.keyboard.press('Tab');
	await expect(field).toBeFocused();
	await expect(drawer).toHaveAttribute('aria-expanded', 'true');
	assert.equal(await field.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await field.fill('Why do tides happen?');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('.discovery')).toBeHidden();
	await expect(drawer).toBeHidden();
	assert.deepEqual(posts.map((post) => post.body.body), ['Why do tides happen?']);
});

test('the drawer follows the finger on its handle, and a pull decides open or shut', async (t) => {
	const { page } = await openApp(t, { motion: true });
	const drawer = page.getByRole('button', { name: 'Or name your own' });
	await expect(drawer).toBeInViewport({ ratio: 1 });
	const dockY = () => page.locator('.dock').evaluate((dock) => Math.round(dock.getBoundingClientRect().y));
	// Let the first slide settle before taking hold.
	await page.waitForTimeout(400);
	const shut = await dockY();
	const box = await drawer.boundingBox();
	const x = box.x + box.width / 2;
	await page.mouse.move(x, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, box.y + box.height / 2 - 30, { steps: 6 });
	// Mid-pull, the tray sits where the finger is, with no easing behind it.
	assert.ok(Math.abs((await dockY()) - (shut - 30)) <= 2, `tray at ${await dockY()}, finger pulled it to ${shut - 30}`);
	await page.mouse.move(x, box.y + box.height / 2 - 80, { steps: 6 });
	await page.mouse.up();
	await expect(drawer).toHaveAttribute('aria-expanded', 'true');
	await expect(page.locator('#message')).toBeInViewport({ ratio: 1 });
	// A short nudge down snaps back open; a long pull down shuts it.
	const open = await drawer.boundingBox();
	await page.mouse.move(x, open.y + open.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, open.y + open.height / 2 + 20, { steps: 10 });
	await page.waitForTimeout(150);
	await page.mouse.up();
	await expect(drawer).toHaveAttribute('aria-expanded', 'true');
	await page.mouse.move(x, open.y + open.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, open.y + open.height / 2 + 120, { steps: 8 });
	await page.mouse.up();
	await expect(drawer).toHaveAttribute('aria-expanded', 'false');
	await expect.poll(dockY).toBe(shut);
	// A quick pull leaves the 44px handle before its first move, and still carries the tray.
	await page.mouse.move(x, box.y + box.height / 2);
	await page.mouse.down();
	await page.mouse.move(x, box.y + box.height / 2 - 150);
	await page.mouse.up();
	await expect(drawer).toHaveAttribute('aria-expanded', 'true');
});

// Expensive pass item 2 (2026-12-14): the shut drawer's bar had no paper behind it, so "Or name your own" and its grab
// bar printed over the cards and rows that scrolled under them (WebKit iPhone and 390px stills).
test('the shut drawer stands on paper: nothing on Home prints under its bar, and the page ends above it', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 390, height: 560 } });
	const drawer = page.getByRole('button', { name: 'Or name your own' });
	await expect(drawer).toBeInViewport({ ratio: 1 });
	const scroller = page.locator('.conversation-layout');
	const bar = await drawer.boundingBox();
	const strip = { x: 0, y: bar.y, width: 390, height: 560 - bar.y };
	const max = await scroller.evaluate((el) => el.scrollHeight - el.clientHeight);
	assert.ok(max > 60, `a short phone scrolls Home under the bar (${max}px)`);
	const shot = () => page.screenshot({ clip: strip, animations: 'disabled' });
	const first = await shot();
	for (const top of [Math.round(max / 3), Math.round((2 * max) / 3)]) {
		await scroller.evaluate((el, y) => el.scrollTo({ top: y, behavior: 'instant' }), top);
		assert.ok(first.equals(await shot()), `the bar shows only its own paper with Home scrolled ${top}px under it`);
	}
	// At the end of the page the last line clears the bar and the fade above it.
	await scroller.evaluate((el) => el.scrollTo({ top: el.scrollHeight, behavior: 'instant' }));
	const end = await page.locator('.discovery-footnote').boundingBox();
	const fade = await page.locator('.dock').evaluate((dock) => Number.parseFloat(getComputedStyle(dock, '::before').height) || 0);
	assert.ok(end.y + end.height <= bar.y - fade, `the last line ends ${Math.round(bar.y - end.y - end.height)}px above the bar, over a ${fade}px fade`);
});

test('the phone deck opens on the card the learner last looked at, and an unknown card falls back to the first', async (t) => {
	const { page } = await openApp(t);
	const hook = front(page).locator('.discovery-hook');
	await expect(hook).toHaveText(/calling itself/);
	await page.getByRole('button', { name: 'Next card' }).click();
	await expect(hook).toHaveText(/Why can a positive test/);
	await page.reload();
	await expect(hook).toHaveText(/Why can a positive test/);
	await page.evaluate((key) => localStorage.setItem(key, 'a-map-no-longer-in-the-library'), appConfig.homeCardStorageKey);
	await page.reload();
	await expect(hook).toHaveText(/calling itself/);
});

test('a card sent from another page opens Home on its map, once, so placement is the way in', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1440, height: 900 } });
	// Home clears the key when it mounts, so let the first Home mount before the key is set.
	await expect(page.locator('.discovery-card:visible')).toHaveCount(4);
	await page.evaluate((key) => localStorage.setItem(key, 'ai-agents'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	const heading = page.getByRole('heading', { level: 1, name: 'What turns a language model into an agent that can do real work?' });
	await expect(heading).toBeVisible();
	await expect(heading).toBeFocused();
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.evaluate((key) => localStorage.getItem(key), appConfig.homeCardOpenStorageKey), null, 'the card opens once');
	await page.reload();
	await expect(page.locator('.discovery-card:visible')).toHaveCount(4);
	// A card gone from the library opens the cards as they are.
	await page.evaluate((key) => localStorage.setItem(key, 'a-map-no-longer-in-the-library'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	await expect(page.locator('.discovery-card:visible')).toHaveCount(4);
	// On a phone Home can mount before the page shows it; the heading still takes focus once it shows.
	await page.setViewportSize({ width: 390, height: 844 });
	await page.evaluate((key) => localStorage.setItem(key, 'ai-agents'), appConfig.homeCardOpenStorageKey);
	await page.reload();
	await expect(heading).toBeFocused();
});

test('between a phone and a wide screen the four piles sit two by two', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1024, height: 768 } });
	const cards = page.locator('.discovery-card:visible');
	await expect(cards).toHaveCount(4);
	const tops = await cards.evaluateAll((all) => all.map((card) => Math.round(card.closest('li').getBoundingClientRect().top)));
	assert.equal(new Set(tops).size, 2, `rows at ${tops}`);
	assert.equal(tops.filter((top) => top === tops[0]).length, 2, `rows at ${tops}`);
});

test('on a wide screen the library is one pile for each subject, side by side, and a pile of one opens its map', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1440, height: 900 } });
	const cards = page.locator('.discovery-card:visible');
	await expect(cards).toHaveCount(4);
	assert.deepEqual(await page.locator('.discovery-tab').allTextContents(), ['Computer science 1 map', 'Psychology 1 map', 'Humanities 1 map', 'Artificial intelligence 2 maps']);
	// Only a pile that holds more than one map draws cards under its top card.
	assert.deepEqual(await page.locator('.discovery-cards > li').evaluateAll((all) => all.map((li) => getComputedStyle(li, '::before').content !== 'none')), [false, false, false, true]);
	// Each tab stands on its own card's top edge, inside the card's width.
	for (const li of await page.locator('.discovery-cards > li').all()) {
		const [tab, face] = [await li.locator('.discovery-tab').boundingBox(), await li.locator('.discovery-card').boundingBox()];
		assert.ok(tab.x >= face.x - 4 && tab.x + tab.width <= face.x + face.width + 4 && Math.abs(tab.y + tab.height - face.y) < 12, JSON.stringify({ tab, face }));
	}
	await expect(page.getByRole('button', { name: 'Next card' })).toBeHidden();
	await expect(page.getByText('You answer first, and Socratink teaches what you miss. Come back later to see what you can still explain without help.')).toBeVisible();
	await expect(page.getByText(/stored and reviewed|privacy/i), 'Home carries no privacy or retention text').toHaveCount(0);
	// One line, all on screen, each pile right of the one before.
	const boxes = await cards.evaluateAll((each) => each.map((card) => card.getBoundingClientRect().toJSON()));
	for (const [index, box] of boxes.entries()) {
		assert.ok(box.x >= 0 && box.x + box.width <= 1440, `card ${index} on screen`);
		assert.ok(Math.abs(box.y - boxes[0].y) < 12, `card ${index} on the first card's line`);
		if (index) assert.ok(box.x > boxes[index - 1].x + boxes[index - 1].width, `card ${index} right of the one before`);
	}
	await page.locator('#discovery-topic-recursion').click();
	await expect(page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' })).toBeVisible();
});

// Failure cases: a subject with several maps shows only its top map, so the others cannot be reached; opening a pile
// loses the keyboard's place; Back from a pile's cards, or from one of its maps, leaves Socratink or lands on the wrong cards.
test('a pile that holds several maps opens onto its cards, and Back, Escape and All subjects shut it again', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1440, height: 900 } });
	const cards = page.locator('.discovery-card:visible');
	const pile = page.locator('#discovery-topic-ai-agents');
	await expect(pile).toHaveAttribute('aria-expanded', 'false');
	await pile.focus();
	await page.keyboard.press('Enter');
	await expect(cards).toHaveCount(2);
	assert.deepEqual(await cards.locator('.discovery-hook').allTextContents(), ['What turns a language model into an agent that can do real work?', 'What is a chatbot doing when it answers you?']);
	await expect(page.locator('.discovery-pile-head .discovery-field')).toHaveText('Artificial intelligence');
	await expect(page.locator('.discovery-tab')).toHaveCount(0);
	await expect(pile).toBeFocused();
	// Escape shuts the pile and the keyboard is back on it.
	await page.keyboard.press('Escape');
	await expect(cards).toHaveCount(4);
	await expect(pile).toBeFocused();
	// A map of the pile: Back from it lands on the pile's cards, and Back again on the subjects, still in Socratink.
	await pile.click();
	await page.locator('#discovery-topic-language-models').click();
	await expect(page.getByRole('heading', { level: 1, name: 'What is a chatbot doing when it answers you?' })).toBeVisible();
	await page.goBack();
	await expect(cards).toHaveCount(2);
	await expect(page.locator('#discovery-topic-language-models')).toBeFocused();
	await page.goBack();
	await expect(cards).toHaveCount(4);
	await page.locator('#discovery-topic-ai-agents').click();
	await page.getByRole('button', { name: 'All subjects' }).click();
	await expect(cards).toHaveCount(4);
	await expect(page.locator('.discovery-tab').last()).toHaveText('Artificial intelligence 2 maps');
});

test('questions slide: the card leaves and the next comes in, and a short drag snaps back', async (t) => {
	const { page } = await openApp(t, { motion: true });
	const card = front(page);
	const hook = card.locator('.discovery-hook');
	const transform = () => card.evaluate((element) => element.style.transform);
	await page.getByRole('button', { name: 'Next card' }).click();
	// Mid-flight the card is off its place, by transform only; then the next question settles on it.
	assert.match(await transform(), /translate3d\(-?\d/);
	await expect(hook).toHaveText(/Why can a positive test/);
	await expect.poll(transform).toBe('');
	await expect.poll(() => card.evaluate((element) => getComputedStyle(element).opacity)).toBe('1');
	// A short slow drag is not a choice: the same question comes back.
	const box = await card.boundingBox();
	await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
	await page.mouse.down();
	for (let x = 0; x <= 60; x += 6) { await page.mouse.move(box.x + box.width / 2 - x, box.y + box.height / 2); await page.waitForTimeout(30); }
	await page.waitForTimeout(120);
	await page.mouse.up();
	await expect.poll(transform).toBe('');
	await expect(hook).toHaveText(/Why can a positive test/);
});

test('the preview shows the map, and placement asks three questions on the card, marking each as it lands', async (t) => {
	const marks = { 'base-case': 'solid', 'recursive-step': 'partly' };
	const { page, posts } = await openApp(t, { linkAfterMs: 400,
		grade: (body) => body.roomId === 'call-stack' ? { status: 500, json: {} } : { json: { mark: marks[body.roomId] } } });
	await openTopic(page, /How can a function solve a problem/);
	await expect(page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' })).toBeFocused();
	// The page is the question's card: its title, and the map's rooms as stones, the goal above the room to begin in.
	const questionCard = page.locator('.question-card');
	await expect(questionCard.getByRole('heading', { level: 1 })).toHaveText('How can a function solve a problem by calling itself?');
	const stones = questionCard.getByRole('list', { name: 'Rooms, goal first' }).getByRole('button');
	assert.equal(await stones.count(), 7);
	assert.deepEqual((await questionCard.locator('.skill-map-name').allTextContents()).sort(), recursion.map.rooms.map((room) => room.title).sort());
	assert.equal(await questionCard.locator('.skill-map-door').count(), recursion.map.doors.length, 'every door of the map is drawn');
	const stoneTop = async (name) => (await page.getByRole('button', { name }).locator('.skill-map-node').boundingBox()).y;
	assert.ok(await stoneTop(/^Write a recursion, goal/) < await stoneTop(/^Base case, start here/), 'the goal is above the first room');
	// The card's back holds what the map is for and what it follows; the key that turns it keeps its place and focus.
	assert.equal(await page.getByText(/Harvard CS50x, Week 3: Algorithms/).count(), 0);
	await page.getByRole('button', { name: 'Turn over' }).click();
	await expect(page.getByText('Seven rooms. By the end you can write and trace recursive functions.')).toBeVisible();
	await expect(page.locator('.question-card-source')).toHaveText(`Follows ${recursion.source}`);
	await expect(page.getByRole('textbox', { name: 'Where will you use this?' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Turn over' })).toBeFocused();
	await page.getByRole('button', { name: 'Turn over' }).click();
	assert.equal(await stones.count(), 7);
	await expect(page.locator('.dock')).toBeHidden();
	await expect(page.getByText('Three short questions. A guess is a fine answer.')).toBeVisible();

	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const send = page.getByRole('button', { name: 'Send answer' });
	await expect(answer).toBeFocused();
	assert.equal(await answer.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	assert.equal(await answer.getAttribute('maxlength'), '1000');
	// The map's question stays in view as a quiet headline.
	const context = page.getByRole('heading', { level: 1, name: 'How can a function solve a problem by calling itself?' });
	await expect(context).toBeVisible();
	assert.equal(await context.evaluate((heading) => getComputedStyle(heading).fontSize), '18px');
	await expect(page.getByText(/What must it check first/)).toBeVisible();
	assert.deepEqual(await cardMarks(page), ['here', 'open', 'open']);
	// The question is asked on its card with no room named, for sighted and screen-reader learners alike:
	// "Base case" beside this question would give the answer away.
	assert.equal(await page.locator('.discovery-trail').count(), 0, 'placement shows no map rows');
	assert.equal(await page.getByText('Base case').count(), 0, 'no room name hints at the answer');
	await expect(send).toBeDisabled();
	await answer.fill('   ');
	await expect(send).toBeDisabled();
	assert.deepEqual(posts, [], 'nothing is sent before the learner answers');

	await answer.fill('It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.');
	await send.click();
	// During the hold the answered question stays, dimmed, and the field takes no words: none land on the next question.
	await expect(page.locator('.discovery-question')).toHaveAttribute('data-checking', 'true');
	await expect(answer).toBeFocused();
	await page.keyboard.type('late words');
	await expect(answer).toHaveValue('It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.');
	// Once the grade lands, the card says it in words and names the room, now that it is answered.
	await expect(page.locator('.discovery-checking')).toHaveText('Base case: looks solid.');
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.locator('.discovery-question')).not.toHaveAttribute('data-checking');
	await expect(answer).toHaveValue('');
	await expect(answer).toBeEditable();
	assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
	assert.equal(await page.getByText('Recursive step').count(), 0, 'the next room is not named');
	await expect(answer).toBeFocused();

	await answer.fill('5! is 5 times 4!, and 4! is the smaller problem.');
	await answer.press('Control+Enter');
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();

	// The third answer goes straight to the result: no screen stands between placement and Start with.
	// The third grade failed: that room is not checked, and the learner still gets a result.
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case looks solid. Recursive step is partly there.');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: { roomId: 'base-case', answer: 'It must check for the smallest case, n == 0, and stop there. Without that check the calls never end.' } },
		{ id: home, action: 'placement', body: { roomId: 'recursive-step', answer: '5! is 5 times 4!, and 4! is the smaller problem.' } },
		{ id: home, action: 'placement', body: { roomId: 'call-stack', dontKnow: true } }]);
	assert.deepEqual(await page.locator('.discovery-mark').evaluateAll((all) => all.map((mark) => mark.dataset.mark ?? '')),
		['', '', '', '', 'unchecked', 'partly', 'solid']);
	await expect(page.getByText('Not checked', { exact: true })).toBeVisible();
	// One line splits the rooms the learner answered, at the foot, from the rest above them.
	await expect(page.locator('.discovery-divider')).toHaveText('You answered');
	await expect(page.locator('.discovery-trail > li', { has: page.locator('.discovery-divider') })).toContainText('Call stack');
	// The rooms are one radio group, and the suggested room is the checked one.
	const rooms = page.getByRole('group', { name: 'Where to begin' }).getByRole('radio');
	assert.equal(await rooms.count(), 7);
	const suggested = page.getByRole('radio', { name: /^Recursive step/ });
	await expect(suggested).toBeChecked();
	await expect(page.locator('.discovery-pick', { has: suggested })).toContainText('Start here');
	// The room to start in is drawn in the here colour, as the map draws the room the learner is in (Jon 2026-12-14):
	// its name, "Start here" and the Start with key's ink. Other rooms keep theirs.
	const token = (name) => page.evaluate((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim(), name);
	const paintOf = (name) => page.evaluate((name) => {
		const probe = document.body.appendChild(document.createElement('i'));
		probe.style.color = `var(${name})`;
		const colour = getComputedStyle(probe).color;
		probe.remove();
		return colour;
	}, name);
	const here = await token('--here');
	assert.ok(here, 'the page has a here colour (--here)');
	const painted = await paintOf('--here');
	const titleOf = (name) => page.locator('.discovery-pick', { has: page.getByRole('radio', { name }) }).locator('.discovery-room-title');
	await expect(titleOf(/^Recursive step/)).toHaveCSS('color', painted);
	await expect(page.locator('.discovery-pick', { has: suggested }).locator('.discovery-here')).toHaveCSS('color', painted);
	await expect(titleOf(/^Base case/)).not.toHaveCSS('color', painted);
	// The goal is drawn in oxblood, like the pin a map puts where you are going: its square and its name.
	assert.ok(await token('--goal'), 'the page has a goal colour (--goal)');
	const goal = await paintOf('--goal');
	const goalRow = page.locator('.discovery-room', { has: page.locator('.discovery-mark[data-goal]') });
	await expect(goalRow.locator('.discovery-mark')).toHaveCSS('border-top-color', goal);
	await expect(goalRow.locator('.discovery-room-title')).toHaveCSS('color', goal);
	assert.equal(await page.locator('.discovery-result .ink-key-body').evaluate((body) => getComputedStyle(body).getPropertyValue('--ink').trim()), here);
	// The ink key is one flat face of ink, as every forward key (Jon 2026-12-15, "A: Solid ink, flat"): no sheet under
	// it, no paper gap around it, no ring inside it, and a press moves it 1px.
	assert.deepEqual(await page.locator('.discovery-result .ink-key').evaluate((key) => ({
		sheet: getComputedStyle(key, '::before').content,
		gap: getComputedStyle(key, '::after').content,
		ring: getComputedStyle(key.querySelector('.ink-key-body'), '::after').content,
		travel: getComputedStyle(key).getPropertyValue('--key-travel').trim(),
	})), { sheet: 'none', gap: 'none', ring: 'none', travel: '1px' });
	for (const row of await page.locator('.discovery-pick').all()) assert.ok((await row.boundingBox()).height >= 44);
	for (const radio of await rooms.all()) assert.ok((await radio.boundingBox()).height >= 44, 'the whole row takes the tap');
	// On a phone the way on is in view with no scrolling.
	const beginBox = await page.getByRole('button', { name: 'Start with Recursive step' }).boundingBox();
	assert.equal(await page.locator('.conversation-layout').evaluate((layout) => layout.scrollTop), 0);
	assert.ok(beginBox.y + beginBox.height <= 844, `the Start with button ends at ${beginBox.y + beginBox.height}px of 844px`);

	await page.getByRole('radio', { name: /^Merge sort/ }).check();
	await expect(suggested).not.toBeChecked();
	await expect(page.getByRole('button', { name: 'Start with Merge sort' })).toBeVisible();
	await expect(titleOf(/^Merge sort/)).toHaveCSS('color', painted);
	await expect(titleOf(/^Recursive step/)).not.toHaveCSS('color', painted);
	await suggested.check();
	await page.getByRole('button', { name: 'Start with Recursive step' }).click();
	// The ink key stays focusable while it opens, and marks itself busy so a second press does nothing.
	const openingKey = page.getByRole('button', { name: /^Start with Recursive step/ });
	await expect(openingKey).toHaveAttribute('aria-disabled', 'true');
	await expect(openingKey).toHaveAttribute('aria-busy', 'true');
	// The room opens through the practice link, on the room itself: nothing is sent in the learner's name.
	const opening = page.getByRole('region', { name: 'Room: Recursive step' });
	await expect(opening).toBeVisible();
	await expect(opening).toContainText('By the end you can shrink a problem into a smaller case of the same problem.');
	await expect(opening).toContainText('“5! is 5 times 4!, and 4! is the smaller problem.”');
	await expect(opening).toContainText(recursion.lessons.get('recursive-step'));
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('recursive-step')[1].prompt);
	await expect(page.locator('.discovery')).toBeHidden();
	const [save, link] = posts.slice(3);
	assert.deepEqual({ id: save.id, action: save.action, body: save.body }, { id: home, action: 'placement', body: {} });
	assert.deepEqual({ action: link.action, body: link.body }, { action: 'map/link', body: { from: home, roomId: 'recursive-step' } });
	assert.equal(posts.length, 5, 'no message is sent for the learner');
	await expect(page.locator('#message')).toHaveValue('');
	await expect(page.locator('#message')).toHaveAttribute('placeholder', 'Your answer');
	assert.equal(await page.locator('.turn.you, .history-turn.you').count(), 0, 'no line in the learner\'s name');
	// A reload opens on the same room, still with nothing said; so does a browser without this one's
	// mark, since the server holds the opening.
	await page.reload();
	await expect(page.locator('#room-opening-question')).toBeVisible();
	await expect(page.locator('#message')).toHaveValue('');
	await page.evaluate(() => { for (const key of Object.keys(localStorage)) if (key.startsWith('socratink-room-start:')) localStorage.removeItem(key); });
	await page.reload();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('recursive-step')[1].prompt);
	await expect(page.locator('.discovery')).toBeHidden();
	assert.equal(posts.length, 5);
	// Typing keeps the question in view above a phone keyboard (a 390 x 480 viewport stands in for it).
	await page.setViewportSize({ width: 390, height: 480 });
	await page.locator('#message').focus();
	await expect(page.locator('#room-opening-question')).toBeInViewport();
	await expect(page.getByRole('button', { name: 'Send message', exact: true })).toBeInViewport({ ratio: 1 });
	await page.setViewportSize({ width: 390, height: 844 });
	// The learner's first message is their own answer, and the opening becomes the first earlier step.
	await page.locator('#message').fill('Reverse the rest, then put the first letter at the end.');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('#active-turn')).toContainText('Reverse the rest, then put the first letter at the end.');
	assert.equal(posts.at(-1).id, link.id, 'the answer goes to the linked conversation');
	assert.equal(posts.at(-1).body.body, 'Reverse the rest, then put the first letter at the end.');
	// Until the tutor's first reply lands, the question stays where it was.
	await expect(page.locator('#room-opening-question')).toBeVisible();
});

test('a room the learner did not know opens saying so; a question that does not load can be asked for again', async (t) => {
	const { page, posts } = await openApp(t, { openingFails: 1, grade: () => ({ json: { mark: 'new' } }) });
	await openTopic(page, /How can a function solve a problem/);
	// One optional line on the back of the question's card, before any teaching: where the learner will use this map
	// goes with the link, so every room's tutor reads it from the first turn (PEDAGOGY.md rule 7).
	await page.getByRole('button', { name: 'Turn over' }).click();
	const use = page.getByRole('textbox', { name: 'Where will you use this?' });
	await expect(use).toHaveAccessibleDescription('Optional. Socratink sets its examples there.');
	assert.equal(await use.getAttribute('maxlength'), '200');
	assert.equal(await use.evaluate((input) => getComputedStyle(input).fontSize), '16px');
	await use.fill('  Pricing at my bakery ');
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (let n = 0; n < 3; n += 1) await page.getByRole('button', { name: 'I don’t know yet' }).click();
	assert.equal(await page.getByText('Where will you use this?').count(), 0, 'placement goes straight to the result');
	await page.getByRole('button', { name: 'Start with Base case' }).click();
	const opening = page.getByRole('region', { name: 'Room: Base case' });
	await expect(opening).toBeVisible();
	assert.deepEqual(posts.find((post) => post.action === 'map/link').body, { from: home, roomId: 'base-case', use: 'Pricing at my bakery' });
	await expect(opening).toContainText('You said you did not know this yet.');
	await expect(page.getByRole('alert')).toContainText('The question did not load.');
	// Without the question on screen nothing is sent: the tutor is told the learner saw it.
	await page.locator('#message').fill('No idea.');
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	assert.equal(posts.filter((post) => post.action === '').length, 0);
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('base-case')[1].prompt);
	await expect(page.getByRole('alert')).toHaveCount(0);
});

test('"Start at the beginning" opens the first room at once: two presses from the card to its question', async (t) => {
	const { page, posts } = await openApp(t, { linkAfterMs: 400 });
	await openTopic(page, /How can a function solve a problem/);
	// The optional line is on the card's back, and what is written there is kept when the card is turned to its map again.
	await page.getByRole('button', { name: 'Turn over' }).click();
	await page.getByRole('textbox', { name: 'Where will you use this?' }).fill('A coding interview');
	await page.getByRole('button', { name: 'Turn over' }).click();
	const start = page.getByRole('button', { name: 'Start at the beginning' });
	await start.click();
	// While the room opens the press says so.
	await expect(page.getByRole('button', { name: 'Opening…' })).toHaveAttribute('aria-busy', 'true');
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#room-opening-question')).toHaveText(recursion.checks.get('base-case')[1].prompt);
	assert.equal(await page.getByRole('heading', { level: 1, name: 'Start at the beginning.' }).count(), 0, 'no result screen on the way');
	assert.deepEqual(posts.map(({ id, action, body }) => ({ id, action, body })), [
		{ id: home, action: 'placement', body: {} },
		{ id: posts[1].id, action: 'map/link', body: { from: home, roomId: 'base-case', use: 'A coding interview' } }]);
	await expect(page.locator('#message')).toHaveValue('');
});

test('"Start at the beginning" keeps an answer the learner already gave to the first room', async (t) => {
	const { page } = await openApp(t, { grade: () => ({ json: { mark: 'solid' } }) });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at n == 0.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toContainText('“It stops at n == 0.”');
});

test('a "Start at the beginning" that does not open says so, and a second press tries again', async (t) => {
	const { page, context } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	let fail = true;
	await context.route('**/*', (route, request) => fail && request.method() === 'POST' && request.url().includes('/map/link')
		? route.fulfill({ status: 500, json: {} }) : route.fallback());
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('alert')).toHaveText('That did not start. Check your connection and try again.');
	await expect(page.getByRole('button', { name: 'Start at the beginning' })).toBeVisible();
	fail = false;
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
});

test('Start over leaves a room the learner has not answered and goes back to the library', async (t) => {
	// Found on prod (critique, 2026-12-11): with nothing to lose, Start over did nothing, so a learner who
	// opened the wrong room had no way back to the library before answering.
	const { page } = await openApp(t, { viewport: { width: 1280, height: 900 } });
	await openTopic(page, /calling itself/);
	await page.getByRole('button', { name: 'Start at the beginning' }).click();
	await expect(page.getByRole('region', { name: 'Room: Base case' })).toBeVisible();
	await expect(page.locator('#room-opening-question')).toBeVisible();
	const before = await page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey);
	await page.locator('#menu-trigger').click();
	await Promise.all([page.waitForEvent('load'), page.locator('#start-over').click()]);
	await expect(page.locator('.discovery-card', { hasText: /calling itself/ })).toBeVisible();
	assert.equal(await page.getByRole('region', { name: 'Room: Base case' }).count(), 0);
	assert.notEqual(await page.evaluate((key) => localStorage.getItem(key), appConfig.chatConversationStorageKey), before);
	assert.equal(await page.locator('#start-over-dialog').count(), 0);
});

for (const [name, options] of [['the library does not answer', { library: 'hangs' }], ['the session does not start', { session: 'hangs' }]]) {
	test(`a returning learner sees the plain Home, not a blank page, when ${name}`, async (t) => {
		const { page } = await openApp(t, { remembered: true, ...options });
		assert.equal(await page.evaluate(() => document.documentElement.dataset.library), 'on', 'Home waits for the library at first');
		await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
		await expect(page.locator('#message')).toBeVisible();
		assert.equal(await page.locator('.discovery').count(), 0);
	});
}

test('the menu washes the page with ink, not black, so light paper stays warm; dark keeps black', async (t) => {
	const { page } = await openApp(t, { library: false });
	const overlay = page.locator('[data-slot="sheet-overlay"]');
	await page.locator('#menu-trigger').click();
	await expect(overlay).toBeVisible();
	const light = await overlay.evaluate((node) => getComputedStyle(node).backgroundColor);
	assert.notEqual(light, 'rgba(0, 0, 0, 0.5)', 'no black at 50% over the cream');
	assert.match(light, /\/ 0\.2\)$/, `ink at 20%, got ${light}`);
	await page.emulateMedia({ colorScheme: 'dark' });
	// The new scheme lands on a later frame; wait for it rather than read the first one.
	await expect.poll(() => overlay.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgba(0, 0, 0, 0.5)');
});

test('a first visit waits on blank paper for the library, and never shows the plain Home before it', async (t) => {
	const { page } = await openApp(t, { library: 'hangs' });
	assert.equal(await page.evaluate(() => document.documentElement.dataset.library), 'on', 'a first visit waits too');
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeHidden();
	// The library never answers, so Home shows as it is once the wait ends.
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
});

// Slow-4G audit, 2026-12-14: on a slow phone the first visit showed the plain Home and then swapped the whole page
// for the library (layout shift 0.45), and the library slid 18px up after it showed.
test('on a slow phone the library lands once: the plain Home never shows first, however late the script', async (t) => {
	// The wait ended by itself 3 s after the first paint, before a slow phone had run the page's script.
	const { page } = await openApp(t, { init: watchHome, late: { script: 3_500 } });
	await expect(libraryHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed before the library');
});

test('a page whose script cannot load shows Home at once, not after the wait for the library', async (t) => {
	const { page } = await openApp(t, { session: 'hangs', scriptFails: true });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible({ timeout: 2_000 });
});

test('once the session answers, its time limit no longer ends the wait for a library on its way', async (t) => {
	// The 5 s limit kept running after the session answered, so a desk still on its way at 5 s lost to the plain Home.
	const { page } = await openApp(t, { init: watchHome, late: { session: 4_500, maps: 1_500 } });
	await expect(libraryHeading(page)).toBeVisible();
	assert.equal(await page.evaluate(() => window.homeSeen.plain), false, 'the plain Home showed before the library');
});

test('the library lands where it stays: Home does not ease its bottom space under it', async (t) => {
	const { page } = await openApp(t, { init: watchHome, motion: true });
	await expect(libraryHeading(page)).toBeVisible();
	await page.waitForTimeout(600);
	const tops = await page.evaluate(() => window.homeSeen.stageTops);
	assert.ok(tops.length > 5, `only ${tops.length} frames seen`);
	assert.equal(Math.max(...tops) - Math.min(...tops), 0, `the library moved after it showed: ${[...new Set(tops)].join(', ')}`);
});

test('a first visit asks for the library with the session, and a guest minted now waits for no map list', async (t) => {
	// The library was asked for only after the session, and then waited on the learner's maps: round trips in a row,
	// about 0.6 s each on a slow phone. The library is the same for every learner, and a new guest owns no maps.
	const { page, asked } = await openApp(t, { fresh: true, late: { session: 1_000, maps: 1_500 } });
	await expect(libraryHeading(page)).toBeVisible();
	const api = asked.filter((line) => line.includes(' /api/') && !line.includes(appConfig.chatAgentPath));
	const libraryAsked = api.indexOf(`GET ${appConfig.libraryPath}`);
	assert.ok(libraryAsked !== -1 && libraryAsked < api.indexOf(`POST ${appConfig.sessionPath}`), api.join(', '));
	assert.ok(!api.includes(`GET ${appConfig.mapsPath}`), `a new guest's Home asked for maps: ${api.join(', ')}`);
});

test('an invite link does not hold Home: the library lands while the claim is still on its way', async (t) => {
	// Pilot learners open invite links (/?invite=<code>), and Home waited for the claim: one more round trip, and a
	// claim that never answered kept the library away for good.
	const { page, asked } = await openApp(t, { invite: 'hangs', path: '/?invite=pilot-a1b2c3' });
	await expect(libraryHeading(page)).toBeVisible();
	assert.ok(asked.includes(`POST ${appConfig.sessionPath}/invite`), 'the invite is still claimed');
});

test('with curated maps off, the browser remembers it, so the next visit shows Home at once', async (t) => {
	const { page, context, origin } = await openApp(t, { library: false });
	await expect(page.getByRole('heading', { name: 'What do you want to learn?' })).toBeVisible();
	assert.equal(await page.evaluate((key) => localStorage.getItem(key), appConfig.libraryStorageKey), '');
	const next = await context.newPage();
	await next.goto(origin, { waitUntil: 'commit' });
	await next.waitForFunction(() => document.body);
	assert.equal(await next.evaluate(() => document.documentElement.dataset.library), undefined);
	await next.close();
});

test('with curated maps off, Home shows before the composer mounts, so it never turns on hidden', async (t) => {
	const { page } = await openApp(t, { library: false, init: () => {
		const fetchFirst = window.fetch;
		window.fetchLog = [];
		window.fetch = (input, ...rest) => {
			window.fetchLog.push(`${new URL(String(input instanceof Request ? input.url : input), location.href).pathname} ${document.documentElement.dataset.library}`);
			return fetchFirst(input, ...rest);
		};
	} });
	await expect(page.locator('#message')).toBeEnabled();
	// The conversation load can turn the composer on before React's effects run, so Home must already show.
	const load = (await page.evaluate(() => window.fetchLog)).find((line) => line.startsWith(`${appConfig.chatAgentPath}/`));
	assert.match(load, / undefined$/);
});

test('History opens as a page on paper: a fade with no zoom and no dark overlay', async (t) => {
	const { page } = await openApp(t, { library: false, motion: true, viewport: { width: 1440, height: 900 } });
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	const dialog = page.locator('#history-dialog');
	await expect(dialog).toBeVisible();
	assert.equal(await dialog.evaluate((node) => getComputedStyle(node).getPropertyValue('--tw-enter-scale').trim()), '1');
	assert.equal(await page.locator('[data-slot="dialog-overlay"]').evaluate((node) => getComputedStyle(node).backgroundColor), 'rgba(0, 0, 0, 0)');
});

test('while an answer is checked, its question and the answer stay on screen with one quiet line', async (t) => {
	// Phone audit, 2026-12-12: during the hold the question vanished and the field emptied, so a learner
	// looking at the foot of a phone saw a blank box and a dashed key, with no sign the answer was being read.
	let release;
	const graded = new Promise((resolve) => { release = resolve; });
	const { page } = await openApp(t, { grade: async () => { await graded; return { json: { mark: 'solid' } }; } });
	t.after(() => release());
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const said = 'It checks for n == 0 and stops there.';
	await answer.fill(said);
	await page.getByRole('button', { name: 'Send answer' }).click();
	const question = page.locator('.discovery-question');
	await expect(page.getByText('Checking your answer', { exact: true })).toBeVisible();
	await expect(question).toHaveText(/What must it check first/);
	await expect.poll(() => question.evaluate((element) => Number(getComputedStyle(element).opacity))).toBeGreaterThanOrEqual(0.4);
	assert.equal(await question.evaluate((element) => getComputedStyle(element).filter), 'none', 'no blurred words');
	await expect(answer).toHaveValue(said);
	await expect(answer).not.toBeEditable();
	// After the hold the next question takes the field, empty, and the line goes.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(answer).toHaveValue('');
	await expect(answer).toBeEditable();
	await expect(page.getByText('Checking your answer', { exact: true })).toBeHidden();

	// Back during the hold leaves no sent answer waiting in the field for the next question.
	await answer.fill('5! is 5 times 4!.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText('Checking your answer', { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'Carry on' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await expect(answer).toHaveValue('');
});

test('on a phone, long answers never push the next writing field off the screen', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /Why can a positive test/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	for (const said of ['The base rate is the 95%. It is the basic rate the test gets it right, I think.', '7% I think. It means 7% of the tests come out wrong for everyone.']) {
		await answer.fill(said);
		await page.getByRole('button', { name: 'Send answer' }).click();
		await expect(answer).toHaveValue('');
		await expect(answer).toBeEditable();
	}
	await expect(page.getByText(/how many people test positive in total/)).toBeVisible();
	await expect(page.getByRole('button', { name: 'Send answer' })).toBeInViewport({ ratio: 1 });
	await expect(page.getByRole('button', { name: 'I don’t know yet' })).toBeInViewport({ ratio: 1 });
});

test('keyboard focus stays on the result headline when the grades land', async (t) => {
	let release;
	const held = new Promise((resolve) => { release = resolve; });
	const { page } = await openApp(t, { grade: async (body) => {
		if (body.roomId === 'call-stack') await held;
		return { json: { mark: 'solid' } };
	} });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	for (const question of [/What must it check first/, /factorial of 5/, /What does f\(3\) print/]) {
		await expect(page.getByText(question)).toBeVisible();
		await page.getByRole('button', { name: 'I don’t know yet' }).click();
	}
	const headline = page.getByRole('heading', { level: 1 });
	await expect(headline).toHaveText('Reading your answers…');
	await expect(headline).toBeFocused();
	assert.equal(await page.getByRole('button', { name: /^Start with/ }).count(), 0, 'no suggestion before every grade is in');
	release();
	await expect(headline).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await expect(headline).toBeFocused();
});

test('Back keeps the learner\'s answers, and only another map starts clean', async (t) => {
	const { page, posts } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('It stops at n == 0.');
	await page.getByRole('button', { name: 'Send answer' }).click();
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await page.getByRole('textbox', { name: 'Your answer' }).fill('half a thought');

	await page.getByRole('button', { name: 'Back' }).click();
	await expect(page.getByText('Your answer is kept.')).toBeVisible();
	// The kept answer is on its room's sheet, with what the check said of it.
	await page.getByRole('button', { name: 'Base case, start here, looks solid' }).click();
	await expect(page.getByRole('group', { name: 'Your answer in this room' })).toContainText('“It stops at n == 0.”');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'All questions' }).click();
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Carry on' }).click();
	// Placement goes on at the second question, with the first answer and the draft where they were.
	await expect(page.getByText(/factorial of 5/)).toBeVisible();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toHaveValue('half a thought');
	assert.deepEqual(await cardMarks(page), ['solid', 'here', 'open']);
	assert.equal(posts.length, 1, 'the kept answer is not sent again');

	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByText(/What does f\(3\) print/)).toBeVisible();
	await page.getByRole('button', { name: 'I don’t know yet' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'See where I stand' }).click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Base case, Recursive step and Call stack look solid. On to what comes next.');
	await page.getByRole('button', { name: 'Back' }).click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await openTopic(page, /Why can a positive test/);
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	assert.equal(await page.locator('.discovery-said').count(), 0);
	// The long course title is on the card's back in full, inside the card, with nothing cut off.
	await page.getByRole('button', { name: 'Turn over' }).click();
	await expect(page.locator('.question-card-source')).toHaveText(`Follows ${curatedLibrary().find((entry) => entry.id === 'base-rates').source}`);
	assert.ok(await page.locator('.question-card-source').evaluate((line) => {
		const [card, box] = [line.closest('.question-card').getBoundingClientRect(), line.getBoundingClientRect()];
		return line.scrollHeight <= line.clientHeight + 1 && box.left >= card.left && box.right <= card.right && box.bottom <= card.bottom;
	}), 'the source fits on the card');
});

test('a stone on the question card lifts its room\'s sheet, and Escape or Map puts it back', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /Why can a positive test/);
	const stone = page.getByRole('button', { name: 'Counting cases', exact: true });
	assert.ok((await stone.boundingBox()).height >= 44, 'a stone takes a 44px tap');
	await stone.click();
	const sheet = page.locator('.skill-map-sheet');
	await expect(sheet.getByRole('heading', { level: 3, name: 'Counting cases' })).toBeFocused();
	await expect(sheet.locator('.skill-map-can')).toHaveText(curatedLibrary().find((entry) => entry.id === 'base-rates').rooms[2].canDo);
	await expect(sheet).toContainText('Room 3 of 7');
	// The card under the sheet is out of reach until the sheet is put back, and the ways on stay.
	await expect(page.locator('.question-card')).toHaveAttribute('inert', '');
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(stone).toBeFocused();
	await stone.click();
	await sheet.getByRole('button', { name: 'Map' }).click();
	await expect(sheet).toHaveCount(0);
	// The room to begin in says so on its sheet, and the goal says it is the goal.
	await page.getByRole('button', { name: 'Base rate, start here' }).click();
	await expect(sheet).toContainText('Start here');
	await page.keyboard.press('Escape');
	await page.getByRole('button', { name: 'Judge new evidence, goal' }).click();
	await expect(sheet).toContainText('Comes after every other room.');
});

test('the card pressed on the deck is the card that opens: it lands as a deck card, opens to its map, and All questions shuts it and sets it back', async (t) => {
	const { page } = await openApp(t, { motion: true });
	const supported = await page.evaluate(() => 'startViewTransition' in document);
	const pressed = page.locator('.discovery-card:visible', { hasText: /How can a function solve a problem/ });
	const deck = await pressed.evaluate((card) => ({ width: card.offsetWidth, height: card.offsetHeight }));
	// Every height the question card takes, from the frame it lands.
	await page.evaluate(() => {
		window.cardHeights = [];
		const look = () => { const card = document.querySelector('.question-card'); if (card) window.cardHeights.push(Math.round(card.getBoundingClientRect().height)); requestAnimationFrame(look); };
		requestAnimationFrame(look);
	});
	await pressed.click();
	const card = page.locator('.question-card');
	await expect(card.getByRole('heading', { level: 1 })).toBeFocused();
	// On a phone the card keeps the deck card's width, so the carry moves it and does not resize it.
	assert.equal(await card.evaluate((element) => element.offsetWidth), deck.width);
	await expect(card).not.toHaveAttribute('data-shut');
	await expect.poll(() => page.evaluate(() => document.querySelector('.question-card').getAnimations({ subtree: true }).length)).toBe(0);
	const heights = await page.evaluate(() => window.cardHeights);
	assert.ok(heights.at(-1) > deck.height + 100, `the open card is ${heights.at(-1)}px tall`);
	assert.equal(heights[0], deck.height, 'the card lands the size of the deck card it was');
	assert.ok(heights.every((height, index) => index === 0 || height >= heights[index - 1]), `the card only grows as it opens: ${heights}`);
	await expect(page.getByRole('button', { name: /^Base case, start here/ })).toBeVisible();
	// Put back: the card shuts to a deck card before it leaves, and the same card is in front of the deck, with focus.
	await page.evaluate(() => { window.cardHeights = []; });
	await page.getByRole('button', { name: 'All questions' }).click();
	await expect(front(page)).toContainText('How can a function solve a problem by calling itself?');
	await expect(front(page)).toBeFocused();
	await expect(front(page)).toHaveAttribute('data-carried', '');
	if (supported) assert.equal((await page.evaluate(() => window.cardHeights)).at(-1), deck.height, 'the card shut to a deck card before it went back');
	// A press while the card is still on its way works: nothing waits for the motion.
	await front(page).click();
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	await expect(page.getByRole('textbox', { name: 'Your answer' })).toBeFocused();
});
