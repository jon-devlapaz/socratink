import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// A learner begins a room on a phone, then reloads before saying anything. The room's title shows at once from
// the browser's own mark (chat-draft.ts), and its lesson and question come later from the server. On prod
// (2026-12-13, deploy 32841b7, 500x900, Big text) one reload in ten showed the title alone near the bottom, then
// the room grew upward about 465px when the question came. Here the question is held back until the room has
// painted, as on a slow phone network. Failure case: the room's title moves after its first frame.
const userId = 'room-opening-reload-test';
const roomTitle = 'The base case';
const question = 'What would happen to factorial(3) if the base case were missing?';
const lesson = 'Every recursive function needs a case where it stops calling itself. That case is the base case. '
	+ 'Without it, each call makes another call, and the chain never ends until the program runs out of memory. '
	+ 'For factorial, the base case is n equal to zero, where the answer is one.';
const opening = { roomTitle, canDo: 'Say why a recursive function needs a base case.', move: 'teach', lesson, question };

async function openRoom(t, { viewport = { width: 500, height: 900 }, room = opening } = {}) {
	const server = await startStaticServer();
	let browser;
	t.after(async () => {
		try { await browser?.close(); } finally { await server.close(); }
	});
	await listenOnFreePort(server);
	browser = await chromium.launch();
	const origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	const context = await browser.newContext({ viewport, reducedMotion: 'no-preference', serviceWorkers: 'block' });
	const gate = { held: undefined };
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'opening') {
			if (gate.held) await gate.held;
			return route.fulfill({ json: { opening: room } });
		}
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: { v: 1, conversationId: id, settlements: [], messages: [] } });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	const holdQuestion = () => {
		let release;
		gate.held = new Promise((done) => { release = done; });
		return () => { gate.held = undefined; release(); };
	};
	return { page, origin, holdQuestion };
}

// From the first frame the room's title shows, note where it sits, for 1.5 seconds after the question shows.
function watchFrames() {
	const frames = [];
	window.roomFrames = frames;
	let shown;
	const look = (now) => {
		const title = document.querySelector('.room-opening-room')?.getBoundingClientRect();
		const asked = document.querySelector('#room-opening-question');
		const scroller = document.querySelector('.active-scroll');
		const box = (selector) => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r ? `${Math.round(r.top)}+${Math.round(r.height)}` : '-'; };
		if (title && title.height > 0) frames.push({ title: Math.round(title.top), question: Boolean(asked),
			// What else moved, so a failure says why.
			layout: `scroll ${scroller ? `${Math.round(scroller.scrollTop)}/${scroller.scrollHeight}` : '-'} scroller ${box('.active-scroll')} turn ${box('#active-turn')} stage ${box('.stage')} body ${document.body.className}` });
		if (asked) shown ??= now;
		if (shown === undefined || now - shown < 1500) requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}

test('a learner reloads a room they just began, and the room stays still as its question arrives', async (t) => {
	const { page, origin, holdQuestion } = await openRoom(t);
	await page.goto(origin);
	await page.locator('#message').waitFor();
	// Start the room as "Start with" does: the browser's mark for this conversation.
	await page.evaluate(({ key, title, canDo }) => {
		const id = localStorage.getItem(key);
		localStorage.setItem(`socratink-room-start:${id}`, JSON.stringify({ roomTitle: title, canDo }));
	}, { key: appConfig.chatConversationStorageKey, title: roomTitle, canDo: opening.canDo });

	const release = holdQuestion();
	await page.addInitScript(watchFrames);
	await page.reload({ waitUntil: 'commit' });
	// Let the page paint for a while with the question still on its way, then let the question come.
	await page.waitForTimeout(800);
	release();
	await page.getByText(question).waitFor();
	await page.waitForTimeout(1700);
	const frames = await page.evaluate(() => window.roomFrames);
	assert.ok(frames.some((frame) => frame.question), 'the question never showed');
	const tops = frames.map((frame) => frame.title);
	const moves = tops.filter((top, i) => top !== tops[i - 1]);
	const layouts = frames.map((frame) => frame.layout).filter((layout, i, all) => layout !== all[i - 1]);
	assert.ok(Math.max(...tops) - Math.min(...tops) < 2, `the room's title moved after its first frame (title top ${moves.join('>')}; ${layouts.join(' | ')})`);
});

