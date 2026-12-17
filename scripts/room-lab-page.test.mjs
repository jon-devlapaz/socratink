import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Hono } from 'hono';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { doorSet, labRoom } from '../src/learning/room-lab.ts';
import { mountRoomLabRoute } from '../src/server/room-lab-route.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

/** Set to make the stand-in server drop the next door answer, as a lost connection would. */
const net = { doorDown: false };
const store = createSqliteRoomLabStore(':memory:');

// The room lab page in a real browser, on the real route with a stand-in model. Failure cases: a miss at the door
// opens the room; teaching shows at the door; the door can be tried again on the day of a miss; the next day asks
// the same questions; a reload loses the session; a key idea reaches the page before the tutor; the page runs off
// a phone screen.
const room = labRoom('utilitarianism', 'consequences');
const shots = process.env.ROOM_LAB_SHOTS;
let server;
let browser;
let origin;

before(async () => {
	server = await createServer({ configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
	await listenOnFreePort(server);
	browser = await chromium.launch({ headless: true });
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
});
after(async () => {
	try { await browser?.close(); } finally { await server?.close(); }
});

/** The stand-in model: an answer that says RIGHT shows every idea; the tutor asks, then marks a gap on "results". */
function model() {
	const complete = async (prompt) => {
		const ideas = JSON.parse(prompt.match(/Key ideas: (\[.*\])/)[1]);
		return JSON.stringify({ ideas: ideas.map(() => /RIGHT/.test(prompt.match(/Answer: (".*")/)[1])), slip: 'picked the wrong speaker' });
	};
	const converse = async (context) => {
		const said = context.messages[0].content;
		const results = context.messages.filter((message) => message.role === 'toolResult').length;
		if (results > 0) return { content: [{ type: 'text', text: 'Yes. You said it yourself: it is the results that count for that speaker. Call it `judge(results)`.' }] };
		const replies = (said.match(/Learner: /g) ?? []).length;
		// A gap is worked on a fresh answer to a plain question, not on the answer that follows the worked example.
		if (replies >= 2) return { content: [{ type: 'toolCall', id: 'm', name: 'mark_gap_worked', arguments: { gap: 1, evidence: 'the results decide it' } }] };
		if (replies === 1) return { content: [{ type: 'text', text: 'Right, the second.' }, { type: 'toolCall', id: 'q2', name: 'ask_question', arguments: { question: 'A promise is broken to save a life. What would that speaker look at?' } }] };
		return { content: [{ type: 'text', text: 'You wrote "the first one". That speaker calls the act wrong whatever follows.' },
			{ type: 'toolCall', id: 'e', name: 'show_worked_example', arguments: { title: 'Two reasons not to steal', steps: ['"It is against the rules" judges the act.', '"The owner is harmed" judges what follows.'] } },
			{ type: 'toolCall', id: 'q', name: 'ask_question', arguments: { question: 'A doctor lies to calm a patient. Which speaker would allow it, and what do they look at?' } }] };
	};
	return { complete, converse };
}

async function lab(t, { width, height }) {
	const app = new Hono();
	mountRoomLabRoute(app, { store, standIn: true, modelFor: async () => model() });
	const context = await browser.newContext({ viewport: { width, height }, hasTouch: width < 600, isMobile: width < 600, deviceScaleFactor: shots ? 2 : 1 });
	t.after(() => context.close());
	const sent = [];
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: `guest-room-lab-${width}`, aliases: [], kind: 'guest' } });
		if (url.pathname.endsWith('/room-lab') && route.request().method() === 'POST') {
			if (net.doorDown && route.request().postDataJSON().action === 'door') return route.fulfill({ status: 500, json: {} });
			const response = await app.request(`/${url.pathname.split('/').at(-2)}/room-lab`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: route.request().postData() });
			const body = await response.text();
			sent.push(body);
			return route.fulfill({ status: response.status, contentType: 'application/json', body });
		}
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(5000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	let n = 0;
	const shot = async (name) => { if (shots) await page.waitForTimeout(350); if (shots) await page.screenshot({ path: `${shots}/${width}-${String(n += 1).padStart(2, '0')}-${name}.png` }); };
	const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing runs off the side');
	return { page, sent, shot, fits };
}

const answer = async (page, words) => { const box = page.locator('#door-answer:visible, #message:visible'); await box.fill(words); await page.locator('#hand-in:visible, #send:visible').click(); };

