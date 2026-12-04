import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { createServer } from 'vite';
import { appConfig } from '../src/config/app.config.ts';
import { listenOnFreePort } from './vite-test-server.mjs';

// #240: on a tall screen Home sat on the floor of the page with most of the screen empty
// above it, and after a reply the auto-scroll left the start of the step
// under the top fade, a half-clipped line at the top edge.
const sentences = (label, count) => Array.from({ length: count },
	(_, index) => `${label} ${index + 1}: the water pushes up with a force equal to the weight of the water the block moves aside.`).join('\n\n');
const earlierSteps = [1, 2, 3].flatMap((index) => [
	{ role: 'user', display: 'visible', submissionId: `earlier-${index}`, parts: [{ type: 'text', text: `Earlier question ${index}` }] },
	{ role: 'assistant', display: 'visible', submissionId: `earlier-${index}`, parts: [{ type: 'text', text: sentences(`Earlier reply ${index}`, 6) }] },
]);
const currentStep = [
	{ role: 'user', display: 'visible', submissionId: 'current', parts: [{ type: 'text', text: 'Why does a log float?' }] },
	{ role: 'assistant', display: 'visible', submissionId: 'current', parts: [{ type: 'text', text: 'What decides whether something floats?' }] },
];
const learnerText = 'Because wood is less dense than water.';
const longReply = sentences('Reply line', 24);

async function openApp(t, viewport, history) {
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
	const context = await browser.newContext({ viewport, reducedMotion: 'reduce', serviceWorkers: 'block' });
	const messages = [...history];
	const settlements = [...new Set(history.map((message) => message.submissionId))]
		.map((submissionId) => ({ submissionId, outcome: 'completed' }));
	await context.route('**/*', (route) => {
		const request = route.request();
		const url = new URL(request.url());
		if (url.origin !== origin) return route.abort();
		if (url.pathname === appConfig.sessionPath) return route.fulfill({ json: { userId: 'layout-test', aliases: [], kind: 'registered' } });
		if (url.pathname === appConfig.authProvidersPath) return route.fulfill({ json: { google: false, github: false } });
		if (url.pathname === appConfig.conversationsPath) return route.fulfill({ json: { conversations: [] } });
		if (!url.pathname.startsWith(`${appConfig.chatAgentPath}/`)) {
			return url.pathname.startsWith('/api/') ? route.abort() : route.continue();
		}
		const conversationId = decodeURIComponent(url.pathname.slice(appConfig.chatAgentPath.length + 1).split('/')[0]);
		const snapshot = () => ({ v: 1, conversationId, messages: [...messages], settlements: [...settlements] });
		if (request.method() === 'POST') return route.fulfill({ status: 202, json: { submissionId: 'reply' } });
		if (!url.pathname.endsWith('/events')) return route.fulfill({ json: snapshot() });
		const before = snapshot();
		messages.push(
			{ role: 'user', display: 'visible', submissionId: 'reply', parts: [{ type: 'text', text: learnerText }] },
			{ id: 'reply:assistant', role: 'assistant', display: 'visible', submissionId: 'reply', parts: [{ type: 'text', text: longReply, state: 'done' }] },
		);
		settlements.push({ submissionId: 'reply', outcome: 'completed' });
		const frames = [
			{ type: 'conversation-reset', snapshot: before },
			{ type: 'message-started', messageId: 'reply:assistant', submissionId: 'reply' },
			{ type: 'message-delta', messageId: 'reply:assistant', kind: 'text', delta: longReply },
			{ type: 'submission-settled', submissionId: 'reply', outcome: 'completed' },
			{ type: 'conversation-reset', snapshot: snapshot() },
		].map((frame, index) => ({ ...frame, conversationId, position: { batch: 1, index } }));
		return route.fulfill({ status: 200, contentType: 'text/event-stream', body: frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('') });
	});
	const page = await context.newPage();
	page.setDefaultTimeout(5_000);
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	t.after(() => assert.deepEqual(errors, []));
	await page.goto(origin);
	await expect(page.locator('#message')).toBeEnabled();
	await page.evaluate(() => document.fonts.ready.then(() => {}));
	return page;
}

/** Where the current step starts, against the scroller and its top fade. */
function currentStart(page) {
	return page.evaluate(() => {
		const scroller = document.querySelector('.active-scroll');
		const turn = document.querySelector('#active-turn > .turn');
		const box = scroller.getBoundingClientRect();
		const fade = scroller.classList.contains('is-fading-top') ? parseFloat(scroller.style.getPropertyValue('--scroll-fade-t')) || 0 : 0;
		return { top: turn.getBoundingClientRect().top, scrollerTop: box.top, scrollerBottom: box.bottom, fade, height: innerHeight };
	});
}