// Phone dogfood, 2026-12-17: the opening added its own inset inside the step's, so its words started 20px further in
// than every later tutor line.
test('a room\'s name, can-do line and lesson start on the same edge as every later tutor line', async (t) => {
	const { page, origin } = await openRoom(t, { viewport: { width: 390, height: 844 } });
	await page.goto(origin);
	await page.locator('#message').waitFor();
	await page.evaluate(({ key, mark }) => localStorage.setItem(`socratink-room-start:${localStorage.getItem(key)}`, JSON.stringify(mark)),
		{ key: appConfig.chatConversationStorageKey, mark: { roomTitle, canDo: opening.canDo } });
	await page.reload();
	await page.getByText(question).waitFor();
	const starts = await page.evaluate(() => {
		document.querySelector('#active-turn').append(Object.assign(document.createElement('div'),
			{ className: 'turn assistant', innerHTML: '<div class="turn-markdown"><p>A later line</p></div>' }));
		return ['.room-opening-room', '.room-opening-goal', '.room-opening-lesson', '.turn.assistant p'].map((line) => {
			const range = document.createRange();
			range.selectNodeContents(document.querySelector(`#active-turn ${line}`));
			return { line, left: Math.round(range.getClientRects()[0].left) };
		});
	});
	assert.deepEqual(starts.filter(({ left }) => Math.abs(left - starts.at(-1).left) > 1), [], JSON.stringify(starts));
});

// Expensive audit 1b (2026-12-14): in Safari on an iPhone 15 (393x659) a room's opening, with the learner's own
// words and a full lesson, was 194px taller than the view. Its question waited under the writing field, and nothing
// said it was there. Jon's pick: the lesson stays first and Latest offers the question. Failure cases: the opening is
// taller than the view and Latest is hidden; Latest does not bring the question to rest in view.
const longRoom = {
	roomTitle: 'Recursive step', canDo: 'Shrink a problem into a smaller case of the same problem.', move: 'teach',
	lesson: 'The recursive step answers a problem by using the answer to a smaller copy of the same problem. '
		+ 'The factorial of 5 is 5 times the factorial of 4, and 4! is 4 times 3!. Each call works on something smaller, '
		+ 'so the calls reach the base case and stop.',
	question: 'To reverse a string recursively, what smaller problem would you solve first, and how do you use its answer?',
};

test('393x659: a room taller than the view keeps its title in view, and Latest brings its question', async (t) => {
	const { page, origin } = await openRoom(t, { viewport: { width: 393, height: 659 }, room: longRoom });
	await page.goto(origin);
	await page.locator('#message').waitFor();
	await page.evaluate(({ key, mark }) => {
		localStorage.setItem(`socratink-room-start:${localStorage.getItem(key)}`, JSON.stringify(mark));
	}, { key: appConfig.chatConversationStorageKey,
		mark: { roomTitle: longRoom.roomTitle, canDo: longRoom.canDo, said: 'It keeps calling itself on smaller input.' } });
	await page.reload();
	await page.getByText(longRoom.question).waitFor();
	await page.evaluate(() => document.fonts.ready.then(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))));
	const place = () => page.evaluate(() => {
		const box = (selector) => document.querySelector(selector).getBoundingClientRect();
		const scroller = box('.active-scroll');
		return { title: Math.round(box('.room-opening-room').top - scroller.top),
			question: Math.round(box('#room-opening-question').bottom - scroller.bottom),
			latest: !document.querySelector('#jump-latest').hidden };
	});
	const opened = await place();
	assert.ok(opened.question > 0, `the room fits the view, so this case tests nothing (question ends ${opened.question}px past the view)`);
	assert.ok(opened.title >= 0 && opened.title < 80, `the room's title is in view at the top (${opened.title}px from the view's top)`);
	assert.equal(opened.latest, true, `Latest is hidden while the question waits ${opened.question}px below the view`);
	await page.locator('#jump-latest').click();
	await page.locator('#jump-latest').waitFor({ state: 'hidden' });
	await page.waitForTimeout(400);
	const latest = await place();
	assert.ok(latest.question <= 0, `after Latest the question ends ${latest.question}px past the view`);
});

