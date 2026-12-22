import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { Hono } from 'hono';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedAtHome, curatedFor, curatedLibrary } from '../src/learning/curated-maps.ts';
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

async function openApp(t, { viewport = { width: 390, height: 844 }, due, title, source = recursion, shape = (view) => view, library = false, colorScheme = 'light' } = {}) {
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
	// As the map route sends a library map: its course, and the Home card's field and question.
	const view = () => shape({ ...mapView(source.map, due?.checks ?? []), id: home, title: saved.title ?? 'Recursion', course: 'Harvard CS50x',
		field: source.field, hook: source.hook });
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered', library } });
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

async function openMap(page) {
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

// Map cards build, 2026-12-14: the map page read its map again on every open and showed "Loading your map…" with no
// drawing until the read came back, then pushed its foot down the page (layout shift up to 0.08 on a phone with the
// read 700 ms late). The page opens on the map the rail already holds and reads it again behind it.
test('the map page opens on the map the rail already holds, without waiting for a slow read', async (t) => {
	const { page } = await openApp(t);
	await expect(page.locator('.map-strip:visible, .map-rail:visible').first()).toBeVisible();
	let asked = 0;
	let answered = 0;
	await page.route((url) => url.pathname.endsWith('/map'), async (route) => {
		asked += 1;
		await new Promise((done) => setTimeout(done, 3000));
		await route.fallback();
		answered += 1;
	});
	await openMap(page);
	await expect(page.locator('#skill-map-dialog .skill-map-graph')).toBeVisible({ timeout: 1000 });
	await expect(page.locator('#skill-map-summary')).not.toHaveText('Loading your map…');
	await expect.poll(() => asked, { message: 'the page still reads the map again' }).toBeGreaterThan(0);
	await expect.poll(() => answered >= asked, { timeout: 8000 }).toBe(true);
	await expect(page.locator('#skill-map-dialog .skill-map-graph')).toBeVisible();
});

// Map cards build, step 4 (2026-12-14): the map page is the card the learner picked on Home. A head gives the map's
// field and size over a rule, as the Home card does, and the map's question sits on ruled lines over the drawing, with
// the legend and the map's course on the same card. A map Socratink drafted has no field or question: its head gives
// the size alone. Failure cases: the page opens on a bare drawing that no longer reads as the card it came from; the
// question pushes the drawing under the pinned key on a short phone.
test('the map page is the map\'s card: field and size head it, and its question sits over the drawing', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 390, height: 659 } });
	await openMap(page);
	const card = page.locator('#skill-map-dialog .skill-map-card');
	await expect(card.locator('.skill-map-band > *')).toHaveText(['Computer science', 'All 7 rooms']);
	await expect(card.locator('.skill-map-question')).toHaveText(recursion.hook);
	assert.match(await card.locator('.skill-map-question').evaluate((p) => getComputedStyle(p).backgroundImage), /linear-gradient/, 'the question sits on ruled lines');
	// No legend or notes under the drawing (map page redesign, 2026-12-17): each mark is named in words beside its room,
	// and the map's source is credited once, on its All rooms face.
	await expect(card.locator('.skill-map-legend, .skill-map-note')).toHaveCount(0);
	const at = await page.locator('#skill-map-dialog').evaluate((dialog) => Object.fromEntries(['.skill-map-band', '.skill-map-question', '.skill-map-graph', '.skill-map-bar']
		.map((selector) => [selector.slice(11), dialog.querySelector(selector).getBoundingClientRect().toJSON()])));
	assert.ok(at.band.bottom <= at.question.top && at.question.bottom <= at.graph.top, 'head, question, then the drawing');
	assert.ok(at.graph.bottom <= at.bar.top, `the whole drawing shows above the pinned key (drawing ends at ${at.graph.bottom}, key at ${at.bar.top})`);
	await card.locator('#skill-map-face').click();
	await expect(page.locator('#skill-map-dialog .skill-map-course')).toHaveText('Rooms from Harvard CS50x.');
	// The map's status line follows its card, for a screen reader; on screen the drawing says it.
	await expect(page.locator('#skill-map-summary')).toHaveClass(/sr-only/u);
	assert.ok(await page.locator('#skill-map-summary').evaluate((summary) => Boolean(summary.compareDocumentPosition(document.querySelector('.skill-map-card')) & Node.DOCUMENT_POSITION_PRECEDING)),
		'the status line comes after the card');
});

test('a map Socratink drafted wears the same card, headed by its size alone', async (t) => {
	const { page } = await openApp(t, { shape: ({ field, hook, course, ...view }) => view });
	await openMap(page);
	const card = page.locator('#skill-map-dialog .skill-map-card');
	await expect(card.locator('.skill-map-band > *')).toHaveText(['All 7 rooms']);
	await expect(card.locator('.skill-map-question')).toHaveCount(0);
	await expect(card.locator('.skill-map-graph')).toBeVisible();
	await expect(card.locator('.skill-map-note')).toHaveCount(0);
});

