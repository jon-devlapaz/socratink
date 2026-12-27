import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { startStaticServer } from './static-test-server.mjs';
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
// A tutor question with a lead-in, as a real reply has: on a short phone this step alone fills most of the view.
const askedStep = [
	{ role: 'user', display: 'visible', submissionId: 'asked', parts: [{ type: 'text', text: 'It floats because wood is light, so the water can hold it up.' }] },
	{ role: 'assistant', display: 'visible', submissionId: 'asked', parts: [{ type: 'text', text:
		'That is a reasonable guess, and many people start there. Notice that your answer depends on one assumption you have not said out loud.\n\nA steel ship weighs thousands of tons, far more than any log, and it floats too. So weight alone cannot be the whole story.\n\nWhich assumption is it?' }] },
];

/** `hold`, when given, keeps the reply stream open until it resolves, so the page waits on Thinking.
 * `streamed`, when given, is sent first as the start of the reply, left unsettled, before the stream waits on `hold`. */
async function openApp(t, viewport, history, hold, streamed) {
	const server = await startStaticServer();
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
	await context.route('**/*', async (route) => {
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
		if (streamed && !messages.some((message) => message.submissionId === 'reply')) {
			const asked = { role: 'user', display: 'visible', submissionId: 'reply', parts: [{ type: 'text', text: learnerText }] };
			const frames = [
				{ type: 'conversation-reset', snapshot: { ...snapshot(), messages: [...messages, asked] } },
				{ type: 'message-started', messageId: 'reply:assistant', submissionId: 'reply' },
				{ type: 'message-delta', messageId: 'reply:assistant', kind: 'text', delta: streamed },
			].map((frame, index) => ({ ...frame, conversationId, position: { batch: 0, index } }));
			streamed = undefined;
			return route.fulfill({ status: 200, contentType: 'text/event-stream', body: frames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join('') });
		}
		if (hold) await hold;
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
	page.setDefaultTimeout(15_000);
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
// so the question and the composer stay together. Earlier steps rests on the step it leads back from: at the top of
// the column it floated alone over up to 300px of blank paper (final dogfood 2026-12-15, item 11).
for (const viewport of [{ width: 1920, height: 1000 }, { width: 756, height: 900 }, { width: 390, height: 844 }]) {
	test(`${viewport.width}x${viewport.height}: a short current step rests on the writing field, Earlier steps on it`, async (t) => {
		const page = await openApp(t, viewport, [...earlierSteps, ...currentStep]);
		await expect(page.getByText('What decides whether something floats?', { exact: true })).toBeVisible();
		const gaps = await page.evaluate(() => {
			const turns = [...document.querySelectorAll('#active-turn > *')].filter((node) => node.getBoundingClientRect().height > 0);
			const toggle = document.querySelector('#trail-toggle').getBoundingClientRect();
			return {
				composer: document.querySelector('.composer-shell').getBoundingClientRect().top - turns.at(-1).getBoundingClientRect().bottom,
				toggle: turns[0].getBoundingClientRect().top - toggle.bottom,
			};
		});
		assert.ok(gaps.composer >= 0 && gaps.composer <= 64, `gap above the writing field is ${Math.round(gaps.composer)}px`);
		assert.ok(gaps.toggle >= 0 && gaps.toggle <= 24, `Earlier steps ends ${Math.round(gaps.toggle)}px above the step`);
		// Opened, the earlier steps (taller than the view here) show under the link, which stays above them.
		await page.locator('#trail-toggle').click();
		await expect(page.locator('#messages')).toBeVisible();
		const open = await page.evaluate(() => {
			const scroller = document.querySelector('.active-scroll').getBoundingClientRect();
			const toggle = document.querySelector('#trail-toggle').getBoundingClientRect();
			return { toggleAbove: toggle.bottom <= scroller.top + 1, fills: scroller.top - toggle.bottom <= 1 && toggle.top <= innerHeight * 0.2 };
		});
		assert.deepEqual(open, { toggleAbove: true, fills: true }, 'opened, Earlier steps tops the column and the steps fill it below the link');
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
	// A reply is newer, so here the key is Latest. A room's opening says More below (room-opening-reload.test.mjs).
	await expect(page.locator('#jump-latest')).toHaveAccessibleName(/^jump to latest$/i);
	// Latest sits in the space reserved under the reply, never over its words (UX dogfood item 11).
	const clearance = await page.evaluate(() => document.querySelector('#jump-latest').getBoundingClientRect().top
		- document.querySelector('.active-scroll').getBoundingClientRect().bottom);
	assert.ok(clearance >= 0, `Latest overlaps the reply by ${Math.round(-clearance)}px`);
	await page.locator('#jump-latest').click();
	await expect(page.getByText('Reply line 24', { exact: false })).toBeInViewport();
});

// A learner sends an answer on a short phone (393x659 is Safari's visible area on an iPhone 15). Once sent, their
// words and the reply on its way are the current step: they rest on the writing field, in view, and the question
// above may scroll up. On main they waited below the fold under Latest (expensive audit 2026-12-14, item 1).
test('393x659: a sent answer and Thinking rest on the writing field, in view', async (t) => {
	let release;
	const hold = new Promise((done) => { release = done; });
	const page = await openApp(t, { width: 393, height: 659 }, [...earlierSteps, ...askedStep], hold);
	await expect(page.locator('#active-turn .turn-question')).toHaveText('Which assumption is it?');
	await page.locator('#message').fill(learnerText);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	await expect(page.locator('#active-turn .turn.pending')).toBeVisible();
	const placement = () => page.evaluate(() => {
		const scroller = document.querySelector('.active-scroll').getBoundingClientRect();
		const fade = document.querySelector('.active-scroll.is-fading-bottom')
			? parseFloat(document.querySelector('.active-scroll').style.getPropertyValue('--scroll-fade-b')) || 0 : 0;
		const sent = [...document.querySelectorAll('#active-turn > .turn.you')].at(-1).getBoundingClientRect();
		const thinking = document.querySelector('#active-turn > .turn.pending').getBoundingClientRect();
		const composer = document.querySelector('.composer-shell').getBoundingClientRect();
		return {
			sentInView: sent.top >= scroller.top - 1 && sent.bottom <= scroller.bottom - fade + 1,
			thinkingInView: thinking.top >= scroller.top - 1 && thinking.bottom <= scroller.bottom - fade + 1,
			gap: Math.round(composer.top - thinking.bottom),
			latest: !document.querySelector('#jump-latest').hidden,
			detail: `scroller ${Math.round(scroller.top)}-${Math.round(scroller.bottom)} (fade ${fade}px), sent ${Math.round(sent.top)}-${Math.round(sent.bottom)}, Thinking ${Math.round(thinking.top)}-${Math.round(thinking.bottom)}, composer ${Math.round(composer.top)}`,
		};
	});
	await expect.poll(async () => {
		const seen = await placement();
		return seen.sentInView && seen.thinkingInView && seen.gap >= 0 && seen.gap <= 64 && !seen.latest ? 'resting' : seen.detail;
	}, { message: 'the sent answer and Thinking rest on the writing field, in view' }).toBe('resting');

	release();
	await expect(page.locator('#active-turn')).toContainText('Reply line 24');
	await expect(page.locator('#active-turn > .turn').first()).toContainText(learnerText);
	await expect.poll(async () => {
		const start = await currentStart(page);
		return start.top >= start.scrollerTop + start.fade - 1 && start.top <= start.scrollerTop + start.fade + 24;
	}, { message: 'after the reply the learner’s answer starts just below the top fade' }).toBe(true);
});

// Break-ui, 2026-12-17: on the shortest phone the writing card grew until one line of the question was left.
test('320x568: a long answer being written leaves most of the screen to the question above it', async (t) => {
	const page = await openApp(t, { width: 320, height: 568 }, askedStep);
	await page.locator('#message').fill('The water pushes up with a force equal to the weight it moves aside. '.repeat(12));
	const share = await page.locator('#message').evaluate((field) => field.offsetHeight / innerHeight);
	assert.ok(share < 1 / 3, `the writing field takes ${Math.round(share * 100)}% of the screen`);
});

// Final dogfood 2026-12-15, item 10: "Thinking" stayed above the reply's words while they streamed in, so the page
// said the tutor was still thinking under words it was already writing. The words replace it, from its place.
test('390x844: the reply\'s first words take Thinking\'s place, and Thinking leaves', async (t) => {
	let release;
	const hold = new Promise((done) => { release = done; });
	const page = await openApp(t, { width: 390, height: 844 }, [...earlierSteps, ...askedStep], hold, 'Take it to Coding');
	await expect(page.locator('#active-turn .turn-question')).toHaveText('Which assumption is it?');
	await page.locator('#message').fill(learnerText);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	const pending = page.locator('#active-turn > .turn.pending');
	await expect(pending.locator('.turn-markdown')).toHaveText('Take it to Coding');
	const seen = await pending.evaluate((turn) => {
		const words = turn.querySelector('.turn-markdown').getBoundingClientRect();
		const label = turn.querySelector('.thinking-label');
		return { thinking: Boolean(label && label.getClientRects().length), offset: Math.round(words.top - turn.getBoundingClientRect().top) };
	});
	assert.deepEqual(seen, { thinking: false, offset: 0 }, 'the words start the pending turn and no Thinking line sits above them');
	// Stop stays in the writing field while the words arrive: the reply is still running.
	await expect(page.getByRole('button', { name: 'Stop reply' })).toBeVisible();
	release();
	await expect(page.locator('#active-turn')).toContainText('Reply line 24');
});
