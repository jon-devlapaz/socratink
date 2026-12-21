import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect as baseExpect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { listingOf, mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// The map page's card as it turns, and what Escape closes, in a real browser with the server's routes scripted (as
// map-page.test.mjs, which is at its size limit). The turn test runs with motion on: the fault it guards shows only
// while the card swings.
const expect = baseExpect.configure({ timeout: 15_000 });
const userId = 'map-turn-test';
const home = `${userId}:curated-recursion`;
const recursion = curatedFor('recursion');
const view = { ...mapView(recursion.map, []), id: home, title: 'Recursion', course: 'Harvard CS50x', field: recursion.field, hook: recursion.hook };

async function openApp(t, { reducedMotion = 'reduce', hasTouch = false } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion, hasTouch, serviceWorkers: 'block' });
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) {
			return route.fulfill({ json: { maps: [{ ...listingOf(view, Date.now()), id: home, title: view.title, lastActiveAt: new Date().toISOString(), library: 'recursion' }] } });
		}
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
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await expect(page.locator('#skill-map-dialog')).toBeVisible();
}

// Phone dogfood of production (2026-12-17): after any card turn the doors came loose from their stones. The drawing was
// measured on screen while the turn still swung the card, so its size read 115 wide for a 332 wide map, and nothing
// measured it again once the card lay flat. Failure cases: the drawing after a turn differs from the first open; a
// door ends off its stone.
test('the doors meet their stones after the card turns, drawn as on the first open', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const face = dialog.locator('#skill-map-face');
	const drawing = async () => {
		await expect(dialog.locator('.skill-map-graph svg path').first()).toBeAttached();
		return dialog.locator('.skill-map-graph').evaluate(async (graph) => {
			// Read once the page is still: the turn and the page's own way in are over.
			for (let node = graph; node; node = node.parentElement) await Promise.all(node.getAnimations().map((animation) => animation.finished));
			await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
			const origin = graph.getBoundingClientRect();
			const svg = graph.querySelector('svg');
			return {
				viewBox: svg.getAttribute('viewBox'),
				size: [origin.width, origin.height].map((value) => Math.round(value)),
				doors: [...svg.querySelectorAll('path')].map((path) => path.getAttribute('d')),
				stones: [...graph.querySelectorAll('.skill-map-node')].map((stone) => {
					const box = stone.getBoundingClientRect();
					return [(box.left + box.right) / 2 - origin.left, (box.top + box.bottom) / 2 - origin.top];
				}),
			};
		});
	};
	const meets = ({ viewBox, size, doors, stones }, when) => {
		assert.deepEqual(viewBox.split(' ').map((value) => Math.round(Number(value))), [0, 0, ...size], `${when}, the drawing is the map's size`);
		for (const d of doors) {
			const numbers = d.match(/-?\d+(?:\.\d+)?/gu).map(Number);
			for (const [x, y] of [numbers.slice(0, 2), numbers.slice(-2)]) {
				assert.ok(stones.some(([stoneX, stoneY]) => Math.abs(stoneX - x) <= 1 && Math.abs(stoneY - y) <= 1), `${when}, a door ends on a stone (${x} ${y} in ${d})`);
			}
		}
	};
	const first = await drawing();
	assert.ok(first.doors.length > 0);
	meets(first, 'on the first open');
	// To All rooms and back.
	await face.click();
	await expect(dialog.locator('.skill-map-rows')).toBeVisible();
	await face.click();
	const afterList = await drawing();
	meets(afterList, 'after All rooms');
	assert.deepEqual(afterList, first, 'the drawing after All rooms is the first drawing');
	// To the picked room's back and back.
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	await expect(dialog.locator('.skill-map-details')).toBeVisible();
	await face.click();
	const afterRoom = await drawing();
	meets(afterRoom, 'after a room\'s back');
	assert.deepEqual(afterRoom, first, 'the drawing after a room\'s back is the first drawing');
	// The read leaves the turn as it found it: the card still swings in from its start.
	await face.click();
	const turn = await face.evaluate(async (button) => {
		button.click();
		// React draws the new face in a microtask after a scripted click.
		await Promise.resolve();
		return document.querySelector('.skill-map-card[data-face="map"]').getAnimations().map((animation) => ({ state: animation.playState, at: animation.currentTime }));
	});
	assert.equal(turn.length, 1);
	assert.equal(turn[0].state, 'running');
	assert.ok(turn[0].at < 100, `the turn is at its start (${turn[0].at} ms of 260)`);
	meets(await drawing(), 'after a turn read at its start');
});