// Map cards build, step 7 (2026-12-15): the card's size turns it over to All rooms: every room the learner can see in
// words, grouped by what to do there, each with what it asks. Rooms past the frontier are counted, and the map's goal
// closes the list. A row picks its room as its stone on the drawing does. Failure cases: a room's name and what it asks
// can be read only one tap at a time; the drawing's keys stay in the tab order behind the list; a row tap moves the
// page or does not reach the pinned key; the switch moves out from under the finger.
test('the map card turns over to All rooms: every room in words, and a row picks its room where it stands', async (t) => {
	const { page } = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const face = dialog.locator('#skill-map-face');
	await expect(face).toHaveText('All 7 rooms');
	const top = async (locator) => (await locator.boundingBox()).y;
	const before = await top(face);
	await face.click();
	await expect(face).toHaveText('Map');
	assert.ok(Math.abs((await top(face)) - before) <= 1, 'the switch keeps its place as the card turns');
	await expect(dialog.locator('.skill-map-graph')).toHaveCount(0);
	const rows = dialog.locator('.skill-map-rows');
	await expect(rows.locator('h3')).toHaveText(['Open doors', 'Suggested later', 'Unexplored']);
	await expect(rows.locator('li')).toHaveText([
		'Base caseName the case where a recursion stops, and say why it must exist',
		'Recursive stepShrink a problem into a smaller case of the same problem',
		'Write a recursion · GoalWrite and defend a recursive function for a new problem',
		'4 more roomsNamed once a door to them opens.']);
	await expect(rows.locator('.skill-map-goal')).toHaveText('GoalWrite and trace recursive functions');
	// The room the page opened on is the chosen row; another row turns the card to that room's back (map page redesign,
	// 2026-12-17). Focus goes to the room's name, so a screen reader says which room the card turned to (map page
	// dogfood, 2026-12-17: it said only "Map, button"), and the switch, which keeps its place, leads back to the list.
	await expect(rows.getByRole('button', { pressed: true })).toHaveAccessibleName(/^Base case/);
	await rows.locator('li[data-id="recursive-step"] button').click();
	await expect(dialog.locator('.skill-map-details h3')).toHaveText('Recursive step');
	await expect(dialog.locator('.skill-map-details h3')).toBeFocused();
	await expect(face).toHaveText('All 7 rooms');
	assert.ok(Math.abs((await top(face)) - before) <= 1, 'the switch keeps its place on the room\'s back');
	// Back to the list it came from, with focus on the row it opened.
	await face.click();
	await expect(rows.locator('li[data-id="recursive-step"] button')).toBeFocused();
	// The switch then turns the list to the drawing, with the pick kept.
	await face.click();
	await expect(dialog.locator('.skill-map-rows, .skill-map-details')).toHaveCount(0);
	await expect(dialog.locator('.skill-map-graph button[aria-pressed="true"]')).toHaveAccessibleName(/^Recursive step/);
	// From the drawing a room's back leads back to the drawing, to the stone it opened, so a keyboard learner does not
	// Tab through the drawing again.
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	await expect(face).toHaveText('Map');
	await face.click();
	await expect(dialog.locator('.skill-map-graph button[aria-pressed="true"]')).toBeFocused();
});

// Map page dogfood (2026-12-17): the goal's back said "Comes after every other room" over a filled "Practice this room",
// so the page said "not yet" and "go" at once. A room that comes after rooms not yet cleared still opens, from a pencil;
// the filled key stays for a room the learner can work on now. The list also kept a due room that is the learner's own
// under "You are here" with no word that it was due.
test('a room that comes after uncleared rooms opens from a pencil, and the list says when the learner\'s own room is due', async (t) => {
	const { page } = await openApp(t, { due: await placedRooms(t), shape: (view) => ({ ...view, rooms: view.rooms.map((room) => ({ ...room, here: room.id === 'base-case' })) }) });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const bar = dialog.locator('.skill-map-bar');
	await expect(bar.locator('#skill-map-practice')).toHaveClass(/maps-primary/u);
	await dialog.locator('.skill-map-graph li[data-goal] button').click();
	await expect(dialog.locator('.skill-map-details')).toContainText('Comes after every other room.');
	await expect(bar.locator('#skill-map-practice')).toHaveText('Study this room');
	await expect(bar.locator('#skill-map-practice')).toHaveClass(/maps-manage/u);
	await expect(bar.locator('.maps-primary')).toHaveCount(0);
	await dialog.locator('#skill-map-face').click();
	await dialog.locator('#skill-map-face').click();
	const own = dialog.locator('.skill-map-rows li[data-id="base-case"]');
	await expect(own.locator('.skill-map-row-due')).toHaveText('Ready to check');
});