for (const viewport of [{ width: 1920, height: 1000 }, { width: 756, height: 900 }, { width: 390, height: 844 }]) {
	test(`${viewport.width}x${viewport.height}: Home sits in the upper part of the screen`, async (t) => {
		const page = await openApp(t, viewport, []);
		const heading = await page.getByRole('heading', { name: 'What do you want to learn?' }).boundingBox();
		const composer = await page.locator('#chat').boundingBox();
		const starters = await page.getByRole('list', { name: 'Ways to start' }).boundingBox();
		assert.ok(heading.y / viewport.height <= 0.4, `heading starts ${Math.round(heading.y)}px down a ${viewport.height}px screen`);
		assert.ok(heading.y >= 48, 'heading stays below the header');
		assert.ok(composer.y + composer.height <= viewport.height && starters.y + starters.height <= viewport.height, 'writing field and starters are on screen');
		// Home text shares the composer's text edge, and the boxes share the column edge.
		const edges = await page.evaluate(() => {
			const textStart = (node) => {
				const range = document.createRange();
				range.selectNodeContents(node);
				return range.getClientRects()[0].left;
			};
			const field = document.querySelector('#message');
			return {
				heading: textStart(document.querySelector('#intro-title')),
				invitation: textStart(document.querySelector('.intro p')),
				composerText: field.getBoundingClientRect().left + parseFloat(getComputedStyle(field).paddingLeft),
				composerBox: document.querySelector('#chat').getBoundingClientRect().left,
				startersBox: document.querySelector('ul[aria-label="Ways to start"] button').getBoundingClientRect().left,
			};
		});
		for (const name of ['heading', 'invitation']) {
			assert.ok(Math.abs(edges[name] - edges.composerText) <= 1, `${name} text starts at ${edges[name]}px, composer text at ${edges.composerText}px`);
		}
		assert.ok(Math.abs(edges.startersBox - edges.composerBox) <= 1, `starters start at ${edges.startersBox}px, writing field at ${edges.composerBox}px`);
		// Words, then the writing field with its starters: tight inside a group, wider between.
		const box = (selector) => page.locator(selector).evaluate((node) => node.getBoundingClientRect().toJSON());
		const [title, invitation, field, list] = await Promise.all(['#intro-title', '.intro p', '#chat', 'ul[aria-label="Ways to start"]'].map(box));
		const inside = [invitation.top - title.bottom, list.top - field.bottom];
		const between = field.top - invitation.bottom;
		for (const gap of inside) assert.ok(Math.abs(gap - inside[0]) <= 1, `gaps inside the groups are ${inside.join(' and ')}px`);
		assert.ok(between >= 2 * inside[0], `gap between the groups is ${between}px, inside them ${inside[0]}px`);
	});
}

// A short current step rests on the writing field, with the free space above it (#158),
// so the question and the composer stay together. Earlier steps stay at the top of the column.
for (const viewport of [{ width: 1920, height: 1000 }, { width: 756, height: 900 }, { width: 390, height: 844 }]) {
	test(`${viewport.width}x${viewport.height}: a short current step rests on the writing field`, async (t) => {
		const page = await openApp(t, viewport, [...earlierSteps, ...currentStep]);
		await expect(page.getByText('What decides whether something floats?', { exact: true })).toBeVisible();
		const gap = await page.evaluate(() => {
			const turns = [...document.querySelectorAll('#active-turn > *')].filter((node) => node.getBoundingClientRect().height > 0);
			return document.querySelector('.composer-shell').getBoundingClientRect().top - turns.at(-1).getBoundingClientRect().bottom;
		});
		assert.ok(gap >= 0 && gap <= 64, `gap above the writing field is ${Math.round(gap)}px`);
		const toggle = await page.locator('#trail-toggle').boundingBox();
		assert.ok(toggle.y / viewport.height <= 0.2, 'Earlier steps stays at the top of the column');
	});
}

test('756x900: after a long reply the start of the step is in view, clear of the fade', async (t) => {
	const page = await openApp(t, { width: 756, height: 900 }, [...earlierSteps, ...currentStep]);
	await page.locator('#trail-toggle').click();
	await expect(page.locator('#messages')).toBeVisible();
	await page.locator('#message').fill(learnerText);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('#active-turn')).toContainText('Reply line 24');
	await expect.poll(async () => {
		const start = await currentStart(page);
		return start.top >= start.scrollerTop + start.fade - 1 && start.top <= start.scrollerTop + start.fade + 24;
	}, { message: 'the learner’s answer starts just below the top fade' }).toBe(true);
	await expect(page.locator('#active-turn > .turn').first()).toContainText(learnerText);
	await expect(page.locator('#jump-latest')).toBeVisible();
	// Latest sits in the space reserved under the reply, never over its words (UX dogfood item 11).
	const clearance = await page.evaluate(() => document.querySelector('#jump-latest').getBoundingClientRect().top
		- document.querySelector('.active-scroll').getBoundingClientRect().bottom);
	assert.ok(clearance >= 0, `Latest overlaps the reply by ${Math.round(-clearance)}px`);
	await page.locator('#jump-latest').click();
	await expect(page.getByText('Reply line 24', { exact: false })).toBeInViewport();
});
