import assert from 'node:assert/strict';
import { basename } from 'node:path';
import { after, before, test } from 'node:test';
import { Hono } from 'hono';
import { createServer } from 'vite';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { appConfig } from '../src/config/app.config.ts';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { labRoom } from '../src/learning/room-lab.ts';
import { mountRoomLabRoute } from '../src/server/room-lab-route.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

/** Set to make the stand-in server drop the next door answer, as a lost connection would, or its tutor fail to reply. */
export const net = { doorDown: false, tutorDown: false, race: undefined, out: false, lost: false, long: false, slowDoor: false };
export const store = createSqliteRoomLabStore(':memory:');

// The room lab page in a real browser, on the real route with a stand-in model. Failure cases: a miss at the door
// opens the room; teaching shows at the door; the door can be tried again on the day of a miss; the next day asks
// the same questions; a reload loses the session; a key idea reaches the page before the tutor; the page runs off
// a phone screen.
export const room = labRoom('utilitarianism', 'consequences');
export const shots = process.env.ROOM_LAB_SHOTS;
let server;
export let browser;
export let origin;

before(async () => {
	server = await createServer({ configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname, cacheDir: new URL(`../.cache/vite-${basename(process.argv[1])}`, import.meta.url).pathname, server: { host: '127.0.0.1', port: 0, hmr: false, watch: null } });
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
		if (replies === 1) return { content: [{ type: 'text', text: net.long ? Array.from({ length: 9 }, (_, at) => `Paragraph ${at}. The first speaker judges the act itself, and the second looks at what follows from it.`).join('\n\n') : 'Right, the second.' }, { type: 'toolCall', id: 'q2', name: 'ask_question', arguments: { question: 'A promise is broken to save a life. What would that speaker look at?' } }] };
		return { content: [{ type: 'text', text: 'You wrote "the first one". That speaker calls the act wrong whatever follows.' },
			{ type: 'toolCall', id: 'e', name: 'show_worked_example', arguments: { title: 'Two reasons not to steal', steps: ['"It is against the rules" judges the act.', '"The owner is harmed" judges what follows.'] } },
			{ type: 'toolCall', id: 'q', name: 'ask_question', arguments: { question: 'A doctor lies to calm a patient. Which speaker would allow it, and what do they look at?' } }] };
	};
	return { complete, converse, model: 'test-model' };
}

export async function lab(t, { width, height, colorScheme }, session) {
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
			if (net.lost) return route.abort();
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

export const answer = async (page, words) => { const box = page.locator('#door-answer:visible, #message:visible'); await box.fill(words); await page.locator('#hand-in:visible, #send:visible').click(); };

/** Alice's signed-in page, on a phone, and what the browser does when a tab comes back into view. `session` says who is signed in now. */
export async function alices(t, width) {
	const maps = createSqliteSkillMapStore(':memory:');
	t.after(() => maps.close());
	const session = { maps, userId: `alice-${width}`, kind: 'registered' };
	const { page, sent } = await lab(t, { width, height: 844 }, session);
	await page.goto(`${origin}/room-lab.html#from=${encodeURIComponent(`alice-${width}:typed`)}`);
	await page.getByRole('button', { name: 'Start', exact: true }).click();
	await expect(page.locator('#room-state')).toContainText('1 of 2');
	return { page, sent, session, back: () => page.evaluate(() => { window.dispatchEvent(new Event('focus')); }) };
}
export const missBoth = async (page) => {
	await answer(page, 'Alice private one');
	await expect(page.locator('#room-state')).toContainText('2 of 2');
	await answer(page, 'Alice private two');
	await expect(page.locator('#stage')).toContainText('Alice private two');
};

/** Alice at the tutor's desk, after missing both questions, with the tutor's first turn on the page. */
export async function atTheDesk(t, width) {
	t.after(() => { Object.assign(net, { tutorDown: false, race: undefined, out: false, lost: false, long: false }); });
	const held = await alices(t, width);
	await missBoth(held.page);
	await held.page.getByRole('button', { name: 'Go to the tutor' }).click();
	await expect(held.page.locator('#message')).toBeVisible();
	const said = async () => (await store.read(`alice-${width}`, room.mapId, room.roomId)).record.teach.turns.filter(({ who }) => who === 'learner').map(({ text }) => text);
	/** The same room in a second tab, at the tutor's desk too. `kept` is what a copied tab brings with it. */
	const another = async (kept = {}) => {
		const other = await held.page.context().newPage();
		await other.addInitScript((entries) => { for (const [key, value] of Object.entries(entries)) sessionStorage.setItem(key, value); }, kept);
		await other.goto(held.page.url());
		await other.getByRole('button', { name: 'Back to the tutor' }).click();
		await expect(other.locator('#message')).toBeVisible();
		return other;
	};
	return { ...held, box: held.page.locator('#message'), said, another };
}