/** WCAG contrast of a card's face, and of its edge drawn over the face, against the page behind it. */
function cardLift(page, card, behind) {
	return page.evaluate(([card, behind]) => {
		const rgb = (value) => {
			const n = (value.match(/-?[\d.]+/g) ?? []).map(Number);
			return value.startsWith('color(') ? [n[0] * 255, n[1] * 255, n[2] * 255, n[3] ?? 1] : [n[0], n[1], n[2], n[3] ?? 1];
		};
		const over = ([r, g, b, a], [r2, g2, b2]) => [r * a + r2 * (1 - a), g * a + g2 * (1 - a), b * a + b2 * (1 - a)];
		const lum = (c) => c.map((v) => v / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
		const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
		const page = over(rgb(getComputedStyle(document.querySelector(behind)).backgroundColor), [255, 255, 255]);
		const style = getComputedStyle(document.querySelector(card));
		const face = over(rgb(style.backgroundColor), page);
		return { face: +ratio(face, page).toFixed(2), edge: +ratio(over(rgb(style.borderTopColor), face), page).toFixed(2) };
	}, [card, behind]);
}

// Map cards build, step 8 (2026-12-15): in dark a card has no shadow to lift it, and the map's card read flat on the
// desk (face 1.11:1 against the page, Astra). The map deck's face (the map page, Your maps) now sits a step lighter in
// dark. Failure case: the dark card's face or edge melts into the page.
test('in dark, the map\'s card and the shelf\'s cards lift off the page', async (t) => {
	const { page } = await openApp(t, { colorScheme: 'dark', library: true });
	await openMap(page);
	const map = await cardLift(page, '#skill-map-dialog .skill-map-card', '#skill-map-dialog');
	assert.ok(map.face >= 1.25 && map.edge >= 1.5, `the map's card stands off the page (face ${map.face}:1, edge ${map.edge}:1)`);
	await openShelf(page);
	await expect(page.locator('#maps-list .maps-book')).toBeVisible();
	for (const card of ['#maps-list .maps-book', '#maps-library .maps-question']) {
		const lift = await cardLift(page, card, '#maps-dialog');
		assert.ok(lift.face >= 1.25 && lift.edge >= 1.5, `${card} stands off the page (face ${lift.face}:1, edge ${lift.edge}:1)`);
	}
});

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
	await expect(news).toHaveText('Recursion for my exam is back in Your maps.');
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

// Map cards build, step 5 (2026-12-15): the shelf showed each map as a bare cover with its name and a count, and
// the library as a row that scrolled sideways, so on a phone a card the keyboard reached could sit off the screen.
// Now each map is the card its page opens on: its cover and the room to work in, over a band with its name and
// field; a library map shows its question side on ruled lines. Cards stack, and each shows keyboard focus.
test('each map on the shelf is a card that says where to work next, and the library shows its questions', async (t) => {
	const { page } = await openApp(t, { library: true });
	await openMap(page);
	await page.locator('#skill-map-switch').click();
	await page.getByRole('button', { name: 'Your maps', exact: true }).click();
	const card = page.locator('#maps-list .maps-book');
	await expect(card).toHaveCount(1);
	await expect(card.locator('.maps-band > *')).toHaveText(['Recursion', 'Computer science']);
	await expect(card.locator('.maps-where > *')).toHaveText(['Start here', 'Base case', '7 rooms']);
	const parts = await card.evaluate((button) => ({ band: button.querySelector('.maps-band').getBoundingClientRect().toJSON(),
		face: button.querySelector('.maps-face').getBoundingClientRect().toJSON(), first: button.firstElementChild.className }));
	assert.ok(parts.band.top >= parts.face.bottom - 1, 'the band sits at the card\'s foot');
	assert.equal(parts.first, 'maps-band', 'a screen reader hears the map\'s name first');
	const questions = page.locator('#maps-library .maps-question');
	await expect(questions).toHaveCount(4);
	const utilitarianism = curatedLibrary().find((entry) => entry.id === 'utilitarianism');
	const side = page.locator('#maps-library li[data-library="utilitarianism"] .maps-question');
	await expect(side.locator('.maps-question-hook')).toHaveText(utilitarianism.hook);
	await expect(side.locator('.maps-band > *')).toHaveText([utilitarianism.topic, utilitarianism.field]);
	await expect(side.locator('.maps-quiet')).toHaveText(`${utilitarianism.course} · 7 rooms`);
	assert.match(await side.locator('.maps-question-hook').evaluate((hook) => getComputedStyle(hook).backgroundImage), /linear-gradient/, 'the question sits on ruled lines');
	// Every card on the page is in view when the keyboard reaches it, and shows a ring.
	for (const target of [card, ...(await questions.all())]) {
		await target.focus();
		await page.keyboard.press('Shift+Tab');
		await page.keyboard.press('Tab');
		const seen = await target.evaluate((button) => {
			const r = button.getBoundingClientRect();
			const style = getComputedStyle(button);
			return { inView: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, ring: `${style.outlineStyle} ${style.outlineWidth}` };
		});
		assert.deepEqual(seen, { inView: true, ring: 'solid 2px' }, 'a card the keyboard reaches is in view, with a ring');
	}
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
// drawing and the room's Practice key sat a scroll below it, under the map's Rename and Archive. Map cards build,
// 2026-12-14: the drawing leads and the room's key stays pinned at the foot of the screen. Map page redesign, 2026-12-17
// (Jon: "so much chrome and noise"): the map's tools sit behind one key in the head, and a tapped room turns the card to
// its back, with the key still at the screen's foot.
for (const height of [844, 659]) {
	test(`on a ${height}px phone the map leads, the room's key stays in reach, and the map's tools sit in the head`, async (t) => {
		const { page } = await openApp(t, { viewport: { width: 390, height } });
		await openMap(page);
		const practice = page.locator('#skill-map-practice');
		await expect(practice).toBeVisible();
		const graph = await page.locator('.skill-map-graph').boundingBox();
		assert.ok(graph.y < height / 2, `the drawing starts in the top half of the screen (at ${graph.y})`);
		assert.ok(await page.locator('#skill-map-tools').evaluate((key) => Boolean(key.closest('.sheet-head'))), 'Manage map sits in the head');
		const uncovered = (locator) => locator.evaluate((el) => {
			const r = el.getBoundingClientRect();
			const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
			return r.top >= 0 && r.bottom <= innerHeight && Boolean(at) && el.contains(at);
		});
		assert.ok(await uncovered(practice), 'the key shows whole, with nothing over it, before a scroll');
		// The pinned key reaches the screen's last row of pixels: the page never shows in a strip under it.
		const flush = () => page.evaluate(() => Boolean(document.elementFromPoint(innerWidth / 2, innerHeight - 2)?.closest('.skill-map-bar')));
		assert.ok(await flush(), 'nothing shows under the pinned key');
		await page.locator('#skill-map-dialog').evaluate((dialog) => { dialog.scrollTop = (dialog.scrollHeight - dialog.clientHeight) / 2; });
		assert.ok(await flush(), 'nothing shows under the pinned key halfway down the page');

		// A room tapped in the drawing lifts its back over the card: its title in view, and its key still at the foot.
		await page.getByRole('button', { name: /^Write a recursion, goal/ }).click();
		const heading = page.locator('.skill-map-details h3');
		await expect(heading).toHaveText('Write a recursion');
		await expect(page.locator('.skill-map-deck > .skill-map-card[inert] .skill-map-graph')).toHaveCount(1);
		assert.ok(await uncovered(heading), 'the room\'s title shows clear of the pinned key');
		assert.ok(await uncovered(practice), 'the key stays in reach on the room\'s back');
		assert.ok(await flush(), 'the key rests on the screen\'s foot on the room\'s back');
	});
}

/** Share of each pixel row, in a strip from 3px above the bottom of `name` to 6px under it, that differs from the
 * strip's most common colour (the card's face). A 2px rule under the name fills its rows edge to edge; letters never do. */
async function ruleRows(page, name) {
	const box = await name.boundingBox();
	const png = await page.screenshot({ clip: { x: Math.round(box.x), y: Math.round(box.y + box.height) - 3, width: Math.round(box.width), height: 9 } });
	return page.evaluate(async (base64) => {
		const image = new Image();
		image.src = `data:image/png;base64,${base64}`;
		await image.decode();
		const canvas = Object.assign(document.createElement('canvas'), { width: image.width, height: image.height });
		const context = canvas.getContext('2d');
		context.drawImage(image, 0, 0);
		const { data } = context.getImageData(0, 0, image.width, image.height);
		const colour = (i) => [data[i], data[i + 1], data[i + 2]];
		const counts = new Map();
		for (let i = 0; i < data.length; i += 4) counts.set(colour(i).join(), (counts.get(colour(i).join()) ?? 0) + 1);
		const face = [...counts].sort((a, b) => b[1] - a[1])[0][0].split(',').map(Number);
		const rows = [];
		for (let y = 0; y < image.height; y += 1) {
			let marked = 0;
			for (let x = 0; x < image.width; x += 1) {
				const [r, g, b] = colour((y * image.width + x) * 4);
				if (Math.abs(r - face[0]) + Math.abs(g - face[1]) + Math.abs(b - face[2]) > 90) marked += 1;
			}
			rows.push(marked / image.width);
		}
		return rows;
	}, png.toString('base64'));
}

// Final dogfood, 2026-12-15: a tapped room showed no mark on the map. DESIGN.md marks the chosen room with a 2px rule
// under its name, but the two-line clamp on room names (overflow: hidden) clipped the underline: a one-line name showed
// nothing, a two-line name underlined only its first line. Failure cases: no rule under a picked one-line name, or
// under the last line of a picked two-line name; a rule under a room that is not picked; the pick moves the name.
test('a picked room shows its rule under its whole name, one line or two, and the pick moves nothing', async (t) => {
	const long = 'Write and trace a recursion of your own, from the base case up';
	const { page } = await openApp(t, { shape: (view) => ({ ...view, rooms: view.rooms.map((room) => room.goal ? { ...room, title: long } : room) }) });
	await openMap(page);
	const goal = page.getByRole('button', { name: new RegExp(`^${long}, goal`) });
	const name = goal.locator('.skill-map-name');
	assert.ok((await name.boundingBox()).height > 30, 'the goal\'s long name takes two lines');
	assert.ok(Math.max(...await ruleRows(page, name)) < 0.5, 'no rule under a room that is not picked');
	const was = await goal.boundingBox();
	// A tap turns the card to the room's back (map page redesign, 2026-12-17); turned back, the drawing marks the pick.
	const toMap = page.locator('#skill-map-face');
	await goal.click();
	await toMap.click();
	await expect(goal).toHaveAttribute('aria-pressed', 'true');
	assert.ok(Math.max(...await ruleRows(page, name)) > 0.85, 'a rule runs under the last line of the picked two-line name');
	assert.deepEqual(await goal.boundingBox(), was, 'the pick moves nothing');
	// The words under a name ("Goal", "You are here") start below its rule: the first fix drew it on their tops (walk, 2026-12-15).
	const under = await goal.evaluate((button) => button.querySelector('.skill-map-here').getBoundingClientRect().top
		- button.querySelector('.skill-map-name').getBoundingClientRect().bottom);
	assert.ok(under >= 0, `the words under the name start ${under.toFixed(1)}px below its rule, not on it`);
	const step = page.locator('.skill-map-graph button', { hasText: /^Base case/ });
	await step.click();
	await toMap.click();
	await expect(step).toHaveAttribute('aria-pressed', 'true');
	assert.ok(Math.max(...await ruleRows(page, step.locator('.skill-map-name'))) > 0.85, 'a rule runs under a picked one-line name');
	assert.ok(Math.max(...await ruleRows(page, name)) < 0.5, 'the rule leaves the room no longer picked');
});

// Final dogfood of the map cards (2026-12-15): words and the map card scrolling under the pinned key stopped at its
// hairline like a cut. The page now fades into the key's paper just above it, as Home's shut bar does.
test('the pinned key fades the page into its paper above it, and taps pass through the fade', async (t) => {
	const { page } = await openApp(t);
	await openMap(page);
	const fade = await page.locator('.skill-map-bar').evaluate((bar) => {
		const before = getComputedStyle(bar, '::before');
		return { image: before.backgroundImage, height: parseFloat(before.height), events: before.pointerEvents,
			paper: getComputedStyle(bar).backgroundColor, barTop: bar.getBoundingClientRect().top };
	});
	assert.match(fade.image, /^linear-gradient\(/, 'a gradient sits over the page above the key');
	assert.ok(fade.image.endsWith(`${fade.paper})`), `it ends in the key's own paper (${fade.image})`);
	assert.ok(fade.height >= 16, `tall enough to read as an edge (${fade.height}px)`);
	assert.equal(fade.events, 'none', 'taps on the page under the fade still land');
});

// Final dogfood of the map cards (2026-12-15): with the learner's own room picked the page said "You are here" three
// times (under the room, over its facts, on its key), the facts ended on "New conversation. It counts on this map." with
// the key it spoke of pinned elsewhere, and two links both read "Your words": the room's and the whole map's.
test('a picked room says its state once on each face: on its key over the drawing, on the band of its back', async (t) => {
	const { page } = await openApp(t, { shape: (view) => ({ ...view, rooms: view.rooms.map((room) => ({ ...room, here: room.id === 'base-case' })) }) });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	await expect(dialog.locator('.skill-map-bar-room')).toHaveText('Base case · You are here');
	await expect(dialog.getByText('You are here', { exact: true })).toHaveCount(2);
	await expect(dialog.locator('.skill-map-room[data-here] .skill-map-here')).toHaveText('You are here');
	await expect(dialog.locator('.skill-map-kicker')).toHaveCount(0);
	// On the room's back, the band says it and the key no longer names the room (map page redesign, 2026-12-17). The back
	// is a sheet lifted over the drawing (paper map card, 2026-12-18): the drawing under it is inert, so the page says it once.
	await dialog.locator('.skill-map-room[data-here] button').click();
	await expect(dialog.locator('.skill-map-details h3')).toHaveText('Base case');
	await expect(dialog.locator('.skill-map-sheet .skill-map-kicker')).toHaveText('You are here');
	await expect(dialog.locator('.skill-map-bar-room')).toHaveCount(0);
	await expect(dialog.locator('.skill-map-deck > .skill-map-card[inert] .skill-map-graph')).toHaveCount(1);
	await expect(dialog.locator('.skill-map-sheet').getByText('You are here', { exact: true })).toHaveCount(1);
	// No line explains the key: its words say what it does.
	await expect(dialog.locator('.skill-map-practice')).toHaveCount(0);
});

// Final dogfood of the map cards (2026-12-15, also on main): "Manage map" sat about 3px right of the foot's other links
// and a size smaller. Map page redesign (2026-12-17): it is one quiet key in the head, 44px to the finger, and its row's
// pencils start on the column's edge at the links' size.
test('Manage map is one quiet key in the head, and its row lines up with the column at the links\' size', async (t) => {
	const { page } = await openApp(t);
	await openMap(page);
	const tools = page.locator('#skill-map-tools');
	const box = await tools.boundingBox();
	assert.ok(box.width >= 44 && box.height >= 44, `the key is a finger's size (${box.width}x${box.height})`);
	await tools.click();
	const placed = await page.locator('#skill-map-tool-row').evaluate((row) => {
		const rename = [...row.querySelectorAll('button')].find((button) => button.textContent === 'Rename');
		const range = document.createRange();
		range.selectNodeContents(rename);
		const probe = row.appendChild(Object.assign(document.createElement('button'), { className: 'skill-map-all', textContent: 'Your words' }));
		const edge = row.closest('.skill-map-page').getBoundingClientRect().left;
		const sizes = [getComputedStyle(rename).fontSize, getComputedStyle(probe).fontSize];
		probe.remove();
		return { text: range.getBoundingClientRect().left, edge, sizes };
	});
	assert.ok(Math.abs(placed.text - placed.edge) < 0.5, `Rename starts on the column's edge (${placed.text} and ${placed.edge})`);
	assert.equal(placed.sizes[0], placed.sizes[1], 'at the links\' size');
});

test('a due room says Ready to check on its key over the drawing and on the band of its back, and its words link names the room\'s words', async (t) => {
	const { page } = await openApp(t, { due: await placedRooms(t) });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	await expect(dialog.locator('.skill-map-bar-name')).toHaveText('Base case');
	await expect(dialog.locator('.skill-map-bar-state')).toHaveText('Ready to check');
	await expect(dialog.locator('.skill-map-kicker')).toHaveCount(0);
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	await expect(dialog.locator('.skill-map-details h3')).toHaveText('Base case');
	await expect(dialog.locator('.skill-map-card .skill-map-kicker')).toHaveText('Ready to check');
	await expect(dialog.locator('.skill-map-card .skill-map-kicker')).toHaveAttribute('data-due', 'true');
	// The band says it is due now, so the back gives no "Next check" line.
	await expect(dialog.locator('#skill-map-next-check')).toHaveCount(0);
	await expect(dialog.locator('#skill-map-words')).toHaveText('Your words here');
	await expect(dialog.locator('#skill-map-practice')).toHaveText('Check this room');
});

// Map page dogfood (2026-12-17, audit thread read of 266181c): a door pass alone never clears a room, so on a due room
// the filled key is the due check, the one thing that can clear it, and the door is a pencil under it.
test('on a due room the due check is the filled key and the door is a pencil', async (t) => {
	const { page } = await openApp(t, { due: await placedRooms(t), shape: (view) => ({ ...view, library: 'recursion',
		rooms: view.rooms.map((room) => (room.id === 'base-case' ? { ...room, door: 'untried' } : room)) }) });
	await openMap(page);
	const bar = page.locator('#skill-map-dialog .skill-map-bar');
	await expect(bar.locator('.maps-primary')).toHaveCount(1);
	await expect(bar.locator('#skill-map-practice')).toHaveText('Check this room');
	await expect(bar.locator('#skill-map-practice')).toHaveClass(/maps-primary/u);
	await expect(bar.getByRole('link', { name: 'Step up to the door' })).toHaveClass(/maps-manage/u);
});

// Final dogfood 2026-12-15, item 12: before any answer in a room was read, Your words said "Everything you wrote …,
// room by room", then showed no room and only a closed "Other things you wrote", over blank paper. Words with no room
// yet are all there is: they show open, and the line under the title says when rooms come. With rooms, as before.
test('Your words with no room yet shows what the learner wrote, open, and says when rooms come', async (t) => {
	const { page } = await openApp(t);
	const words = { submissionId: 'room-1', words: 'It stops when n is zero, which is the base case.', question: 'When does it stop?' };
	let journal = { title: 'Recursion', rooms: [], other: [words] };
	await page.route('**/journal', (route) => route.fulfill({ json: { journal } }));
	const open = async () => {
		await page.locator('#menu-trigger').click();
		await page.locator('#journal-trigger').click();
		await expect(page.locator('#journal-dialog')).toBeVisible();
	};
	await open();
	const sheet = page.locator('#journal-dialog');
	await expect(sheet.locator('#journal-summary')).toHaveText('What you wrote on your map for Recursion. It shows room by room once Socratink has read it.');
	await expect(sheet.getByText(words.words)).toBeVisible();
	await expect(sheet.locator('details.journal-other')).toHaveCount(0);
	await closeSheet(page, '#journal-dialog');

	const room = { id: 'base-case', title: 'Base case', goal: false, due: false,
		entries: [{ submissionId: 'room-2', words: 'When there is nothing left to split.', note: { mark: 'own' } }] };
	journal = { title: 'Recursion', rooms: [room], other: [words] };
	await open();
	await expect(sheet.locator('#journal-summary')).toHaveText('Everything you wrote on your map for Recursion, room by room.');
	await expect(sheet.getByText(room.entries[0].words)).toBeVisible();
	await expect(sheet.locator('details.journal-other')).not.toHaveAttribute('open');
	await expect(sheet.getByText(words.words)).toBeHidden();
});

/** A computed box-shadow as its layers, each with its inset flag and its x, y, blur and spread in px. */
function shadowLayers(value) {
	if (value === 'none') return [];
	return value.split(/,(?![^(]*\))/).map((layer) => {
		const [x, y, blur = 0, spread = 0] = layer.replace(/[a-z-]+\([^)]*\)/gi, '').match(/-?[\d.]+px/g).map(parseFloat);
		return { inset: /\binset\b/.test(layer), x, y, blur, spread };
	});
}

// Primary key, 2026-12-15 (Jon: "the primary buttons are still kind of not what i think they should be the raised
// looking ones", then picked "A: Solid ink, flat"). The forward key was stamped: a fine ring inside its ink, a paper
// gap around it, and a solid sheet under it that a press went 4px down onto. It is one flat face of ink now, lying on
// one soft shadow, and a press moves it 1px. Failure cases: the ring (an inset shadow) or the paper gap (a spread
// shadow) comes back; a hard sheet (a shadow with no blur) sits under the key; a press travels more than 1px.
test('the forward key is one flat face of ink: one soft shadow, no ring or sheet, and a press moves it 1px', async (t) => {
	const { page } = await openApp(t);
	const flat = async (key, name) => {
		const { shadow, travel } = await key.evaluate(async (element) => {
			// A key that has just turned on is still easing into its shadow.
			await Promise.all(element.getAnimations().map((animation) => animation.finished.catch(() => {})));
			const style = getComputedStyle(element);
			return { shadow: style.boxShadow, travel: style.getPropertyValue('--key-travel').trim() };
		});
		const layers = shadowLayers(shadow);
		assert.equal(layers.length, 1, `${name} lies on one shadow, not a ring, a gap and a sheet: ${shadow}`);
		const [{ inset, y, blur, spread }] = layers;
		assert.deepEqual({ inset, spread }, { inset: false, spread: 0 }, `${name} has no ring inside it and no gap around it: ${shadow}`);
		assert.ok(blur > 0 && y > 0 && y <= 2, `${name}'s shadow is soft and close, not a sheet under it: ${shadow}`);
		assert.equal(travel, '1px', `a press moves ${name} 1px`);
	};
	await page.locator('#message').fill('It stops at the base case.');
	const send = page.getByRole('button', { name: 'Send message', exact: true });
	await expect(send).toBeEnabled();
	await flat(send, 'Send');
	await openMap(page);
	await flat(page.locator('#skill-map-practice'), 'the map page\'s key');
});

// Map cards build, 2026-12-14: rooms sat at fixed points with their names centred under them, 112px a row, so on a
// phone long names ran into their neighbours, and on Engineering AI agents the door from Context window to Retrieval
// ran under Workflow or agent. Names now fit the row they sit in, and a door turns in the strip under each row and
// crosses a row it skips at a free gap.
const agents = curatedAtHome(`${userId}:curated-ai-agents`);
const longNames = { 'base-case': 'Base case: where a recursion stops, and why it must',
	'recursive-step': 'Recursive step: shrinking the problem toward the base case', 'call-stack': 'The call stack, frame by frame, as calls return',
	'recursion-vs-loop': 'Recursion versus loops: choosing the clearer one', 'infinite-recursion': 'Infinite recursion and stack overflow errors',
	'merge-sort': 'Merge sort, split and merged back in order', 'write-recursion': 'Tail recursion, and why Python does not optimise tail calls' };
const crowded = [
	['Engineering AI agents', agents, (view) => ({ ...view, rooms: view.rooms.map((room) => room.id === 'agent-loop'
		? { ...room, state: 'open', here: true, visited: true, marks: ['own'] } : room) })],
	['every room named, names up to 60 characters', recursion, (view) => ({ ...view, rooms: view.rooms.map((room) => ({ ...room,
		state: room.state === 'fogged' ? 'later' : room.state, title: longNames[room.id], canDo: room.canDo ?? 'Explain it in your own words.' })) })],
];
for (const [name, source, shape] of crowded) {
	test(`on a phone no name overlaps another and no door runs under a room it does not enter: ${name}`, async (t) => {
		const { page } = await openApp(t, { source, shape });
		await openMap(page);
		await page.evaluate(() => document.fonts.ready);
		assert.deepEqual(await page.locator('.skill-map-graph').evaluate(mapFaults), { overlaps: [], under: [], loose: [] });
		// The pinned key's line names the room on one line, however long the name, so the key keeps its height.
		const line = await page.locator('.skill-map-bar-room').evaluate((p) => {
			const style = getComputedStyle(p);
			return p.offsetHeight / (parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.2);
		});
		assert.ok(line < 1.5, `the pinned key's room line takes ${line.toFixed(1)} lines`);
	});
}

/** Names or stones that overlap, doors that pass under a stone or name that is not one of their ends, and door ends
 * more than 1.5px from a stone's centre. */
function mapFaults(graph) {
	const rooms = [...graph.querySelectorAll('.skill-map-room')].map((li, index) => {
		const stone = li.querySelector('.skill-map-node').getBoundingClientRect();
		const label = li.querySelector('.skill-map-label');
		const lines = [];
		for (const part of label ? [...label.children].filter((child) => child.getClientRects().length) : []) {
			const box = part.getBoundingClientRect();
			const range = document.createRange();
			range.selectNodeContents(part);
			for (const r of range.getClientRects()) if (r.width > 0.5 && r.top < box.bottom - 1) lines.push({ l: r.left, t: r.top, r: r.right, b: Math.min(r.bottom, box.bottom) });
		}
		const text = lines.length ? { l: Math.min(...lines.map((r) => r.l)), t: Math.min(...lines.map((r) => r.t)), r: Math.max(...lines.map((r) => r.r)), b: Math.max(...lines.map((r) => r.b)) } : null;
		return { index, name: label?.querySelector('.skill-map-name')?.textContent ?? '(unexplored)', stone: { l: stone.left, t: stone.top, r: stone.right, b: stone.bottom }, text };
	});
	const boxes = rooms.flatMap((room) => [{ i: room.index, kind: 'stone', ...room.stone }, ...(room.text ? [{ i: room.index, kind: 'name', ...room.text }] : [])]);
	const overlaps = [];
	for (let a = 0; a < boxes.length; a += 1) for (let b = a + 1; b < boxes.length; b += 1) {
		const [p, q] = [boxes[a], boxes[b]];
		if (p.i !== q.i && p.l < q.r && q.l < p.r && p.t < q.b && q.t < p.b) overlaps.push(`${rooms[p.i].name} ${p.kind} x ${rooms[q.i].name} ${q.kind}`);
	}
	const under = new Set();
	const loose = [];
	for (const path of graph.querySelectorAll('svg path')) {
		const m = path.getScreenCTM();
		const length = path.getTotalLength();
		const at = (s) => { const p = path.getPointAtLength(s); return new DOMPoint(p.x, p.y).matrixTransform(m); };
		const nearest = (pt) => rooms.reduce((best, room) => {
			const d = Math.hypot((room.stone.l + room.stone.r) / 2 - pt.x, (room.stone.t + room.stone.b) / 2 - pt.y);
			return d < best.d ? { d, i: room.index } : best;
		}, { d: Infinity });
		const [a, z] = [nearest(at(0)), nearest(at(length))];
		if (a.d > 1.5 || z.d > 1.5) loose.push(`${rooms[a.i].name}-${rooms[z.i].name}`);
		for (let s = 0; s <= length; s += 1.5) {
			const pt = at(s);
			const box = boxes.find((each) => each.i !== a.i && each.i !== z.i && pt.x > each.l + 1 && pt.x < each.r - 1 && pt.y > each.t + 1 && pt.y < each.b - 1);
			if (box) { under.add(`${rooms[a.i].name}-${rooms[z.i].name} under ${rooms[box.i].name} ${box.kind}`); break; }
		}
	}
	return { overlaps, under: [...under], loose };
}

/** An open sheet's head: the title's type and first line, Done's box, the rule under the head and the sheet's top space. */
function sheetHead(page, dialog) {
	return page.locator(dialog).evaluate((root) => {
		const title = root.querySelector('[data-slot=dialog-title]');
		const head = title.parentElement;
		const done = head.querySelector(':scope > [id$="-close"]');
		const range = document.createRange();
		range.selectNodeContents(title.querySelector('.skill-map-switch-title') ?? title);
		const lines = [...range.getClientRects()].filter((rect) => rect.width > 1);
		const style = getComputedStyle(title);
		return { type: { family: style.fontFamily.split(',')[0].replaceAll('"', ''), size: style.fontSize, lineHeight: style.lineHeight, weight: style.fontWeight },
			head: head.getBoundingClientRect().toJSON(), title: title.getBoundingClientRect().toJSON(), done: done?.getBoundingClientRect().toJSON(),
			first: lines[0]?.toJSON(), lines: new Set(lines.map((rect) => Math.round(rect.top))).size,
			rule: getComputedStyle(head).borderBottomWidth, top: getComputedStyle(root).paddingTop,
			// What a screen reader hears as the sheet's description: the elements its aria-describedby names.
			described: (root.getAttribute('aria-describedby') ?? '').split(/\s+/).map((id) => id && document.getElementById(id)?.textContent.trim()).filter(Boolean).join(' ') };
	});
}

async function closeSheet(page, dialog) {
	await page.locator(`${dialog} [id$="-close"]`).click();
	await expect(page.locator(dialog)).toHaveCount(0);
}

// Expensive pass, fix 03 (2026-12-14): every sheet wears one header. Failure cases: on a phone a long map name pushes
// Done onto its own line under the title; the titles differ in size or line height from sheet to sheet; Done is 40px
// with a mouse on some sheets and 44px on others; only some full-page sheets have the head rule and the 6vh top space.
test('every sheet wears one header: a long map name wraps beside Done, and Done keeps one place and one height', async (t) => {
	const long = 'Base rates and test results';
	const { page } = await openApp(t, { title: long });
	const heads = {};
	await openMap(page);
	await expect(page.locator('#skill-map-dialog h2')).toHaveText(long);
	heads.map = await sheetHead(page, '#skill-map-dialog');
	assert.ok(heads.map.lines > 1, `the long name wraps in its own column at 390px (${heads.map.lines} line)`);
	// The title is still the switcher's key, with its name; its list opens on its own row under the title and Done.
	const key = page.getByRole('button', { name: long, exact: true });
	await key.click();
	await expect(key).toHaveAttribute('aria-expanded', 'true');
	const list = await page.locator('#skill-map-switcher').boundingBox();
	assert.ok(list && list.y >= heads.map.done.bottom, 'the switcher list opens under the head\'s first row');
	await page.locator('#skill-map-all').click();
	await expect(page.locator('#maps-dialog')).toBeVisible();
	heads.maps = await sheetHead(page, '#maps-dialog');
	await closeSheet(page, '#maps-dialog');
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	await expect(page.locator('#history-dialog')).toBeVisible();
	heads.history = await sheetHead(page, '#history-dialog');
	await closeSheet(page, '#history-dialog');
	await page.locator('#menu-trigger').click();
	await page.locator('#journal-trigger').click();
	await expect(page.locator('#journal-dialog')).toBeVisible();
	heads.words = await sheetHead(page, '#journal-dialog');
	await closeSheet(page, '#journal-dialog');
	await page.locator('#settings-trigger').click();
	await expect(page.locator('#settings-dialog')).toBeVisible();
	heads.settings = await sheetHead(page, '#settings-dialog');
	await closeSheet(page, '#settings-dialog');

	for (const [name, head] of Object.entries(heads)) {
		assert.deepEqual(head.type, heads.history.type, `${name}: the title is set like History's`);
		assert.equal(head.type.family, 'Newsreader', `${name}: a Newsreader title`);
		assert.ok(head.done, `${name}: Done is in the head`);
		assert.equal(head.done.height, 44, `${name}: Done is 44px with a mouse too`);
		assert.ok(Math.abs(head.done.right - head.head.right) <= 1, `${name}: Done keeps the trailing slot`);
		assert.ok(head.title.right <= head.done.left, `${name}: the title wraps in its own column, clear of Done`);
		const middle = head.done.top + head.done.height / 2;
		assert.ok(middle >= head.first.top && middle <= head.first.bottom, `${name}: Done sits beside the title's first line`);
		// Settings is a drawer with a grab bar, not a page: it keeps its frame and has no rule under its head.
		assert.equal(head.rule, name === 'settings' ? '0px' : '1px', `${name}: the head rule`);
		// Map cards build, 2026-12-15: a description with its own id left the sheet's aria-describedby on Radix's id,
		// which named nothing, so a screen reader heard no status line on four sheets.
		assert.ok(head.described, `${name}: its status line describes the sheet to a screen reader`);
	}

	// From 48rem every full-page sheet starts the same distance down the page.
	await page.setViewportSize({ width: 1440, height: 1080 });
	const tops = {};
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	tops.history = (await sheetHead(page, '#history-dialog')).top;
	await closeSheet(page, '#history-dialog');
	await page.locator('#menu-trigger').click();
	await page.locator('#journal-trigger').click();
	tops.words = (await sheetHead(page, '#journal-dialog')).top;
	await closeSheet(page, '#journal-dialog');
	await openMap(page);
	tops.map = (await sheetHead(page, '#skill-map-dialog')).top;
	await page.locator('#skill-map-switch').click();
	await page.locator('#skill-map-all').click();
	tops.maps = (await sheetHead(page, '#maps-dialog')).top;
	assert.deepEqual(tops, { history: '64.8px', words: '64.8px', map: '64.8px', maps: '64.8px' }, 'max(1.25rem, 6vh) on every full-page sheet');
});

// Map cards build, step 6 (2026-12-15): a sheet's focus trap loops Tab from its last control to its first, and Shift+Tab
// back, without scrolling, so on a long sheet the control it lands on sat off the screen and a keyboard learner saw no
// focus at all. Failure case: after the loop, the focused control is out of view.
test('Tab past a sheet\'s last control brings its first into view, and Shift+Tab brings back its last', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 390, height: 664 }, library: true });
	const focused = () => page.evaluate(() => {
		const control = document.activeElement;
		const box = control.getBoundingClientRect();
		return { control: control.id || control.textContent.trim().slice(0, 24), inView: box.top >= 0 && box.bottom <= innerHeight };
	});
	await openMap(page);
	for (const dialog of ['#skill-map-dialog', '#maps-dialog']) {
		if (dialog === '#maps-dialog') await openShelf(page);
		await expect(page.locator(dialog)).toBeVisible();
		// While the shelf loads, Done is its only control. Measure the loop after its cards arrive.
		if (dialog === '#maps-dialog') await expect(page.locator('#maps-library .maps-question').last()).toBeVisible();
		const controls = page.locator(`${dialog} :is(button, a[href], input):visible:not([disabled]):not([tabindex="-1"])`);
		const name = (control) => control.evaluate((each) => each.id || each.textContent.trim().slice(0, 24));
		const [first, last] = [await name(controls.first()), await name(controls.last())];
		await controls.last().focus();
		await page.keyboard.press('Tab');
		await expect.poll(focused, { message: `${dialog}: Tab past the last control loops to the first, in view` }).toEqual({ control: first, inView: true });
		await page.keyboard.press('Shift+Tab');
		await expect.poll(focused, { message: `${dialog}: Shift+Tab past the first control loops to the last, in view` }).toEqual({ control: last, inView: true });
	}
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

test('on a phone, Check this room opens on the room\'s question with an empty draft', async (t) => {
	const { page, posts } = await openApp(t, { due: await placedRooms(t) });
	await openMap(page);
	await page.getByRole('button', { name: 'Check this room', exact: true }).click();
	await expect(page.locator('#skill-map-dialog')).toHaveCount(0);
	const room = page.getByRole('region', { name: 'Room: Base case', exact: true });
	await expect(room).toHaveAttribute('aria-busy', 'false');
	await expect(room.locator('.room-opening-question')).toBeVisible();
	assert.equal(posts.find((post) => post.action === 'map/link')?.body.roomId, 'base-case');
	// The written question held back for a later day (due-check.ts), never the room's goal put as "Can you ...?".
	await expect(page.locator('.room-opening-question')).toHaveText(recursion.checks.get('base-case').at(-1).prompt);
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
	await expect(page.locator('.room-opening-question')).toHaveText(recursion.checks.get('recursive-step').at(-1).prompt);
	await expect(page.locator('#message')).toHaveValue('');
	assert.equal(posts.filter((post) => post.action === '').length, 0);
});

test('the offered check survives a failed map read but not a normal cover open', async (t) => {
	const { page, posts } = await openApp(t, { due: await placedRooms(t, ['base-case', 'recursive-step']) });
	await openMap(page);
	await openShelf(page);
	// A map opened from Your maps is read as itself (final dogfood, 2026-12-15: its "here" agrees with its card).
	await page.route(`**/${encodeURIComponent(home)}/map?whole=1`, (route) => route.abort('internetdisconnected'), { times: 1 });
	await page.locator('#maps-ready button').click();
	await expect(page.locator('#skill-map-summary')).toContainText('could not load');
	await page.locator('.skill-map-retry').click();
	const heading = page.locator('.skill-map-details h3');
	await expect(heading).toHaveText('Recursive step');
	await openShelf(page);
	await page.locator('.maps-book').click();
	// A normal open starts on the drawing, its key on the map's first room.
	await expect(page.locator('.skill-map-bar-name')).toHaveText('Base case');
	await expect(heading).toHaveCount(0);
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
	await page.route(`**/${encodeURIComponent(other.id)}/map?whole=1`, (route) => route.fulfill({ json: { map: other } }));
	await page.locator('#skill-map-switch').click();
	await page.locator('.skill-map-switch-map').click();
	await expect(page.locator('#skill-map-switch')).toHaveText(other.title);
	await expect(page.locator('.skill-map-bar-name')).toHaveText('Base case');
	await expect(heading).toHaveCount(0);
	assert.deepEqual(posts, []);
});

const roomShown = (page) => page.getByRole('region', { name: /^Room: / });
/** Holds each room link until the test lets it go, and says when its answer has reached the page. */
async function holdLinks(page) {
	const waiting = [];
	await page.route('**/map/link', async (route) => {
		await new Promise((resolve) => { waiting.push(resolve); });
		return route.fallback();
	});
	return async (press, leave) => {
		await press();
		await expect.poll(() => waiting.length).toBe(1);
		await leave();
		const answered = page.waitForResponse((response) => response.url().endsWith('/map/link'));
		waiting.pop()();
		await answered;
		await page.waitForTimeout(300);
		await expect(roomShown(page), 'the late room does not take the learner there').toHaveCount(0);
		await expect(page.getByText(/could not open|did not open/)).toHaveCount(0);
	};
}

// A slow room pulled the learner back after they had gone elsewhere (Astra, PR 641).
for (const [key, rooms] of [['Start the room', undefined], ['Start the check', ['base-case']], ['row', ['base-case', 'recursive-step']]]) {
	test(`Home's desk: another page calls off a room still opening (${key})`, async (t) => {
		const { page } = await openApp(t, { library: true, due: rooms && await placedRooms(t, rooms) });
		const start = key === 'row' ? page.locator('.home-desk-row') : page.getByRole('button', { name: new RegExp(`^${key}`) });
		const history = page.locator('#history-dialog');
		await (await holdLinks(page))(() => start.click(), async () => {
			await page.locator('#menu-trigger').click();
			await page.locator('#history-trigger').click();
			await expect(history).toBeVisible();
		});
		await expect(history).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(start).toBeEnabled();
		await expect(start).not.toHaveAttribute('aria-busy', 'true');
		await page.unroute('**/map/link');
		await start.click();
		await expect(roomShown(page)).toBeVisible();
	});
}

for (const [name, trigger, key, leave] of [
	['closing the map page', '#map-trigger', '#skill-map-practice', (page) => page.keyboard.press('Escape')],
	['picking another room', '#map-trigger', '#skill-map-practice', (page) => page.locator('.skill-map-room[data-id="recursive-step"] button').click()],
	['closing Your words', '#journal-trigger', '.journal-try', (page) => page.locator('#journal-close').click()],
]) {
	test(`${name} calls off a room still opening`, async (t) => {
		const { page } = await openApp(t, { due: await placedRooms(t) });
		await page.route('**/journal', (route) => route.fulfill({ json: { journal: { title: 'Recursion', other: [],
			rooms: [{ id: 'base-case', title: 'Base case', entries: [], due: true }] } } }));
		await page.locator('#menu-trigger').click();
		await page.locator(trigger).click();
		await (await holdLinks(page))(() => page.locator(key).click(), () => leave(page));
	});
}