// Phone dogfood of production (2026-12-17): Escape with the map's tools open closed the whole page. Escape closes what
// is open on the page first: the tools row, or the title's list of maps; the page closes when neither is open.
test('Escape closes the map\'s tools or the list of maps first, and the page only when neither is open', async (t) => {
	const page = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const tools = page.locator('#skill-map-tools');
	await tools.click();
	await expect(page.locator('#skill-map-tool-row')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#skill-map-tool-row')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(tools).toBeFocused();
	await expect(tools).toHaveAttribute('aria-expanded', 'false');
	// The list of maps under the title, the same.
	const title = page.locator('#skill-map-switch');
	await title.click();
	await expect(page.locator('#skill-map-switcher')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.locator('#skill-map-switcher')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(title).toBeFocused();
	// With neither open, Escape closes the page.
	await page.keyboard.press('Escape');
	await expect(dialog).toHaveCount(0);
});

// Failure case (interrupt-ui, 2026-12-17): a second turn inside the first one's 260ms began its swing from the
// start, so the card blinked from nearly flat (opacity 0.9) back to edge-on (0.35).
test('a card turned again mid-swing goes on from where the swing was', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	await page.locator('#skill-map-face').click();
	// Hold the first swing most of the way round, as a second tap finds it.
	const before = await page.evaluate(() => {
		const card = document.querySelector('.skill-map-card');
		const swing = card.getAnimations()[0];
		swing.pause();
		swing.currentTime = 200;
		return Number(getComputedStyle(card).opacity);
	});
	assert.ok(before > 0.8, `the held swing is nearly flat (opacity ${before})`);
	const after = await page.evaluate(async () => {
		document.getElementById('skill-map-face').click();
		await new Promise((done) => requestAnimationFrame(done));
		return Number(getComputedStyle(document.querySelector('.skill-map-card')).opacity);
	});
	assert.ok(after >= before - 0.1, `the next face starts where the swing was, not edge-on (opacity ${before}, then ${after})`);
	await expect(page.locator('.skill-map-card')).toHaveAttribute('data-face', 'map');
});

// Paper map card (Jon's Taste of the prototype, 2026-12-18: "its amazing. its what i wanted."): a tapped room's back is a
// sheet of paper lifted off its stone over the card, and put back onto the stone. Failure cases: the sheet appears full
// size with no lift; it lands away from where it rests; Escape closes the page instead of the sheet; focus is lost on the
// way back; the card stays inert after the sheet is put away.
test('a tapped room lifts off its stone as a sheet over the card, and Escape settles it back onto the stone', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const stone = dialog.locator('.skill-map-graph button[aria-pressed="true"]');
	const start = await stone.locator('.skill-map-node').boundingBox();
	const first = await stone.evaluate(async (button) => {
		button.click();
		// Two frames in, the sheet is small and near the stone it came from.
		await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
		const sheet = document.querySelector('.skill-map-sheet');
		const box = sheet.getBoundingClientRect();
		return { width: box.width, middle: [box.left + box.width / 2, box.top + box.height / 2], rest: sheet.offsetWidth };
	});
	assert.ok(first.width < first.rest * 0.5, `the sheet starts small (${Math.round(first.width)} of ${first.rest}px wide)`);
	const stoneMiddle = [start.x + start.width / 2, start.y + start.height / 2];
	assert.ok(Math.hypot(first.middle[0] - stoneMiddle[0], first.middle[1] - stoneMiddle[1]) < 120, 'the sheet starts at its stone');
	const sheet = dialog.locator('.skill-map-sheet');
	await expect(sheet).toHaveCSS('transform', 'none');
	await expect(dialog.locator('.skill-map-details h3')).toBeFocused();
	await expect(dialog.locator('.skill-map-deck > .skill-map-card[inert]')).toHaveCount(1);
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await expect(stone).toBeFocused();
	await expect(dialog.locator('.skill-map-card[inert]')).toHaveCount(0);
});

