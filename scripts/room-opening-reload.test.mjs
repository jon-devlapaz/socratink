import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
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

async function openRoom(t) {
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
	const context = await browser.newContext({ viewport: { width: 500, height: 900 }, reducedMotion: 'no-preference', serviceWorkers: 'block' });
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
			return route.fulfill({ json: { opening } });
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
	// Begin the room as "Begin with" does: the browser's mark for this conversation.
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