test('a miss at the door sends the learner to the tutor and shuts the door for the day; the next day asks new questions and a pass opens the room', async (t) => {
	for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
		const { page, sent, shot, fits } = await lab(t, viewport);
		const [today, tomorrow] = [doorSet(room, 0), doorSet(room, 1)];
		await page.goto(`${origin}/room-lab.html?day=2026-12-16`);
		await expect(page.locator('#stage')).toContainText('No hints and no teaching at the door');
		await shot('door-intro');
		await page.getByRole('button', { name: 'Step up to the door' }).click();
		await expect(page.locator('.room-lab-card-q')).toHaveText(today[0].prompt);
		await shot('door-question');
		await fits();
		await answer(page, 'the first one');
		await expect(page.locator('.room-lab-card-q')).toHaveText(today[1].prompt);
		assert.equal(await page.locator('#stage .turn').count(), 0, 'no teaching at the door');
		await page.getByRole('button', { name: 'I don’t know' }).click();

		await expect(page.locator('#stage')).toContainText('Not through today.');
		await expect(page.locator('#room-state')).toHaveText('Door opens tomorrow');
		for (const idea of today.flatMap((check) => check.keyIdeas)) await expect(page.locator('#stage')).not.toContainText(idea);
		await shot('door-missed');
		await fits();
		await page.getByRole('button', { name: 'Go to the tutor' }).click();
		await expect(page.locator('#stage .turn.assistant')).toContainText('You wrote "the first one"');
		await expect(page.locator('#stage .turn.assistant ol')).toContainText('judges the act');
		// As in the live room, the closing question alone sits on the card; its lead-in stays plain above it.
		await expect(page.locator('#active-turn .turn.assistant')).toContainText('A doctor lies to calm a patient');
		await expect(page.locator('#active-turn .turn-question')).toHaveText('Which speaker would allow it, and what do they look at?');
		await expect(page.locator('.room-lab-gaps')).toContainText('4 gaps from the door · 0 worked');
		await shot('tutor-opens');
		await fits();
		await answer(page, 'The second, because it looks at the results for the patient.');
		await expect(page.locator('#active-turn .turn-question')).toHaveText('What would that speaker look at?');
		await expect(page.locator('.room-lab-gaps')).toContainText('0 worked');
		await answer(page, 'Again the results decide it, not the rule.');
		await expect(page.locator('#stage .turn.assistant').last()).toContainText('You said it yourself');
		await expect(page.locator('#stage .turn.assistant').last().locator('code')).toHaveText('judge(results)');
		await expect(page.locator('#stage .turn.assistant').last()).not.toContainText('`');
		await expect(page.locator('.room-lab-gaps')).toContainText('1 worked');
		await shot('tutor-gap-worked');
		for (const check of tomorrow) assert.ok(!sent.some((body) => body.includes(check.prompt)), 'tomorrow\'s questions have not reached the page');

		// The same day: the session is still there after a reload, and the door stays shut.
		await page.reload();
		await expect(page.locator('#stage')).toContainText('Not through today.');
		assert.equal(await page.getByRole('button', { name: 'Step up to the door' }).count(), 0);
		await page.getByRole('button', { name: 'Back to the tutor' }).click();
		await expect(page.locator('#stage .turn.you').first()).toContainText('it looks at the results');

		// The next day: a new try on the other questions; showing every idea opens the room.
		await page.goto(`${origin}/room-lab.html?day=2026-12-17`);
		await expect(page.locator('#stage')).toContainText('open for a new try');
		await shot('next-day');
		await page.getByRole('button', { name: 'Step up to the door' }).click();
		await expect(page.locator('.room-lab-card-q')).toHaveText(tomorrow[0].prompt);
		const stored = async () => (await store.read(`guest-room-lab-${viewport.width}`, 'utilitarianism', 'consequences')).record;
		assert.ok((await stored()).teach.turns.length > 0, 'a new try keeps the lesson from the miss');
		assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('room-lab')).length), 0, 'the page keeps no tries of its own');
		await answer(page, 'RIGHT: the second one points to what would happen');
		await expect(page.locator('.room-lab-card-q')).toHaveText(tomorrow[1].prompt);
		// The last answer is lost on the way once: the page says so, and sending it again records one try.
		net.doorDown = true;
		await answer(page, 'RIGHT: stealing harms the owner');
		await expect(page.locator('#status')).toContainText('could not be recorded');
		net.doorDown = false;
		await page.locator('#hand-in').click();
		await expect(page.locator('#stage')).toContainText('You are through the door');
		await expect(page.locator('#room-state')).toHaveText('Door passed');
		assert.equal((await stored()).tries.length, 2, 'one try a day');
		await shot('door-passed');
		await fits();
	}
});

test('on the live site a guest is asked to sign in, and sees no room', async (t) => {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: shots ? 2 : 1 });
	t.after(() => context.close());
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: 'guest-live', aliases: [], kind: 'guest' } });
		if (url.pathname.endsWith('/room-lab')) return route.fulfill({ status: 403, json: { error: { type: 'sign_in', message: 'Sign in to use this room.' } } });
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	await page.goto(`${origin}/room-lab.html`);
	await expect(page.locator('#stage')).toContainText('Sign in to use this room.');
	await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login.html');
	await expect(page.locator('#reset')).toBeHidden();
	assert.equal(await page.getByRole('button', { name: 'Step up to the door' }).count(), 0);
	if (shots) await page.screenshot({ path: `${shots}/390-sign-in.png` });
});