// With Reduce Motion the sheet is there at once, at rest, and put away at once.
test('with Reduce Motion a room\'s sheet shows at rest at once and goes at once', async (t) => {
	const page = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const frame = await dialog.locator('.skill-map-graph button[aria-pressed="true"]').evaluate(async (button) => {
		button.click();
		await new Promise((done) => requestAnimationFrame(done));
		const sheet = document.querySelector('.skill-map-sheet');
		return { transform: getComputedStyle(sheet).transform, opacity: getComputedStyle(sheet).opacity };
	});
	assert.deepEqual(frame, { transform: 'none', opacity: '1' });
	await dialog.locator('#skill-map-face').click();
	await expect(dialog.locator('.skill-map-sheet')).toHaveCount(0);
});

// The sheet follows a finger dragged down its band: let go a little way down, it settles back up; let go past a third of
// the way, it goes back onto its stone. A sideways swipe on the card turns it to All rooms.
test('a room\'s sheet follows a drag down and goes past a third of the way; a sideways swipe turns the card', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	const sheet = dialog.locator('.skill-map-sheet');
	await expect(sheet).toHaveCSS('transform', 'none');
	const band = await sheet.locator('.skill-map-band').boundingBox();
	const x = band.x + 24;
	const y = band.y + band.height / 2;
	const drag = async (distance) => {
		await page.mouse.move(x, y);
		await page.mouse.down();
		for (let step = 1; step <= 10; step++) await page.mouse.move(x, y + (distance * step) / 10);
		const held = await sheet.evaluate((element) => element.getBoundingClientRect().top);
		await page.waitForTimeout(120);
		await page.mouse.up();
		return held;
	};
	const rest = (await sheet.boundingBox()).y;
	const held = await drag(40);
	assert.ok(held > rest + 10, `the sheet follows the finger (${Math.round(held - rest)}px down)`);
	await expect(sheet).toHaveCSS('transform', 'none');
	await expect(sheet).toHaveCount(1);
	await drag(220);
	await expect(sheet).toHaveCount(0);
	// The card is the learner's again: a swipe to the left turns it to All rooms.
	const card = await dialog.locator('.skill-map-card').boundingBox();
	await page.mouse.move(card.x + card.width - 40, card.y + card.height / 2);
	await page.mouse.down();
	await page.mouse.move(card.x + 60, card.y + card.height / 2, { steps: 8 });
	await page.mouse.up();
	await expect(dialog.locator('.skill-map-rows')).toBeVisible();
	await expect(dialog.locator('.skill-map-details')).toHaveCount(0);
});

// Review of the paper map card (2026-12-18): after a swipe turned the card, the click that never came left the swipe
// marked, so the next keyboard Enter on a room did nothing. And a second Escape while the sheet settled did not close
// the page. Failure cases: Enter on a row after a swipe opens nothing; two quick Escapes leave the page open.
test('after a swipe, Enter on a room opens its sheet; a second Escape while the sheet settles closes the page', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const card = await dialog.locator('.skill-map-card').boundingBox();
	await page.mouse.move(card.x + card.width - 40, card.y + card.height / 2);
	await page.mouse.down();
	await page.mouse.move(card.x + 60, card.y + card.height / 2, { steps: 8 });
	await page.mouse.up();
	const row = dialog.locator('.skill-map-rows li[data-id="recursive-step"] button');
	await expect(row).toBeVisible();
	await row.focus();
	await page.keyboard.press('Enter');
	await expect(dialog.locator('.skill-map-sheet')).toHaveCount(1);
	await expect(dialog.locator('.skill-map-sheet')).toHaveCSS('transform', 'none');
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
});