// Prod dogfood (2026-12-19): a room just opened said "Latest" while nothing in it was newer than what the learner was
// reading. Before the first answer the key says what is true: there is more below. Failure cases: the key names
// something newer; the key lies over the room's words; pressing it does not bring the last line into view.
test('a room taller than the view says More below, beside its words and not over them, at each size, theme and text size', async (t) => {
	const { page, origin } = await openRoom(t, { room: { ...longRoom, lesson: Array(4).fill(longRoom.lesson).join(' ') } });
	await page.goto(origin);
	await page.locator('#message').waitFor();
	const key = page.locator('#jump-latest');
	const hint = page.locator('.room-opening-hint');
	for (const [width, height, theme, size] of [[390, 844, 'light', 'medium'], [500, 900, 'dark', 'big'], [1280, 800, 'light', 'big'], [1280, 800, 'dark', 'medium']]) {
		const at = `${width}x${height} ${theme} ${size}`;
		await page.setViewportSize({ width, height });
		await page.evaluate(({ keys, mark, theme, size }) => {
			localStorage.setItem(`socratink-room-start:${localStorage.getItem(keys.chatConversationStorageKey)}`, JSON.stringify(mark));
			localStorage.setItem(keys.themeStorageKey, theme);
			localStorage.setItem(keys.typeSizeStorageKey, size);
		}, { keys: appConfig, theme, size, mark: { roomTitle: longRoom.roomTitle, canDo: longRoom.canDo } });
		await page.reload();
		await page.getByText(longRoom.question).waitFor();
		await expect(key, at).toBeVisible();
		await expect(key, at).toHaveAccessibleName('More below');
		assert.equal((await key.innerText()).trim(), 'More below', at);
		const overlap = await page.evaluate(() => document.querySelector('.active-scroll').getBoundingClientRect().bottom
			- document.querySelector('#jump-latest').getBoundingClientRect().top);
		assert.ok(overlap <= 0, `${at}: the key lies ${Math.round(overlap)}px over the room's words`);
		await key.click();
		await expect(key, at).toBeHidden();
		await expect(hint, at).toBeInViewport({ ratio: 1 });
	}
});

// Practice on a room from the learner's own page: its question already holds the whole goal, so the goal line above it
// would say the goal twice. The server's `page` mark hides it, on the first visit and after a reload. A library room keeps it.
test('a practice visit to a room from the learner\'s page shows its question and no goal line, after a reload too', async (t) => {
	const goal = 'Explain why a cell swells in fresh water';
	const asks = `Give it your best try, in your own words: ${goal}.`;
	for (const [room, goalLines] of [[{ roomTitle: goal, canDo: goal, move: 'ask', question: asks, page: true, mode: 'practice' }, 0],
		[{ roomTitle, canDo: opening.canDo, move: 'ask', question, mode: 'practice' }, 1]]) {
		const { page, origin } = await openRoom(t, { viewport: { width: 390, height: 844 }, room });
		await page.goto(origin);
		await page.locator('#message').waitFor();
		// Start the room as Practice now does: the browser's mark for this conversation, with the room's goal.
		await page.evaluate(({ key, title, canDo }) => {
			localStorage.setItem(`socratink-room-start:${localStorage.getItem(key)}`, JSON.stringify({ roomTitle: title, canDo }));
		}, { key: appConfig.chatConversationStorageKey, title: room.roomTitle, canDo: room.canDo });
		await page.reload();
		const seen = async () => {
			await page.locator('#room-opening-question').waitFor();
			return { question: await page.locator('#room-opening-question').textContent(), goals: await page.locator('.room-opening-goal').count(), typed: await page.locator('#message').inputValue() };
		};
		const first = await seen();
		assert.deepEqual(first, { question: room.question, goals: goalLines, typed: '' });
		await page.reload();
		assert.deepEqual(await seen(), first);
	}
});
