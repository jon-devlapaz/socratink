import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Hono } from 'hono';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { doorSet, labRoom } from '../src/learning/room-lab.ts';
import { mountRoomLabRoute } from '../src/server/room-lab-route.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

/** Set to make the stand-in server drop the next door answer, as a lost connection would, or its tutor fail to reply. */
const net = { doorDown: false, tutorDown: false, race: undefined, out: false, slowDoor: false };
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
	server = await createServer({ configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname, cacheDir: new URL('../.cache/vite-room-lab-page', import.meta.url).pathname, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
		if (net.tutorDown) throw new Error('the tutor is down');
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
	return { complete, converse, model: 'test-model' };
}

async function lab(t, { width, height, colorScheme }, session) {
	const app = new Hono();
	const registered = session?.registered ?? session?.kind === 'registered';
	mountRoomLabRoute(app, { store: { ...store, write: async (...args) => { const race = net.race; net.race = undefined; await race?.(); return store.write(...args); } }, maps: session?.maps, standIn: !session, registered: async () => registered, modelFor: async () => model() });
	if (session) {
		mountSkillMapRoute(app, session.maps, undefined, { store, learner: async () => registered ? session.userId : undefined });
		mountPlacementRoute(app, { store: session.maps, modelFor: async () => model() });
	}
	const context = await browser.newContext({ viewport: { width, height }, colorScheme, hasTouch: width < 600, isMobile: width < 600, deviceScaleFactor: shots ? 2 : 1 });
	t.after(() => context.close());
	const sent = [];
	await context.route('**/*', async (route) => {
		const url = new URL(route.request().url());
		if (url.origin !== origin) return route.abort();
		if (session) {
			const { userId, kind, maps } = session;
			if (url.pathname === appConfig.sessionPath && session.slow) await new Promise((resolve) => { setTimeout(resolve, session.slow); });
			else if (url.pathname === appConfig.sessionPath && session.unread) return session.unread === 'fails' ? route.fulfill({ status: 500, json: {} }) : undefined;
			if (url.pathname === appConfig.sessionPath && session.signedOut) return route.fulfill({ status: 401, json: {} });
			if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId, aliases: session.aliases ?? [], kind, library: true } });
			if (url.pathname === appConfig.libraryPath) return route.fulfill({ json: { library: curatedLibrary() } });
			if (url.pathname === appConfig.mapsPath) return route.fulfill({ json: { maps: await maps.listMaps([userId]) } });
			if (url.pathname.startsWith(`${appConfig.chatAgentPath}/`) && !url.pathname.endsWith('/room-lab')) {
				const path = url.pathname.slice(appConfig.chatAgentPath.length);
				const [, id, action] = path.split('/');
				if (action === 'events') return route.abort();
				if (!action) return route.fulfill({ json: { v: 1, conversationId: decodeURIComponent(id), messages: [], settlements: [] } });
				if (action === 'journal') return route.fulfill({ json: { journal: null } });
				const response = await app.request(path + url.search, { method: route.request().method(), body: route.request().postData() });
				return route.fulfill({ status: response.status, json: await response.json() });
			}
		}
		if (url.pathname === '/api/session') return route.fulfill({ json: { userId: `guest-room-lab-${width}`, aliases: [], kind: 'guest' } });
		if (url.pathname.endsWith('/room-lab') && route.request().method() === 'POST') {
			if (net.doorDown && route.request().postDataJSON().action === 'door') return route.fulfill({ status: 500, json: {} });
			const { action } = route.request().postDataJSON();
			if (net.slowDoor && action === 'door') await new Promise((resolve) => { setTimeout(resolve, 500); });
			if (net.out) return route.fulfill({ status: 401, json: {} });
			const response = await app.request(`/${url.pathname.split('/').at(-2)}/room-lab`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: route.request().postData() });
			const body = await response.text();
			sent.push(body);
			return route.fulfill({ status: response.status, contentType: 'application/json', body });
		}
		if (url.pathname.startsWith('/api/')) return route.abort();
		return route.continue();
	});
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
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
		await expect(page.locator('#stage')).toContainText('There are no hints, each answer is final once you hand it in');
		await shot('door-intro');
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await expect(page.locator('#stage .room-lab-card-q')).toHaveText(today[0].prompt);
		await shot('door-question');
		await fits();
		await answer(page, 'the first one');
		await expect(page.locator('#stage .room-lab-card-q')).toHaveText(today[1].prompt);
		assert.equal(await page.locator('#stage .turn').count(), 0, 'no teaching at the door');
		// "I don’t know yet" counts as an answer here, so a press only writes it: the learner can still take it back.
		const unsure = page.getByRole('button', { name: 'I don’t know yet' });
		await expect(page.locator('#hand-in')).toBeDisabled();
		await unsure.click();
		await expect(page.locator('#status')).toContainText('This counts as your answer.');
		await expect(page.locator('#room-state')).toContainText('2 of 2');
		await page.locator('#door-answer').fill('');
		await expect(page.locator('#hand-in')).toBeDisabled();
		await unsure.click();
		await page.locator('#hand-in').click();

		await expect(page.locator('#stage')).toContainText('Not through');
		await expect(page.locator('#room-state')).toHaveText('Door opens tomorrow');
		for (const idea of today.flatMap((check) => check.keyIdeas)) await expect(page.locator('#stage')).not.toContainText(idea);
		await expect(page.locator('#stage')).not.toContainText('new questions');
		// Each missed question is named once, by its first sentence, with how many ideas the door did not see: both full
		// question texts made a wall on a phone and did not say how much was missing (phone dogfood, 2026-12-17).
		const missed = page.locator('.room-lab-missed li');
		await expect(missed).toHaveCount(today.length);
		for (const [at, check] of today.entries()) {
			const words = await missed.nth(at).innerText();
			assert.ok(words.startsWith(check.prompt.slice(0, 24)), `the row names its question (${words})`);
			assert.ok(!words.includes(check.prompt), 'the row holds the start of its question, not the whole of it');
			assert.ok(words.includes(at ? 'You said you didn’t know yet.' : 'the first one'), `the row keeps the learner's own words (${words})`);
			assert.match(words, new RegExp(`${check.keyIdeas.length} ideas? not seen`));
		}
		// 26 of the written questions are one sentence, up to 227 characters: a row shows two lines of it (break-ui, 2026-12-17).
		const lines = await missed.first().locator('span').first().evaluate((question) => {
			const was = question.textContent;
			question.textContent = 'Which speaker looks at what follows from the act, and why would that speaker still say yes '.repeat(4);
			const tall = question.offsetHeight / parseFloat(getComputedStyle(question).lineHeight);
			question.textContent = was;
			return tall;
		});
		assert.ok(lines < 2.5, `a long question takes ${lines.toFixed(1)} lines of its row at ${viewport.width}px`);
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
		await expect(page.locator('#stage')).toContainText('Not through');
		assert.equal(await page.getByRole('button', { name: 'Start', exact: true }).count(), 0);
		await page.getByRole('button', { name: 'Back to the tutor' }).click();
		await expect(page.locator('#stage .turn.you').first()).toContainText('it looks at the results');

		// The next day: a new try on the other questions; showing every idea opens the room.
		await page.goto(`${origin}/room-lab.html?day=2026-12-17`);
		await expect(page.locator('#stage')).toContainText('A new day.');
		await expect(page.locator('#stage')).toContainText('2 new questions.');
		await shot('next-day');
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await expect(page.locator('#stage .room-lab-card-q')).toHaveText(tomorrow[0].prompt);
		const stored = async () => (await store.read(`guest-room-lab-${viewport.width}`, 'utilitarianism', 'consequences')).record;
		assert.ok((await stored()).teach.turns.length > 0, 'a new try keeps the lesson from the miss');
		assert.equal(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.includes('room-lab')).length), 0, 'the page keeps no tries of its own');
		await answer(page, 'RIGHT: the second one points to what would happen');
		await expect(page.locator('#stage .room-lab-card-q')).toHaveText(tomorrow[1].prompt);
		// The last answer is lost on the way once: the page says so, and sending it again records one try.
		net.doorDown = true;
		await answer(page, 'RIGHT: stealing harms the owner');
		await expect(page.locator('#status')).toContainText('could not be recorded');
		net.doorDown = false;
		await page.locator('#hand-in').click();
		await expect(page.locator('#stage')).toContainText('You showed every idea.');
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
	assert.equal(await page.getByRole('button', { name: 'Start', exact: true }).count(), 0);
	if (shots) await page.screenshot({ path: `${shots}/390-sign-in.png` });
});