// Matching the prototype (Jon, 2026-12-18: "Match it to what originally got built"): the card turns under the finger
// and the sheet comes down from anywhere on it while the page is at its top. Failure cases: the card does not move until
// let go; a short drag turns it anyway; a long one does not; with Reduce Motion the card moves under the finger; a drag
// in the sheet's middle does nothing; a drag with the page scrolled down pulls the sheet instead of scrolling.
test('the card turns under the finger and settles on or back; the sheet comes down from anywhere at the page top', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const box = await dialog.locator('.skill-map-card').boundingBox();
	const y = box.y + box.height / 2;
	const turn = async (distance, { hold } = {}) => {
		await page.mouse.move(box.x + box.width - 30, y);
		await page.mouse.down();
		await page.mouse.move(box.x + box.width - 30 - distance, y, { steps: 10 });
		const held = await dialog.locator('.skill-map-card').first().evaluate((card) => card.style.transform);
		if (hold) await page.waitForTimeout(hold);
		await page.mouse.up();
		return held;
	};
	assert.match(await turn(60, { hold: 150 }), /rotateY\(-\d/u, 'the card turns under the finger');
	await expect(dialog.locator('.skill-map-graph')).toBeVisible();
	await expect(dialog.locator('.skill-map-card').first()).toHaveJSProperty('style.transform', '');
	await expect(dialog.locator('.skill-map-rows')).toHaveCount(0);
	await turn(240);
	await expect(dialog.locator('.skill-map-rows')).toBeVisible();
	await expect(dialog.locator('.skill-map-graph')).toHaveCount(0);
	// Back to the drawing with the switch, then a room's sheet, pulled from its middle.
	await dialog.locator('#skill-map-face').click();
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	const sheet = dialog.locator('.skill-map-sheet');
	await expect(sheet).toHaveCSS('transform', 'none');
	const middle = await sheet.locator('.skill-map-can').boundingBox();
	await page.mouse.move(middle.x + 20, middle.y + 4);
	await page.mouse.down();
	await page.mouse.move(middle.x + 20, middle.y + 224, { steps: 10 });
	await page.mouse.up();
	await expect(sheet).toHaveCount(0);
});

test('with Reduce Motion a swipe turns the card at once, and nothing follows the finger', async (t) => {
	const page = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	const box = await dialog.locator('.skill-map-card').boundingBox();
	const y = box.y + box.height / 2;
	await page.mouse.move(box.x + box.width - 30, y);
	await page.mouse.down();
	await page.mouse.move(box.x + 60, y, { steps: 10 });
	assert.equal(await dialog.locator('.skill-map-card').first().evaluate((card) => card.style.transform), '');
	await page.mouse.up();
	await expect(dialog.locator('.skill-map-rows')).toBeVisible();
});

// QA of PR 599 (2026-12-18): opening a room swung the card in from -70° behind the lifting sheet, as the old turn did,
// where the prototype Jon tasted keeps the card still; and Done closed the whole page over an open sheet, where Escape
// puts the sheet back first. Failure cases: the card carries a rotation or a running animation while a sheet lifts;
// Done with a sheet open closes the page.
test('a room opens with the card still under its sheet, and Done puts the sheet back before it closes the page', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference' });
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	await page.evaluate(() => {
		window.cardMoves = [];
		const watch = (until) => {
			const card = document.querySelector('#skill-map-dialog .skill-map-card:not(.skill-map-sheet)');
			const moving = card && (getComputedStyle(card).transform !== 'none' || card.getAnimations().some((each) => each.playState === 'running'));
			if (moving) window.cardMoves.push(getComputedStyle(card).transform);
			if (performance.now() < until) requestAnimationFrame(() => watch(until));
		};
		window.watchCard = () => watch(performance.now() + 400);
	});
	await page.evaluate(() => window.watchCard());
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	await expect(dialog.locator('.skill-map-sheet')).toHaveCSS('transform', 'none');
	await page.waitForTimeout(450);
	assert.deepEqual(await page.evaluate(() => window.cardMoves), [], 'the card does not move while the sheet lifts');
	await page.locator('#skill-map-close').click();
	await expect(dialog.locator('.skill-map-sheet')).toHaveCount(0);
	await expect(dialog).toBeVisible();
	await page.locator('#skill-map-close').click();
	await expect(dialog).toBeHidden();
});

