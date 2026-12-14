import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { clientFor, gate, until } from './durable-smoke-support.mjs';
import { assertAccessible } from './browser-accessibility.mjs';
import { verifySignInBrowser } from './sign-in-browser-smoke.mjs';

async function openBrowser(app, session, conversationId, out) {
	const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
	const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
	const context = await browser.newContext({ viewport: { width: 1000, height: 900 }, reducedMotion: 'reduce' });
	await context.addCookies(session.cookie.split(';').map((pair) => {
		const equals = pair.indexOf('=');
		return { name: pair.slice(0, equals).trim(), value: pair.slice(equals + 1), url: app.origin };
	}));
	await context.addInitScript((id) => localStorage.setItem('socratink-chat-conversation-id', id), conversationId);
	await context.route('**/*', (route) => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort());
	const page = await context.newPage();
	const errors = [];
	page.on('pageerror', (error) => errors.push(error.message));
	const paths = [];
	page.on('request', (request) => paths.push(new URL(request.url()).pathname));
	page.setDefaultTimeout(15_000);
	await mkdir(out, { recursive: true });
	return { browser, page, errors, paths };
}

export async function verifyDurableBrowser({ app, session, fixture, out }) {
	const marker = 'DURABLE_BROWSER';
	const reasoning = 'I am comparing this synthetic learner response with the earlier evidence.';
	const text = 'The synthetic browser reply is complete.';
	const held = gate();
	fixture.plan(marker, { reasoning, text, afterReasoning: held });
	const id = `${session.userId}:durable-browser`;
	const { browser, page, errors, paths } = await openBrowser(app, session, id, out);
	try {
		await page.goto(app.origin);
		await page.locator('#message').fill(marker);
		await page.getByRole('button', { name: 'Send message', exact: true }).click();
		await until(async () => fixture.count(marker) === 1
			&& (await page.locator('#active-turn .pending .thinking-label').innerText().catch(() => '')).includes('Thinking'),
			'the browser shows a plain status line while the provider remains held');
		// The status is one line of text: no toggle that pretends to open reasoning steps.
		await expect(page.locator('#active-turn .pending [aria-expanded]')).toHaveCount(0);
		await until(async () => (await clientFor(app, session, id).history()).messages.some((m) => m.role === 'assistant'),
			'the held reply has started on the server');
		assert.equal((await page.locator('body').innerText()).includes(reasoning), false, 'raw reasoning never shows to the learner');
		await expect(page.locator('#active-turn .assistant')).toHaveCount(0);
		assert.equal(await page.locator('#active-turn .you p').innerText(), marker);
		await page.screenshot({ path: join(out, 'reasoning-pending.png') });
		await page.reload();
		await page.locator('#active-turn .request-state.recovery').waitFor();
		// After a reload the outcome is unknown: the page offers Reconnect, and no Stop is left in the Send slot.
		await expect(page.locator('.composer-stop')).toHaveCount(0);
		await assertAccessible(page, 'Pending reply after reload');
		assert.equal(fixture.count(marker), 1, 'pending reload must not resubmit');
		await page.screenshot({ path: join(out, 'reasoning-recovery.png') });
		held.release();
		await until(async () => (await page.locator('#active-turn .assistant').allTextContents()).join('').includes(text),
			'reloaded browser reattaches to existing admission');
		assert.equal((await page.locator('#active-turn .assistant').innerText()).includes(reasoning), false);
		assert.equal((await page.locator('#active-turn .you').innerText()).includes(reasoning), false);
		await assertHiddenRoute(page);
		await page.screenshot({ path: join(out, 'reasoning-completed.png') });
		await page.reload();
		await page.locator('#active-turn .assistant').filter({ hasText: text }).waitFor();
		await assertHiddenRoute(page);
		assert.equal(fixture.count(marker), 1);
		assert.equal((await clientFor(app, session, id).history()).settlements.at(-1).outcome, 'completed');
		await page.screenshot({ path: join(out, 'reasoning-reloaded.png') });
		await verifyLiveText(page, fixture, out);
		const signIn = await verifySignInBrowser({ browser, app, fixture });
		assert.ok(paths.some((path) => path.endsWith('/events')), 'the browser follows turns over SSE');
		assert.deepEqual(errors, []);
		return { browser: browser.version(), statusInsteadOfReasoning: true, pendingReloadNoResubmit: true,
			completedReload: true, liveTextBeforeSettlement: true, liveRevealMarked: true,
			signInSurvivesReload: true, ...signIn, screenshots: 6 };
	} finally {
		held.release();
		await browser.close();
	}
}