async function homePage(t, viewport, { kind = 'registered', saved = true } = {}) {
	const maps = createSqliteSkillMapStore(':memory:');
	t.after(() => maps.close());
	const userId = `${kind}-${viewport.width}-${saved}`;
	const home = curatedHomeId(userId, room.mapId);
	if (saved) await maps.saveMap(home, room.curated.map);
	const labPage = await lab(t, viewport, { userId, kind, maps });
	await labPage.page.goto(origin);
	return { ...labPage, maps, home, userId };
}

const desktop = { width: 1440, height: 1000 };
const phone = { width: 390, height: 844, colorScheme: 'dark' };
for (const viewport of [desktop, phone]) {
	test(`Home to a saved map, both room faces, the door and back at ${viewport.width}px`, async (t) => {
		const { page, maps, home, userId, fits, shot } = await homePage(t, viewport);
		await store.write(userId, room.mapId, 'measuring-pleasure', { tries: [{ day: '2020-01-01', passed: false, gaps: [] }] }, 0);
		await expect(page.getByRole('region', { name: 'Your next step' })).toBeVisible();
		await page.getByRole('button', { name: 'Your maps' }).click();
		await page.locator('.maps-book').first().click();
		const bar = page.locator('.skill-map-bar');
		const step = bar.getByRole('link', { name: 'Step up to the door' });
		const back = page.getByRole('link', { name: 'Back to your map' });
		const practice = bar.getByRole('button', { name: 'Study this room' });
		// Once the room has a check still to come, the same key says it is practice (onboarding, 2026-12-18).
		const practiceNow = bar.getByRole('button', { name: 'Practice now' });
		// The door's state is stamped on the room's back (map page redesign, 2026-12-17); a tapped stone turns the card to it.
		const stamp = page.locator('.skill-map-details .skill-map-stamp');
		await page.locator('.skill-map-room[data-id="principle-of-utility"] button').click();
		await expect(stamp).toHaveText('Door · Not tried');
		await expect(practice).toBeVisible();
		await expect(step).toBeInViewport();
		await fits();
		await shot('map-stone');
		await step.click();
		await expect(page.locator('#room-title')).toHaveText('Principle of utility');
		await expect(page.locator('body')).not.toContainText('prototype');
		await expect(page.locator('.room-lab-foot')).toContainText('Door answers count on your map');
		await expect(page.locator('.room-lab-foot')).toContainText('at least 20 hours apart');
		await expect(page.locator('#reset')).toBeHidden();
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await answer(page, 'RIGHT one');
		await expect(page.locator('#room-state')).toContainText('2 of 2');
		await back.click();
		await expect(page.locator('.skill-map-details h3')).toHaveText('Principle of utility');
		await expect(stamp).toHaveText('Door · Try in progress');
		await expect(page.locator('#skill-map-answers')).toHaveCount(0);
		assert.deepEqual(await maps.mapChecks(home, [userId]), []);
		await step.click();
		await expect(page.locator('#room-state')).toContainText('2 of 2');
		await answer(page, 'RIGHT two');
		await expect(page.locator('#room-state')).toHaveText('Door passed');
		await expect(page.locator('body')).not.toContainText('prototype');
		await expect(page.locator('#stage')).toContainText('Passing the door alone does not clear the room');
		await shot('live-pass');
		await fits();
		await back.click();
		// A passed door is a stamp on the card, not a key that leads back to it (audit thread, 2026-12-17).
		await expect(stamp).toHaveText('Door · Through');
		await expect(step).toHaveCount(0);
		// The pass set the room's check for a later day, so practice now is not that check (onboarding, 2026-12-18).
		await expect(practiceNow).toBeVisible();
		await expect(bar.locator('#skill-map-check-time')).toContainText('Practice won\'t move your check or change your progress.');
		await expect(page.locator('#skill-map-answers')).toContainText('2 on your own');
		await expect(page.locator('#skill-map-to-clear li')).toHaveText(['Right on your own, done', 'Written from memory, no hint, done', 'Right again on a later day, not yet']);
		await shot('live-steps');
		await fits();
		await page.locator('#skill-map-face').click();
		await expect(page.locator('#skill-map-face')).toHaveText(/^All \d+ rooms$/u);
		await page.locator('#skill-map-face').click();
		const rows = page.locator('.skill-map-rows');
		await expect(rows.locator('[data-id="principle-of-utility"]')).toContainText('Through');
		await expect(rows.locator('[data-id="measuring-pleasure"]')).toContainText('Door: Open again');
		await expect(rows.locator('[data-id="consequences"]')).toContainText('Door: Not tried');
		await rows.locator('[data-id="consequences"] button').click();
		await expect(stamp).toHaveText('Door · Not tried');
		await shot('map-rows');
		await step.click();
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await page.locator('#dont-know').click();
		await page.locator('#hand-in').click();
		await expect(page.locator('#room-state')).toContainText('2 of 2');
		await page.locator('#dont-know').click();
		await page.locator('#hand-in').click();
		await page.getByRole('button', { name: 'Go to the tutor' }).click();
		await expect(page.locator('#active-turn .turn-question')).toBeVisible();
		await back.click();
		// A door missed today is a quiet line that says when it opens again, not a stamp that reads like a verdict (map page
		// dogfood, 2026-12-17); the filled key is the room's conversation, which is open now.
		await expect(stamp).toHaveCount(0);
		await expect(page.locator('.skill-map-details .skill-map-door-line')).toHaveText('Door: opens again tomorrow.');
		await expect(step).toHaveCount(0);
		await expect(practiceNow).toHaveClass(/maps-primary/u);
		await fits();
		await expect(page.locator('#skill-map-answers')).toContainText('2 not there yet');
		assert.deepEqual((await maps.mapChecks(home, [userId])).map(({ roomId, result, dontKnow }) => [roomId, result, dontKnow]), [
			['principle-of-utility', 'correct', undefined], ['principle-of-utility', 'correct', undefined],
			['consequences', 'wrong', true], ['consequences', 'wrong', true],
		]);
		const linked = page.waitForRequest((request) => request.url().endsWith('/map/link'));
		await practiceNow.click();
		// Practice on a room that is not due asks for the conversation left open in it (skill-map-route.ts, 2026-12-17).
		assert.deepEqual((await linked).postDataJSON(), { from: home, roomId: room.roomId, resume: true });
	});
}

