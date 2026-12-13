import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// A returning learner reopens a room on a phone. On prod, after every fix in the phone plan, a cold reload still
// moved the conversation up 8 to 38px as the page finished loading (prod recheck, 2026-12-12, deploy c95cd60).
// A cold load is the case the other layout tests miss: there the fonts come at once from the test server, so
// text never changes shape after the first frame. Here the fonts are held until the conversation has painted,
// as on a slow phone network. Failure case: anything the learner sees moves after the first frame.
const userId = 'reload-jump-test';
const view = { ...mapView(curatedFor('recursion').map, []), id: `${userId}:curated-recursion`, title: 'Recursion' };
const lastQuestion = 'Which call returns first, and what does it hand back?';
const say = (text) => [{ type: 'text', text, state: 'done' }];
const exchange = (n, learner, tutor) => [
	{ role: 'user', display: 'visible', submissionId: `s${n}`, parts: say(learner) },
	{ role: 'assistant', display: 'visible', submissionId: `s${n}`, parts: say(tutor) },
];
const conversation = (id) => ({
	v: 1,
	conversationId: id,
	settlements: [1, 2, 3].map((n) => ({ submissionId: `s${n}`, outcome: 'completed' })),
	messages: [
		...exchange(1, 'A function that calls itself.', 'Good start. What stops it from calling itself forever?'),
		...exchange(2, 'A base case, like n equal to zero, where it returns without calling itself again.',
			'Yes. Now walk the calls for factorial of 3. Say what each call waits for before it can finish.'),
		...exchange(3, 'factorial(3) waits for factorial(2), which waits for factorial(1), which waits for factorial(0).',
			`That chain is right, and the waiting is the key idea. Each call keeps its own n while it waits, so three n values sit in memory at once.\n\nWhen factorial(0) reaches the base case, the chain starts to unwind. Each waiting call takes the answer from the call below it, multiplies by its own n, and hands the result up.\n\n${lastQuestion}`),
	],
});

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
	// The phone size of the audit, with motion on, as most learners have it.
	const context = await browser.newContext({ viewport: { width: 500, height: 900 }, reducedMotion: 'no-preference', serviceWorkers: 'block' });
	const fonts = { held: undefined };
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname.endsWith('.woff2')) {
			if (fonts.held) await fonts.held;
			return route.continue();
		}
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.libraryPath) return route.fulfill({ status: 404, json: {} });
		if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		const [id, ...rest] = url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/').map(decodeURIComponent);
		if (rest.join('/') === 'map') return route.fulfill({ json: { map: view } });
		if (rest.length) return route.fulfill({ status: 404, json: {} });
		return route.fulfill({ json: conversation(id) });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	const holdFonts = () => {
		let release;
		fonts.held = new Promise((done) => { release = done; });
		return () => { fonts.held = undefined; release(); };
	};
	return { page, origin, holdFonts };
}

// From the first frame the last question shows, note where the learner's view sits, for 1.5 seconds: the
// question's line, the header, the map strip and the scroll position, so a failure says what moved.
function watchFrames() {
	const frames = [];
	window.reloadFrames = frames;
	let first;
	const top = (selector) => document.querySelector(selector)?.getBoundingClientRect().top ?? null;
	const look = (now) => {
		const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
		let question;
		while (walker.nextNode()) {
			if (walker.currentNode.textContent.includes('Which call returns first')) { question = walker.currentNode.parentElement; break; }
		}
		const box = question?.getBoundingClientRect();
		const stage = document.querySelector('.stage');
		if (box && box.height > 0) {
			first ??= now;
			frames.push({
				question: box.top,
				// The header row, not the header: the header's own box grows when the map strip mounts inside it.
				header: document.querySelector('.app-header-row')?.getBoundingClientRect().bottom ?? null,
				strip: top('.map-strip'),
				turn: top('#active-turn'),
				scroll: document.querySelector('.active-scroll')?.scrollTop ?? null,
				node: top('.active-node'),
				stage: top('.stage'),
				padTop: stage ? Number.parseFloat(getComputedStyle(stage).paddingTop) : null,
				padBottom: stage ? Number.parseFloat(getComputedStyle(stage).paddingBottom) : null,
				earlier: document.querySelector('#messages')?.getBoundingClientRect().height ?? null,
				canvas: document.querySelector('.app-canvas') ? getComputedStyle(document.querySelector('.app-canvas')).transform : null,
				page: document.scrollingElement?.scrollTop ?? null,
			});
		}
		if (first === undefined || now - first < 1500) requestAnimationFrame(look);
	};
	requestAnimationFrame(look);
}

function spread(frames, key) {
	const values = frames.map((frame) => frame[key]).filter((value) => value !== null);
	return values.length ? Math.max(...values) - Math.min(...values) : 0;
}

function describe(frames) {
	return ['question', 'turn', 'node', 'stage', 'padTop', 'padBottom', 'earlier', 'header', 'strip', 'scroll', 'page', 'canvas']
		.map((key) => `${key} ${frames.map((frame) => (frame[key] === null ? '-' : typeof frame[key] === 'number' ? Math.round(frame[key]) : frame[key])).filter((v, i, all) => v !== all[i - 1]).join('>')}`)
		.join('; ');
}

test('a returning learner reopens a room and nothing moves as the page finishes loading', async (t) => {
	const { page, origin, holdFonts } = await openRoom(t);
	// The first visit fills the cache a return visit reads, such as where the map strip goes.
	await page.goto(origin);
	await page.getByText(lastQuestion).waitFor();
	await page.locator('.map-strip').waitFor();

	const release = holdFonts();
	await page.addInitScript(watchFrames);
	// The load event waits for the held fonts, so wait only for the reload to start.
	await page.reload({ waitUntil: 'commit' });
	await page.waitForFunction(() => window.reloadFrames?.length >= 3);
	release();
	await page.waitForTimeout(1700);
	const frames = await page.evaluate(() => window.reloadFrames);
	assert.ok(spread(frames, 'question') < 2, `the last question moved after its first frame (${describe(frames)})`);
	assert.ok(spread(frames, 'header') < 2, `the header moved after the first frame (${describe(frames)})`);
});