// Failure cases: reply text waits for settlement; the settled turn repeats it.
async function verifyLiveText(page, fixture, out) {
	const marker = 'DURABLE_LIVE_TEXT';
	const words = 'The live reply arrives while the model is still writing.';
	const held = gate();
	fixture.plan(marker, { text: 'The **live** reply arrives while the model is still writing.', afterText: held });
	await page.locator('#message').fill(marker);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	const live = page.locator('#active-turn .turn.pending .turn-markdown');
	await until(async () => (await live.isVisible()) && (await live.innerText()) === words, 'reply text shows while the provider is held');
	assert.equal(await live.locator('strong').innerText(), 'live', 'live text renders as markdown');
	await expect(live, 'streaming text is not announced word by word').toHaveAttribute('aria-hidden', 'true');
	await expect(page.locator('#active-turn .assistant').filter({ hasText: words }), 'the turn has not settled').toHaveCount(0);
	await page.screenshot({ path: join(out, 'live-text-pending.png') });
	held.release();
	await page.locator('#active-turn .assistant').filter({ hasText: words }).waitFor();
	await expect(page.locator('#active-turn .turn.pending')).toHaveCount(0);
	const shown = await page.locator('#active-turn').innerText();
	assert.equal(shown.split(words).length - 1, 1, 'the settled reply shows its text exactly once');
	await page.screenshot({ path: join(out, 'live-text-settled.png') });
	await verifyLiveReveal(page, fixture);
}

// Failure case: supplied text shows live before its reveal mark.
async function verifyLiveReveal(page, fixture) {
	const marker = 'DURABLE_LIVE_REVEAL';
	const supplied = 'A synthetic hint, supplied live.';
	const held = gate();
	fixture.plan(marker, { tools: [{ name: 'mark_reveal', arguments: { kind: 'hint' } }] }, { text: supplied, afterText: held });
	await page.evaluate(() => {
		window.unmarkedLiveText = [];
		new MutationObserver(() => {
			const live = document.querySelector('#active-turn .turn.pending .turn-markdown');
			if (live && !live.hidden && !live.classList.contains('reveal-copy')) window.unmarkedLiveText.push(live.textContent);
		}).observe(document.querySelector('#active-turn'), { childList: true, subtree: true, characterData: true, attributes: true });
	});
	await page.locator('#message').fill(marker);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
	const live = page.locator('#active-turn .turn.pending .turn-markdown.reveal-copy');
	await until(async () => (await live.isVisible()) && (await live.innerText()).includes(supplied), 'supplied text shows live with its mark');
	assert.equal(await live.locator('.reveal-mark').innerText(), 'Hint from Socratink');
	held.release();
	await page.locator('#active-turn .assistant .reveal-copy').filter({ hasText: supplied }).waitFor();
	assert.deepEqual(await page.evaluate(() => window.unmarkedLiveText), [], 'supplied text never showed live without its mark');
}

export async function verifyDurableHistoryBrowser({ app, session, conversationId, expectedText, question, reveal, out }) {
	const { browser, page, errors } = await openBrowser(app, session, conversationId, out);
	try {
		for (const action of ['loaded', 'reloaded']) {
			if (action === 'loaded') await page.goto(app.origin); else await page.reload();
			await page.locator('#active-turn .assistant').waitFor();
			assert.ok((await page.locator('#active-turn .assistant').innerText()).includes(expectedText));
			await assertHiddenRoute(page);
			if (question) await page.locator('#active-turn .questionnaire').filter({ hasText: question }).waitFor();
			if (reveal) {
				await expect(page.locator('#active-turn .assistant .reveal-mark')).toHaveCount(1);
				await expect(page.locator('#active-turn .you .reveal-mark')).toHaveCount(0);
			}
			await page.screenshot({ path: join(out, `history-${action}.png`) });
		}
		assert.deepEqual(errors, []);
		return { loaded: true, reloaded: true, screenshots: 2 };
	} finally {
		await browser.close();
	}
}

async function assertHiddenRoute(page) {
	const assistant = page.locator('#active-turn .assistant');
	assert.equal(await assistant.getAttribute('data-model-route'), 'synthetic/routed-model · ↻1');
	assert.equal((await assistant.innerText()).includes('synthetic/routed-model'), false, 'the model route stays out of learner-visible text');
}