// Astra's review of PR 599 (2026-12-21): a second finger during a drag cleared the drag without settling the sheet, so
// lifting both fingers left it 90px down and tilted. And with Reduce Motion the sheet still moved, tilted and scaled
// under a drag. Failure cases: after two fingers lift the sheet keeps a transform; a cancelled touch puts the sheet
// away; with Reduce Motion the sheet carries a transform during a drag, or a long drag does not put it away at once.
test('a second finger or a cancelled touch puts a dragged sheet back to rest, never away', async (t) => {
	const page = await openApp(t, { reducedMotion: 'no-preference', hasTouch: true });
	// On a touch phone the home mark lies over the menu key's edge, so the keys are pressed as a screen reader would.
	await page.locator('#menu-trigger').evaluate((button) => button.click());
	await page.locator('#map-trigger').evaluate((button) => button.click());
	const dialog = page.locator('#skill-map-dialog');
	await expect(dialog).toBeVisible();
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').evaluate((button) => button.click());
	const sheet = dialog.locator('.skill-map-sheet');
	await expect(sheet).toHaveCSS('transform', 'none');
	const band = await sheet.locator('.skill-map-band').boundingBox();
	const x = band.x + 24;
	const y = band.y + band.height / 2;
	const cdp = await page.context().newCDPSession(page);
	const touch = (type, points) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points });
	const pull = async () => {
		await touch('touchStart', [{ x, y, id: 0 }]);
		for (let step = 1; step <= 9; step++) await touch('touchMove', [{ x, y: y + step * 10, id: 0 }]);
		assert.notEqual(await sheet.evaluate((element) => element.style.transform), '', 'the sheet follows the finger');
	};
	await pull();
	await touch('touchStart', [{ x, y: y + 90, id: 0 }, { x: x + 80, y: y + 40, id: 1 }]);
	await touch('touchEnd', []);
	await expect(sheet).toHaveCSS('transform', 'none');
	await expect(sheet).toHaveCount(1);
	await pull();
	for (let step = 10; step <= 22; step++) await touch('touchMove', [{ x, y: y + step * 10, id: 0 }]);
	await touch('touchCancel', []);
	await expect(sheet).toHaveCSS('transform', 'none');
	await expect(sheet).toHaveCount(1);
});

test('with Reduce Motion a drag down never moves the sheet, and past a third of the way puts it away at once', async (t) => {
	const page = await openApp(t);
	await openMap(page);
	const dialog = page.locator('#skill-map-dialog');
	await dialog.locator('.skill-map-graph button[aria-pressed="true"]').click();
	const sheet = dialog.locator('.skill-map-sheet');
	const band = await sheet.locator('.skill-map-band').boundingBox();
	const x = band.x + 24;
	const y = band.y + band.height / 2;
	const drag = async (distance) => {
		await page.mouse.move(x, y);
		await page.mouse.down();
		const seen = [];
		for (let step = 1; step <= 10; step++) {
			await page.mouse.move(x, y + (distance * step) / 10);
			seen.push(await sheet.evaluate((element) => getComputedStyle(element).transform));
		}
		await page.mouse.up();
		return seen;
	};
	assert.deepEqual(new Set(await drag(40)), new Set(['none']), 'a short drag leaves the sheet still');
	await expect(sheet).toHaveCount(1);
	const page2 = await dialog.evaluate((element) => ({ scrollTop: element.scrollTop, selection: String(getSelection()).slice(0, 40), band: document.querySelector('.skill-map-band')?.getBoundingClientRect().top }));
	assert.deepEqual(new Set(await drag(220)), new Set(['none']), 'a long drag leaves the sheet still');
	const after = await dialog.evaluate((element) => ({ scrollTop: element.scrollTop, selection: String(getSelection()).slice(0, 40), leaving: document.querySelector('.skill-map-sheet')?.hasAttribute('data-leaving') }));
	await expect(sheet, `before ${JSON.stringify(page2)} after ${JSON.stringify(after)} band ${JSON.stringify(band)}`).toHaveCount(0, { timeout: 500 });
});
