import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { startStaticServer } from './static-test-server.mjs';
import { chromium } from 'playwright';
import { listenOnFreePort } from './vite-test-server.mjs';

let server;
let browser;
let origin;

before(async () => {
	server = await startStaticServer();
	await listenOnFreePort(server);
	origin = `http://127.0.0.1:${server.httpServer.address().port}`;
	browser = await chromium.launch({ headless: true });
});
after(async () => {
	await browser?.close();
	await server?.close();
});

/** Two tabs on one conversation: empty, or with `past` one finished exchange, so the logo has a conversation to leave. */
async function emptyTabs(t, { past = false } = {}) {
	const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
	t.after(() => context.close());
	const errors = [];
	const mutations = [];
	const navigations = [];
	t.after(() => assert.deepEqual(errors, []));
	await context.route('**/*', async (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === '/api/session') {
			return route.fulfill({ json: { userId: 'guest-start-over-test', aliases: [], kind: 'guest' } });
		}
		if (!url.pathname.startsWith('/api/')) return route.continue();
		if (request.method() !== 'GET') {
			mutations.push(`${request.method()} ${url.pathname}`);
			return route.abort();
		}
		if (url.pathname.startsWith('/api/agents/chat/')) {
			return route.fulfill({ json: past ? { v: 1, conversationId: 'synthetic', settlements: [{ submissionId: 's1', outcome: 'completed' }], messages: [
				{ role: 'user', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: 'Why do tides happen?', state: 'done' }] },
				{ role: 'assistant', display: 'visible', submissionId: 's1', parts: [{ type: 'text', text: 'The Moon pulls on the oceans.', state: 'done' }] },
			] } : { v: 1, conversationId: 'synthetic', messages: [], settlements: [] } });
		}
		if (url.pathname === '/api/auth/providers') {
			return route.fulfill({ json: { google: false, github: false } });
		}
		return route.abort();
	});
	const pages = [];
	for (let index = 0; index < 2; index++) {
		const page = await context.newPage();
		page.on('pageerror', (error) => errors.push(error.message));
		await page.goto(origin);
		await page.waitForFunction(() => document.querySelector('#message')?.disabled === false);
		// A reload loads a new document. Back steps add history entries in the same document (back-steps.ts), so they do not count.
		page.on('domcontentloaded', () => navigations.push(index));
		pages.push(page);
	}
	const ids = () => Promise.all(pages.map((page) => page.evaluate(() =>
		localStorage.getItem('socratink-chat-conversation-id'))));
	const originalIds = await ids();
	assert.ok(originalIds[0]);
	assert.equal(originalIds[0], originalIds[1]);
	return {
		pages,
		async unchanged() {
			assert.deepEqual(await ids(), originalIds, 'conversation IDs stay unchanged in both tabs');
			assert.deepEqual(navigations, [], 'neither tab reloads');
			assert.deepEqual(mutations, [], 'no server mutation occurs');
		},
	};
}

/** The logo goes Home: the one way to start over since the drawer lost New topic (2027-01-02). */
async function startOver(page) {
	assert.equal(await page.locator('#home-trigger').isEnabled(), true, 'the logo is available');
	await page.locator('#home-trigger').click();
}

test('the logo does nothing when both tabs and the conversation are empty', async (t) => {
	const ui = await emptyTabs(t);
	for (const page of ui.pages) assert.equal(await page.locator('#message').inputValue(), '');
	await startOver(ui.pages[0]);
	await ui.pages[0].waitForTimeout(200);
	await ui.unchanged();
	assert.equal(await ui.pages[0].locator('#start-over-dialog').count(), 0, 'an empty session needs no loss warning');
});

test('the logo still warns about a real composer draft and cancel keeps it', async (t) => {
	const ui = await emptyTabs(t, { past: true });
	const page = ui.pages[0];
	await page.locator('#message').fill('A draft, not sent.');
	await startOver(page);
	const dialog = page.locator('#start-over-dialog');
	await dialog.waitFor();
	const description = await dialog.locator('[data-slot="dialog-description"]').innerText();
	assert.match(description, /(?:unsent|haven.t sent)/i);
	assert.ok(description.includes('Everything you sent is saved. You can open it again from History.'));
	await ui.unchanged();
	await dialog.getByRole('button', { name: 'Keep this conversation', exact: true }).click();
	await dialog.waitFor({ state: 'detached' });
	assert.equal(await page.locator('#message').inputValue(), 'A draft, not sent.');
	await ui.unchanged();
});

// Final dogfood of the map cards (2026-12-15): on a phone the two keys wrapped to two rows of different widths, each as
// wide as its words and pushed right. Stacked or side by side, they are one width and fill the row.
test('Go to Home\'s two keys are one width, stacked on a phone and side by side when they fit', async (t) => {
	const ui = await emptyTabs(t, { past: true });
	const page = ui.pages[0];
	await page.locator('#message').fill('A draft, not sent.');
	await startOver(page);
	const dialog = page.locator('#start-over-dialog');
	await dialog.waitFor();
	// Both keys and their row are read in one frame once the dialog's own motion has ended: read one at a time under load,
	// they were caught in two frames of its scale-in (check:fast, 2026-12-15: 214.3 and 212.3px).
	const keys = () => dialog.evaluate(async (element) => {
		await Promise.all(element.getAnimations({ subtree: true }).filter((motion) => motion.effect?.getTiming().iterations !== Infinity)
			.map((motion) => motion.finished.catch(() => {})));
		const box = (selector) => element.querySelector(selector).getBoundingClientRect().toJSON();
		return { keep: box('.start-over-actions > :not(#start-over-confirm)'), leave: box('#start-over-confirm'), row: box('.start-over-actions') };
	});
	const phone = await keys();
	assert.ok(Math.abs(phone.keep.width - phone.leave.width) < 1, `one width on a phone (${phone.keep.width} and ${phone.leave.width})`);
	assert.ok(Math.abs(phone.keep.width - phone.row.width) < 1, 'stacked, each fills the row');
	await page.setViewportSize({ width: 1440, height: 900 });
	const wide = await keys();
	assert.ok(Math.abs(wide.keep.width - wide.leave.width) < 1, `one width when wide (${wide.keep.width} and ${wide.leave.width})`);
	assert.equal(Math.round(wide.keep.y), Math.round(wide.leave.y), 'side by side when they fit');
	await ui.unchanged();
});