test('a new library card opens its map without starting chat or recording placement', async (t) => {
	const { page, maps, home, userId } = await homePage(t, desktop, { saved: false });
	await page.getByRole('button', { name: 'Utilitarianism', exact: true }).click();
	await expect(page.locator('.discovery-preview')).toBeVisible();
	await page.getByRole('button', { name: 'Open the map' }).click();
	await expect(page.locator('.skill-map-bar a')).toHaveText('Step up to the door');
	assert.deepEqual(await maps.mapChecks(home, [userId]), []);
	assert.deepEqual(await maps.mapLinks(home, [userId]), []);
});

test('a map still opening stays shut when the learner opens another page meanwhile', async (t) => {
	const { page } = await homePage(t, desktop, { saved: false });
	const waiting = [];
	await page.route((url) => url.pathname.endsWith('/placement'), async (route) => {
		await new Promise((resolve) => { waiting.push(resolve); });
		return route.fallback();
	});
	await page.getByRole('button', { name: 'Utilitarianism', exact: true }).click();
	const open = page.getByRole('button', { name: 'Open the map' });
	await open.click();
	await expect.poll(() => waiting.length).toBe(1);
	await page.locator('#menu-trigger').click();
	await page.locator('#history-trigger').click();
	const history = page.locator('#history-dialog');
	await expect(history).toBeVisible();
	const saved = page.waitForResponse((response) => response.url().endsWith('/placement'));
	waiting[0]();
	await saved;
	await page.waitForTimeout(300);
	await expect(history).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(open).toBeEnabled();
	await expect(page.locator('.skill-map-bar')).toHaveCount(0);
});

test('a guest keeps the existing map and practice key without door status or links', async (t) => {
	const { page } = await homePage(t, desktop, { kind: 'guest' });
	await expect(page.getByRole('region', { name: 'Your next step' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Open the map' })).toHaveCount(0);
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await page.locator('.maps-book').first().click();
	await expect(page.locator('#skill-map-practice')).toBeVisible();
	await expect(page.locator('.skill-map-bar')).not.toContainText('Not tried');
	await expect(page.locator('a[href*="room-lab"]')).toHaveCount(0);
});

test('the door links back to the selected map and explains what a pass means', async (t) => {
	const { page } = await lab(t, { width: 430, height: 844 });
	await page.goto(`${origin}/room-lab?map=utilitarianism&room=consequences`);
	await expect(page.locator('#room-title')).toHaveText(room.title);
	assert.doesNotMatch(await page.locator('body').innerText(), /prototype/i);
	await expect(page.getByRole('link', { name: 'Back to your map' })).toHaveAttribute('href', /utilitarianism.*consequences/);
	await expect(page.locator('body')).toContainText('does not count as a map check or clear the room');
});

test('return from a door selects the original conversation map, not a different library copy', async (t) => {
	const { page, maps, userId } = await homePage(t, desktop, { saved: false });
	const id = `${userId}:typed`;
	await maps.saveMap(id, room.curated.map);
	await maps.saveMapName(id, { title: 'My philosophy notes', archived: false });
	await page.reload();
	await page.locator('#menu-trigger').click();
	await page.locator('#map-trigger').click();
	await page.locator('.maps-book').filter({ hasText: 'My philosophy notes' }).click();
	await expect(page.locator('#skill-map-practice')).toBeVisible();
	await page.locator('.skill-map-bar').getByRole('link', { name: 'Step up to the door' }).click();
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await answer(page, 'RIGHT one');
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	await answer(page, 'RIGHT two');
	await expect(page.locator('#room-state')).toHaveText('Door passed');
	await page.getByRole('link', { name: 'Back to your map' }).click();
	await expect(page.locator('#skill-map-answers')).toContainText('2 on your own');
	await expect(page.locator('#skill-map-switch')).toContainText('My philosophy notes');
});

test('a slow session never offers Home as the map return link, and a prior pass keeps its date', async (t) => {
	const { page } = await lab(t, { width: 420, height: 844 });
	await store.write('guest-room-lab-420', room.mapId, room.roomId, { tries: [{ passed: true, day: '2026-12-12', gaps: [] }] }, 0);
	let release;
	const gate = new Promise((resolve) => { release = resolve; });
	await page.route('**/api/session*', async (route) => { await gate; await route.fallback(); });
	await page.goto(`${origin}/room-lab?day=2026-12-19`);
	try {
		assert.notEqual(await page.locator('#back-map').getAttribute('href'), '/');
	} finally { release(); }
	await expect(page.getByRole('link', { name: 'Back to your map' })).toHaveAttribute('href', /utilitarianism.*consequences/);
	await expect(page.locator('.room-lab-stamp-day')).toHaveText('12 Dec 2026');
});

for (const viewport of [desktop, phone]) {
	test(`copied answers and a second tab's unsent drafts at ${viewport.width}px`, async (t) => {
		const maps = createSqliteSkillMapStore(':memory:');
		t.after(() => maps.close());
		const userId = `tabs-${viewport.width}`;
		const home = curatedHomeId(userId, room.mapId);
		await maps.saveMap(home, room.curated.map);
		const { page, fits, shot } = await lab(t, viewport, { maps, userId, kind: 'registered' });
		await page.goto(`${origin}/room-lab.html`);
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		const [first, second] = doorSet(room, 0);
		await answer(page, first.prompt);
		await expect(page.locator('#status')).toContainText('own words');
		await expect(page.locator('#door-answer')).toHaveValue(first.prompt);
		await fits();
		await shot('copy');
		const other = await page.context().newPage();
		await other.goto(page.url());
		for (const [index, draft] of ['My first reason', 'My second reason'].entries()) {
			await page.locator('#door-answer').fill(draft);
			await answer(other, 'RIGHT in the other tab');
			await expect(other.locator('#room-state')).toContainText(index ? 'Door passed' : '2 of 2');
			await page.locator('#hand-in').click();
			await expect(page.locator('#stage')).toContainText(`Question ${index + 1} was already answered in another tab.`);
			const unsent = page.getByRole('textbox', { name: 'Unsent answer' });
			await expect(unsent).toHaveValue(draft);
			await expect(unsent).toBeVisible();
			if (!index) {
				await expect(page.locator('#stage .room-lab-card-q')).toHaveText(second.prompt);
				await expect(page.locator('#door-answer')).toHaveValue('');
			} else await expect(page.locator('#room-state')).toHaveText('Door passed');
			await shot(`conflict-${index}`);
			await fits();
		}
		assert.deepEqual((await maps.mapChecks(home, [userId])).map(({ result }) => result), ['correct', 'correct']);
	});

	test(`a pass on another saved map has no local answers or credit at ${viewport.width}px`, async (t) => {
		const maps = createSqliteSkillMapStore(':memory:');
		t.after(() => maps.close());
		const userId = `copies-${viewport.width}`;
		const home = curatedHomeId(userId, room.mapId);
		const copy = `${userId}:typed`;
		for (const id of [home, copy]) await maps.saveMap(id, room.curated.map);
		const { page, fits, shot } = await lab(t, viewport, { maps, userId, kind: 'registered' });
		await page.goto(`${origin}/room-lab.html`);
		await page.getByRole('button', { name: 'Start', exact: true }).click();
		await answer(page, 'RIGHT one');
		await expect(page.locator('#room-state')).toContainText('2 of 2');
		await answer(page, 'RIGHT two');
		await expect(page.locator('#room-state')).toHaveText('Door passed');
		await page.goto(`${origin}/#${new URLSearchParams({ map: copy, room: room.roomId })}`);
		const bar = page.locator('.skill-map-bar');
		// The room opens on its back (map page redesign, 2026-12-17): the pass is stamped there, and viewing it is a
		// pencil, since it is not the next step. The room's conversation keeps the filled key.
		await expect(page.locator('.skill-map-details .skill-map-stamp')).toHaveText('Door · Passed on another map');
		await expect(page.locator('#skill-map-answers')).toHaveText('None here yet');
		await expect(bar.getByRole('link', { name: 'View pass' })).toHaveClass(/maps-manage/u);
		await expect(bar.locator('.maps-primary')).toHaveCount(1);
		await fits();
		await shot('other-map');
		// The back turns to the drawing, then the drawing to All rooms.
		await page.locator('#skill-map-face').click();
		await page.locator('#skill-map-face').click();
		await expect(page.locator('.skill-map-rows [data-id="consequences"]')).toContainText('Passed on another map');
		await bar.getByRole('link', { name: 'View pass' }).click();
		await expect(page.locator('#door-credit')).toContainText('passed on another map');
		await expect(page.locator('#door-credit')).not.toContainText('does not count on a saved map');
		await fits();
		await shot('other-receipt');
		assert.deepEqual(await maps.mapChecks(copy, [userId]), []);
		assert.equal((await maps.mapChecks(home, [userId])).length, 2);
	});
}

test('words on the sheet outlive a reload, and hide the key that would replace them', async (t) => {
	const { page } = await lab(t, { width: 391, height: 844 });
	await page.goto(`${origin}/room-lab.html?day=2026-12-16`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await page.locator('#door-answer').fill('Half a thought');
	await expect(page.locator('#dont-know')).toBeHidden();
	await page.reload();
	await expect(page.locator('#door-answer')).toHaveValue('Half a thought');
	await page.locator('#hand-in').click();
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	await expect(page.locator('#door-answer')).toHaveValue('', 'the next question starts on a clean sheet');
	assert.equal(await page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.includes('door-draft')).length), 0, 'a handed-in answer leaves no draft');
});

test('holding Enter on "I don’t know yet" writes it and hands nothing in', async (t) => {
	const { page, sent } = await lab(t, { width: 900, height: 844 });
	await page.goto(`${origin}/room-lab.html?day=2026-12-16`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('#room-state')).toContainText('1 of 2');
	const before = sent.length;
	await page.locator('#dont-know').focus();
	for (let press = 0; press < 3; press += 1) await page.keyboard.down('Enter');
	await page.keyboard.up('Enter');
	await expect(page.locator('#door-answer')).toHaveValue(/^I don’t know yet/u);
	await page.waitForTimeout(300);
	assert.equal(sent.length, before, 'a door answer is final, so one held key cannot give it');
	await expect(page.locator('#room-state')).toContainText('1 of 2');
});

test('a tap lifts the finished sheet off without holding up the next one; a key press and Reduce Motion do not', async (t) => {
	const { page } = await lab(t, { width: 392, height: 844 });
	const lifted = () => page.evaluate(() => window.lifted);
	await page.addInitScript(() => { window.lifted = 0; addEventListener('animationstart', (event) => { if (event.animationName === 'room-lab-lift') window.lifted += 1; }); });
	await page.goto(`${origin}/room-lab.html?day=2026-12-16`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect.poll(lifted).toBe(1);
	await expect(page.locator('.is-lifted')).toHaveCount(0);
	await page.locator('#door-answer').fill('one');
	await page.locator('#door-answer').press('Control+Enter');
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	assert.equal(await lifted(), 1, 'no motion after a key press');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.locator('#door-answer').fill('two');
	await page.locator('#hand-in').click();
	await expect(page.locator('#stage')).toContainText('Not through');
	assert.equal(await lifted(), 1, 'no motion under Reduce Motion');
});

/** Alice's signed-in page, on a phone, and what the browser does when a tab comes back into view. `session` says who is signed in now. */
async function alices(t, width) {
	const maps = createSqliteSkillMapStore(':memory:');
	t.after(() => maps.close());
	const session = { maps, userId: `alice-${width}`, kind: 'registered' };
	const { page, sent } = await lab(t, { width, height: 844 }, session);
	await page.goto(`${origin}/room-lab.html#from=${encodeURIComponent(`alice-${width}:typed`)}`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('#room-state')).toContainText('1 of 2');
	return { page, sent, session, back: () => page.evaluate(() => { window.dispatchEvent(new Event('focus')); }) };
}
const missBoth = async (page) => {
	await answer(page, 'Alice private one');
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	await answer(page, 'Alice private two');
	await expect(page.locator('#stage')).toContainText('Alice private two');
};

test('a learner’s missed answers leave the screen once someone else is signed in', async (t) => {
	const { page, session, back } = await alices(t, 393);
	await missBoth(page);
	session.userId = 'bob-393';
	await back();
	await expect(page.getByText('opened from another account')).toBeVisible();
	await expect(page.getByText('Alice private one')).toBeHidden();
	await expect(page.getByRole('button', { name: 'Look again' })).toBeHidden();
	// The note about a slow answer must not take this one's place later.
	await page.waitForTimeout(1200);
	await expect(page.getByText('opened from another account')).toBeVisible();
	// It opens beside this tab, which keeps what its writer had not sent.
	const [bobs] = await Promise.all([page.context().waitForEvent('page'), page.getByRole('link', { name: 'Open the room as yourself' }).click()]);
	await expect(bobs.getByRole('button', { name: 'Start', exact: true })).toBeVisible();
	await expect(bobs.locator('body')).not.toContainText('Alice private');
	assert.doesNotMatch(await bobs.locator('#back-map').getAttribute('href'), /alice/u, 'nor does the way back lead to her map');
});

test('while the page cannot tell who is signed in it shows nothing, and then it all comes back', async (t) => {
	const { page, session, back } = await alices(t, 395);
	await page.locator('#door-answer').fill('Alice half a thought');
	for (const unread of ['hangs', 'fails']) {
		session.unread = unread;
		await back();
		await expect(page.getByText('can’t tell who is signed in')).toBeVisible();
		await expect(page.locator('#door-answer')).toBeHidden();
		session.unread = undefined;
		await page.getByRole('button', { name: 'Look again' }).click();
		await expect(page.locator('#door-answer')).toHaveValue('Alice half a thought');
		await expect(page.locator('#door-answer')).toBeFocused();
	}
	await page.locator('#hand-in').click();
	await expect(page.locator('#room-state')).toContainText('2 of 2');
});

test('after the tutor fails, only Try again shows, and the next message is one of its own', async (t) => {
	const { page, box, said } = await atTheDesk(t, 396);
	net.tutorDown = true;
	await answer(page, 'My first reply');
	await expect(page.locator('#stage')).toContainText('The tutor could not reply.');
	await expect(box).toBeHidden();
	net.tutorDown = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	await answer(page, 'My second thought');
	await expect(page.locator('.pending')).toHaveCount(0);
	await expect(page.locator('.turn.you')).toHaveText(['My first reply', 'My second thought']);
	assert.deepEqual(await said(), ['My first reply', 'My second thought']);
});

test('an answer accepted while a slow check is open does not come back on the next question', async (t) => {
	t.after(() => { net.slowDoor = false; });
	const { page, session, back } = await alices(t, 405);
	net.slowDoor = true;
	await answer(page, 'Alice first answer');
	session.unread = 'hangs';
	await back();
	await expect(page.getByText('can’t tell who is signed in')).toBeVisible();
	session.unread = undefined;
	await back();
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	await expect(page.locator('#door-answer')).toHaveValue('');
});

/** Alice at the tutor's desk, after missing both questions, with the tutor's first turn on the page. */
async function atTheDesk(t, width) {
	t.after(() => { Object.assign(net, { tutorDown: false, race: undefined, out: false }); });
	const held = await alices(t, width);
	await missBoth(held.page);
	await held.page.getByRole('button', { name: 'Go to the tutor' }).click();
	await expect(held.page.locator('#message')).toBeVisible();
	const said = async () => (await store.read(`alice-${width}`, room.mapId, room.roomId)).record.teach.turns.filter(({ who }) => who === 'learner').map(({ text }) => text);
	/** The same room in a second tab, at the tutor's desk too. */
	const another = async () => {
		const other = await held.page.context().newPage();
		await other.goto(held.page.url());
		await other.getByRole('button', { name: 'Back to the tutor' }).click();
		await expect(other.locator('#message')).toBeVisible();
		return other;
	};
	return { ...held, box: held.page.locator('#message'), said, another };
}

test('a message the server refuses says why and goes back in the box, and a shorter one can be sent', async (t) => {
	const { page, box, said } = await atTheDesk(t, 399);
	await answer(page, 'x'.repeat(16_001));
	await expect(page.locator('.turn.error')).toContainText('16,000');
	await expect(box).toHaveValue('x'.repeat(16_001));
	await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
	await answer(page, 'Shorter now');
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	assert.deepEqual(await said(), ['Shorter now']);
});

test('a message that loses to another tab goes back in the box', async (t) => {
	const { page, box, said } = await atTheDesk(t, 401);
	const at = ['alice-401', room.mapId, room.roomId];
	net.race = async () => {
		const { record, version } = await store.read(...at);
		await store.write(...at, { ...record, teach: { ...record.teach, turns: [...record.teach.turns, { who: 'learner', text: 'From the other tab' }] } }, version);
	};
	await answer(page, 'From this tab');
	await expect(page.locator('.turn.error')).toContainText('Another tab wrote here first');
	await expect(box).toHaveValue('From this tab');
	await page.locator('#send').click();
	await expect(page.locator('.pending')).toHaveCount(0);
	// The tutor owed the other tab a reply, so that comes first and these words wait for another Send.
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	await expect(box).toHaveValue('From this tab');
	await page.locator('#send').click();
	await expect(page.locator('.pending')).toHaveCount(0);
	await expect(page.locator('.turn.you')).toHaveText(['From the other tab', 'From this tab']);
	assert.deepEqual(await said(), ['From the other tab', 'From this tab']);
});

test('nothing can be written or sent while the page asks who is signed in, and nothing of anyone’s is taken later', async (t) => {
	const { page, session, back } = await alices(t, 398);
	const sheet = page.locator('#door-answer');
	await sheet.fill('Alice half a thought');
	session.unread = 'hangs';
	session.userId = 'bob-398';
	await back();
	await expect(sheet).not.toBeEditable();
	await expect(page.locator('#hand-in')).toBeDisabled();
	await expect(page.locator('#dont-know')).toBeDisabled();
	await sheet.press('Control+Enter');
	await sheet.press('B');
	await expect(sheet).toBeHidden();
	// Alice is signed in again without this page hearing of it.
	session.unread = undefined;
	session.userId = 'alice-398';
	await page.getByRole('button', { name: 'Look again' }).click();
	await expect(sheet).toHaveValue('Alice half a thought');
	await expect(sheet).toBeEditable();
	assert.deepEqual((await store.read('alice-398', room.mapId, room.roomId)).record.door, []);
	await page.locator('#hand-in').click();
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	assert.deepEqual((await store.read('alice-398', room.mapId, room.roomId)).record.door.map(({ answer: words }) => words), ['Alice half a thought']);
});

test('a learner who leaves during a slow check keeps every word written before it', async (t) => {
	const { page, session, back } = await alices(t, 400);
	const sheet = page.locator('#door-answer');
	await sheet.fill('Original');
	session.slow = 600;
	await back();
	await expect(sheet).not.toBeEditable();
	await page.evaluate(() => { window.dispatchEvent(new Event('blur')); });
	await page.reload();
	await expect(sheet).toHaveValue('Original');
	await back();
	await expect(sheet).not.toBeEditable();
	await expect(sheet).toBeEditable();
	await sheet.fill('Original, and more');
	await page.locator('#hand-in').click();
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	assert.deepEqual((await store.read('alice-400', room.mapId, room.roomId)).record.door.map(({ answer: words }) => words), ['Original, and more']);
});

test('the same words sent on purpose from two tabs are two messages', async (t) => {
	const { page, said, another } = await atTheDesk(t, 402);
	const other = await another();
	await answer(page, 'The consequences');
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	await answer(other, 'The consequences');
	await expect(other.locator('.pending')).toHaveCount(0);
	assert.deepEqual(await said(), ['The consequences', 'The consequences']);
});

test('a message refused because the session ended stays on the page to send again', async (t) => {
	const { page, said } = await atTheDesk(t, 403);
	net.out = true;
	await answer(page, 'Not yet sent');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	await expect(page.locator('.turn.you')).toHaveText(['Not yet sent']);
	net.out = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	assert.deepEqual(await said(), ['Not yet sent']);
});

test('unsent words to the tutor wait for their owner while she is signed out or someone else is signed in', async (t) => {
	const { page, session, box, back, said } = await atTheDesk(t, 406);
	await box.fill('Not sent yet');
	session.signedOut = true;
	await back();
	await expect(page.getByText('You’re signed out')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Sign in' })).toHaveAttribute('target', '_blank');
	await expect(box).toBeHidden();
	session.signedOut = false;
	session.userId = 'bob-406';
	await back();
	await expect(page.getByText('opened from another account')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Sign in' })).toBeHidden();
	session.userId = 'alice-406';
	await back();
	await expect(box).toHaveValue('Not sent yet');
	await page.locator('#send').click();
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	assert.deepEqual(await said(), ['Not sent yet']);
});

test('a message refused while someone else was signed in is still there to send when its writer is back', async (t) => {
	const { page, session, back, said } = await atTheDesk(t, 407);
	net.out = true;
	await answer(page, 'Legitimate message');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	session.userId = 'bob-407';
	await back();
	await expect(page.getByText('Legitimate message')).toBeHidden();
	net.out = false;
	session.userId = 'alice-407';
	session.slow = 500;
	await back();
	// It waits for the check like every other send.
	await expect(page.getByRole('button', { name: 'Try again', includeHidden: true })).toBeDisabled();
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('#stage')).toContainText('Right, the second.');
	assert.deepEqual(await said(), ['Legitimate message']);
});

test('two failed messages, both tried again, are stored once each', async (t) => {
	const { page, said, another } = await atTheDesk(t, 408);
	const other = await another();
	net.tutorDown = true;
	for (const [tab, words] of [[page, 'First'], [other, 'Second']]) {
		await answer(tab, words);
		await expect(tab.getByRole('button', { name: 'Try again' })).toBeVisible();
	}
	net.tutorDown = false;
	for (const tab of [page, other]) {
		await tab.getByRole('button', { name: 'Try again' }).click();
		await expect(tab.getByRole('button', { name: 'Try again' })).toHaveCount(0);
		await expect(tab.locator('.pending')).toHaveCount(0);
	}
	assert.deepEqual(await said(), ['First', 'Second']);
});

test('trying a message again never adds to what another tab stored while the tutor owes a reply', async (t) => {
	const { page, said } = await atTheDesk(t, 409);
	const at = ['alice-409', room.mapId, room.roomId];
	const stored = async (change) => { const { record, version } = await store.read(...at); await store.write(...at, { ...record, ...change(record) }, version); };
	net.tutorDown = true;
	await answer(page, 'Old');
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	// The reply to it was stored but lost on the way, and another tab's next message is waiting.
	await stored(({ teach }) => ({ teach: { ...teach, turns: [...teach.turns, { who: 'tutor', text: 'Lost on the way' }, { who: 'learner', text: 'New' }] } }));
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
	assert.deepEqual(await said(), ['Old', 'New']);
	// The next day's miss began a new session, and its first message is waiting.
	await stored(({ tries, teach }) => ({ tries: [...tries, tries.at(-1)], teach: { worked: [], turns: [teach.turns[0], { who: 'learner', text: 'Today' }, { who: 'tutor', text: 'Go on.' }] } }));
	net.tutorDown = false;
	await page.getByRole('button', { name: 'Try again' }).click();
	await expect(page.locator('.turn.error')).toContainText('This session has ended');
	assert.deepEqual(await said(), ['Today']);
});

test('unsent words wait on a page that was opened as a guest, too', async (t) => {
	const session = { maps: createSqliteSkillMapStore(':memory:'), userId: 'guest-410', kind: 'guest' };
	t.after(() => session.maps.close());
	session.registered = true;
	const { page } = await lab(t, { width: 410, height: 844 }, session);
	await page.goto(`${origin}/room-lab.html`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await missBoth(page);
	await page.getByRole('button', { name: 'Go to the tutor' }).click();
	const box = page.locator('#message');
	await box.fill('Not sent yet');
	const back = () => page.evaluate(() => { window.dispatchEvent(new Event('focus')); });
	session.signedOut = true;
	await back();
	await expect(page.getByText('You’re signed out')).toBeVisible();
	session.signedOut = false;
	await back();
	await expect(box).toHaveValue('Not sent yet');
});

test('a message to a session that has ended is never offered for the next day’s session', async (t) => {
	const { page, box, said } = await atTheDesk(t, 411);
	const at = ['alice-411', room.mapId, room.roomId];
	const stored = async (change) => { const { record, version } = await store.read(...at); await store.write(...at, { ...record, ...change(record) }, version); };
	// The next day, another tab is at the door.
	await stored(() => ({ door: [] }));
	await answer(page, 'About yesterday’s question');
	await expect(page.locator('.turn.error')).toContainText('This session has ended, so your last message can’t be answered here.');
	await expect(page.locator('.turn.you')).toHaveText(['About yesterday’s question']);
	await expect(box).toBeHidden();
	await expect(page.getByRole('button', { name: 'Try again' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Back to the room' }).click();
	await expect(page.locator('#room-state')).toContainText('1 of 2');
	await expect(page.locator('#door-answer')).toHaveValue('');
	assert.deepEqual(await said(), []);
});

test('a message that lost to another tab still shows when the session ends before it is sent again', async (t) => {
	const { page, said } = await atTheDesk(t, 415);
	const at = ['alice-415', room.mapId, room.roomId];
	const stored = async (change) => { const { record, version } = await store.read(...at); await store.write(...at, { ...record, ...change(record) }, version); };
	net.race = () => stored(({ teach }) => ({ teach: { ...teach, turns: [...teach.turns, { who: 'learner', text: 'From the other tab' }] } }));
	await answer(page, 'From this tab');
	await expect(page.locator('.turn.error')).toContainText('Another tab wrote here first');
	// The next day, another tab is at the door.
	await stored(() => ({ door: [] }));
	await page.locator('#send').click();
	await expect(page.locator('.turn.error')).toContainText('This session has ended');
	await expect(page.locator('.turn.you')).toHaveText(['From the other tab', 'From this tab']);
	assert.deepEqual(await said(), ['From the other tab']);
});

test('a page still loading its last picture never takes the pen from a learner who is already writing', async (t) => {
	const session = { maps: createSqliteSkillMapStore(':memory:'), userId: 'alice-416', kind: 'registered' };
	t.after(() => session.maps.close());
	const { page } = await lab(t, { width: 416, height: 844 }, session);
	let arrive;
	const late = new Promise((resolve) => { arrive = resolve; });
	await page.route('**/late.png', async (route) => { await late; await route.abort(); });
	await page.addInitScript(() => { document.addEventListener('DOMContentLoaded', () => { const late = new Image(); late.src = '/late.png'; document.body.append(late); }); });
	await page.goto(`${origin}/room-lab.html`, { waitUntil: 'commit' });
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	const box = page.locator('#door-answer');
	await expect(box).toBeEditable();
	await box.pressSequentially('Half a ');
	let asked = 0;
	await page.route('**/api/session*', (route) => { asked += 1; return new Promise(() => {}); });
	arrive();
	await page.waitForLoadState('load');
	await box.pressSequentially('thought');
	await expect(box).toHaveValue('Half a thought');
	await expect(page.getByRole('button', { name: 'Hand in' })).toBeEnabled();
	assert.equal(asked, 0);
});

test('a learner who opened the page as a guest sees it again after signing in to their account', async (t) => {
	const { page, session, back } = await alices(t, 412);
	await page.locator('#door-answer').fill('Alice half a thought');
	Object.assign(session, { userId: 'account-412', aliases: ['alice-412'] });
	await back();
	await expect(page.locator('#door-answer')).toBeEditable();
	await expect(page.locator('#door-answer')).toHaveValue('Alice half a thought');
	Object.assign(session, { userId: 'stranger-412', aliases: ['someone-412'] });
	await back();
	await expect(page.getByText('opened from another account')).toBeVisible();
});

for (const order of ['before', 'after'])
	test(`a too-long message, refused ${order} the next day’s session began, never reaches it`, async (t) => {
		const { page, box, said } = await atTheDesk(t, order === 'before' ? 413 : 414);
		const at = [`alice-${order === 'before' ? 413 : 414}`, room.mapId, room.roomId];
		const nextDay = async () => {
			const { record, version } = await store.read(...at);
			await store.write(...at, { ...record, tries: [...record.tries, record.tries.at(-1)], teach: { worked: [], turns: record.teach.turns.slice(0, 1) } }, version);
		};
		if (order === 'after') await nextDay();
		await answer(page, 'x'.repeat(16_001));
		if (order === 'before') {
			await expect(box).toHaveValue('x'.repeat(16_001));
			await nextDay();
			await answer(page, 'Yesterday’s words');
		}
		await expect(page.locator('.turn.error')).toContainText('This session has ended');
		await expect(box).toBeHidden();
		assert.deepEqual(await said(), []);
	});
