import assert from 'node:assert/strict';
import { expect } from 'playwright/test';
import { mkdir, writeFile } from 'node:fs/promises';
import { assertHelpLayout } from './reveal-browser-layout.mjs';
import { assertAccessible } from './browser-accessibility.mjs';
import { appConfig } from '../src/config/app.config.ts';
import { namespacedConversationId } from '../src/config/session.ts';
import { serializeSigned } from 'hono/utils/cookie';
import { guestCardGrace, guestTurnLimit } from '../src/config/guest-turns.ts';

// Browser proof uses only the fake provider and synthetic session from smoke.
export async function verifyRevealBrowser({ origin, session, sessionSecret, savedConversationId, initialMessage, assistanceText,
	baselineChoice, baselineReason, baselineHint, comparisonChoice, comparisonReason, revisedChoice, revisedReason }) {
	const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
	const browser = await chromium.launch({
		executablePath: process.env.CHROME_PATH || undefined,
		headless: true,
	});
	const out = process.env.BROWSER_PROOF_DIR || '.cache/reveal';
	await mkdir(out, { recursive: true });
	await writeFile(`${out}/runtime.json`, JSON.stringify({
		node: process.version, platform: process.platform, arch: process.arch, browser: browser.version(),
	}, null, 2));
	const context = await browser.newContext({ reducedMotion: 'reduce' });
	await context.tracing.start({ screenshots: true, snapshots: true });
	const equals = session.cookie.indexOf('=');
	await context.addCookies([{
		name: session.cookie.slice(0, equals), value: session.cookie.slice(equals + 1), url: origin,
	}]);
	const conversationId = namespacedConversationId(session.userId, 'reveal-browser');
	await context.addInitScript((id) => {
		if (!localStorage.getItem('socratink-chat-conversation-id')) {
			localStorage.setItem('socratink-chat-conversation-id', id);
		}
	}, conversationId);
	const page = await context.newPage();
	const artifacts = [];
	async function answer(choice, reason) {
		const form = page.getByRole('form', { name: 'Questions', exact: true });
		await form.getByText(choice, { exact: true }).click();
		await form.getByRole('textbox').fill(reason);
		await form.getByRole('button', { name: 'Submit', exact: true }).click();
	}
	try {
		const { verifyUiBrowser } = await import('./ui-browser-smoke.mjs');
		await verifyUiBrowser({ browser, origin, session, out: `${out}/ui` });
		const { verifyQuestionnaireBrowser } = await import('./questionnaire-browser-smoke.mjs');
		await verifyQuestionnaireBrowser({ browser, origin, session, out: `${out}/questionnaires` });
		for (const reducedMotion of ['no-preference', 'reduce']) {
			await page.emulateMedia({ reducedMotion });
			for (const width of [390, 1280]) {
				await page.setViewportSize({ width, height: 900 });
				await page.goto(origin);
				const input = page.locator('#message');
				await input.fill('Check input');
				await expect(input).toHaveValue('Check input');
				await input.fill('');
				const trigger = page.locator('#menu-trigger');
				await trigger.click();
				await expect(trigger).toHaveAttribute('aria-expanded', 'true');
				assert.equal(await page.locator('#menu-dialog').evaluate((node) =>
					!node.inert && node.contains(document.activeElement)), true);
				await page.keyboard.press('Escape');
				await expect(trigger).toHaveAttribute('aria-expanded', 'false');
				await expect(trigger).toBeFocused();
				assert.equal(await input.evaluate((node) => !!node.closest('[inert]')), false);
				const shell = await input.evaluate((node) => ({
					bodyCursor: getComputedStyle(document.body).cursor,
					inputCursor: getComputedStyle(node).cursor,
					overflow: document.documentElement.scrollWidth > innerWidth,
				}));
				assert.notEqual(shell.bodyCursor, 'none');
				assert.notEqual(shell.inputCursor, 'none');
				assert.equal(shell.overflow, false);
				await page.screenshot({ path: `${out}/${width}-${reducedMotion}-shell.png` });
				artifacts.push({ kind: 'shell', width, reducedMotion, ...shell, menuKeyboard: 'passed' });
			}
		}
		await page.emulateMedia({ colorScheme: 'light' });
		await page.locator('#settings-trigger').click();
		const appearance = page.getByRole('radiogroup', { name: 'Appearance' });
		await appearance.getByRole('radio', { name: 'Dark' }).click();
		await page.getByRole('radio', { name: 'Big' }).click();
		await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
		await expect(page.getByRole('radio', { name: 'Big' })).toHaveAttribute('aria-checked', 'true');
		await assertAccessible(page, 'Menu, dark theme and large text');
		const blockModules = route => route.abort();
		await page.route('**/assets/*.js', blockModules);
		try {
			await page.reload({ waitUntil: 'domcontentloaded' });
			await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
			await expect(page.locator('html')).toHaveAttribute('data-type-size', 'big');
			await expect(page.locator('#theme-color')).toHaveAttribute('content', '#100f0f');
		} finally {
			await page.unroute('**/assets/*.js', blockModules);
		}
		await page.reload();
		await page.locator('#settings-trigger').click();
		await expect(appearance.getByRole('radio', { name: 'Dark' })).toHaveAttribute('aria-checked', 'true');
		await expect(page.getByRole('radio', { name: 'Big' })).toHaveAttribute('aria-checked', 'true');
		// System is a real choice: it drops the pinned theme and follows the device again.
		await appearance.getByRole('radio', { name: 'System' }).click();
		await expect(page.locator('html')).not.toHaveAttribute('data-theme', /./);
		await page.getByRole('radio', { name: 'Medium' }).click();
		await page.keyboard.press('Escape');
		await assertAccessible(page, 'Empty conversation, light theme');
		artifacts.push({ kind: 'preferences', restoredBeforeAppModule: true, themeAndTextSizeSurviveReload: true });
		const chatUrl = `${origin}${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}`;
		const isChatPost = request => request.url() === chatUrl && request.method() === 'POST';
		const posts = [];
		const recordPost = request => { if (isChatPost(request)) posts.push(request); };
		page.on('request', recordPost);
		await page.getByRole('textbox', { name: 'Message Socratink', exact: true }).fill(initialMessage);
		const admitted = page.waitForResponse(response => isChatPost(response.request()));
		await page.getByRole('button', { name: 'Send message', exact: true }).click();
		const { submissionId } = await (await admitted).json();
		assert.ok(submissionId, 'the original card turn is admitted');
		const card = page.getByRole('form', { name: 'Questions', exact: true });
		const choices = card.locator('label').filter({ has: page.getByRole('radio') });
		await expect(choices).toHaveCount(4);
		const originalChoices = await choices.allTextContents();
		const prompt = card.locator('legend');
		const originalPrompt = await prompt.innerText();
		assert.equal(posts.length, 1, 'the original question starts with one chat POST');
		await card.getByRole('button', { name: "I don't know", exact: true }).click();
		const hint = page.locator('#active-turn .turn.assistant .reveal-copy');
		await expect(hint).toContainText(baselineHint);
		await expect(hint.locator('.reveal-mark')).toHaveText('Hint from Socratink');
		await expect(choices).toHaveText(originalChoices);
		await expect(prompt).toHaveText(originalPrompt);
		assert.equal(posts.length, 2, 'one help click sends one chat POST');
		assert.deepEqual(posts[1].postDataJSON().cardHelp, { kind: 'unknown', sourceId: submissionId });
		await page.reload();
		await expect(choices).toHaveText(originalChoices);
		await expect(prompt).toHaveText(originalPrompt);
		await page.screenshot({ path: `${out}/unknown-hint-card.png` });
		assert.equal(posts.length, 2, 'reload does not send another chat POST');
		await answer(baselineChoice, baselineReason);
		await expect(card.getByText(comparisonChoice, { exact: true })).toBeVisible();
		assert.equal(posts.length, 3, 'one answer to the restored card sends one chat POST');
		await answer(comparisonChoice, comparisonReason);
		const consent = page.locator('#active-turn .questionnaire');
		const consentLine = 'I can show a full answer.';
		await consent.getByText(consentLine, { exact: true }).waitFor();
		assert.equal(posts.length, 4, 'one answer to the comparison card sends one chat POST');
		page.off('request', recordPost);
		artifacts.push({ kind: 'answer-after-hint', originalChoicesRestored: true, helpPosts: 1, reloadPosts: 0, answerPosts: 1 });
		assert.equal((await page.locator('#active-turn').innerText()).includes(assistanceText), false);
		await page.reload();
		await consent.getByText(consentLine, { exact: true }).waitFor();
		assert.deepEqual(await consent.getByRole('button').allTextContents(), ['See it', 'Try once more']);
		await consent.getByRole('button', { name: 'See it', exact: true }).click();
		// The settled turn, not the pending turn that may show the same text live.
		const supplied = page.locator('#active-turn .turn.assistant .reveal-copy');
		await supplied.waitFor();
		await assertAccessible(page, 'Supplied answer in the conversation');
		assert.ok((await supplied.innerText()).includes(assistanceText));
		assert.equal(await supplied.locator('.reveal-mark').innerText(), 'Full answer from Socratink');
		assert.equal((await supplied.ariaSnapshot()).split('Full answer from Socratink').length - 1, 1);
		await expect(page.locator('.you .reveal-mark')).toHaveCount(0);
		const live = await supplied.evaluate((node) => ({
			text: node.textContent, color: getComputedStyle(node).color,
		}));
		for (const width of [375, 390, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			await page.reload();
			await supplied.waitFor();
			assert.deepEqual(await supplied.evaluate((node) => ({
				text: node.textContent, color: getComputedStyle(node).color,
			})), live);
			const geometry = await assertHelpLayout(supplied);
			await expect(page.locator('.you .reveal-mark')).toHaveCount(0);
			await supplied.scrollIntoViewIfNeeded();
			await page.screenshot({ path: `${out}/${width}-restored.png` });
			artifacts.push({ width, live, geometry, accessibility: await supplied.ariaSnapshot() });
		}
		// Only admitted sends count, and card answers get a grace past the limit
		// (#124, #185), so start the guest at the hard ceiling.
		const ceiling = guestTurnLimit + guestCardGrace;
		const signed = await serializeSigned('socratink-guest-turns', String(ceiling), sessionSecret);
		await context.addCookies([{
			name: 'socratink-guest-turns', value: signed.slice(signed.indexOf('=') + 1).split(';')[0], url: origin,
		}]);
		const limitResponse = page.waitForResponse(response =>
			response.request().method() === 'POST' && response.url().startsWith(`${origin}/api/agents/chat/`));
		await answer(revisedChoice, revisedReason);
		const rejected = await limitResponse;
		assert.equal(rejected.status(), 403);
		assert.equal((await rejected.json()).error.type, 'guest_turn_limit');
		const notSent = page.locator('#active-turn .request-state.not-admitted');
		await notSent.getByText('Not sent', { exact: true }).waitFor();
		assert.ok((await notSent.innerText()).includes('Sign in to continue this conversation.'));
		await expect(notSent.getByRole('button', { name: 'Retry', exact: true })).toBeEnabled();
		assert.equal(await supplied.locator('.reveal-mark').innerText(), 'Full answer from Socratink');
		await page.reload();
		await supplied.waitFor();
		assert.equal(await supplied.locator('.reveal-mark').innerText(), 'Full answer from Socratink');
		artifacts.push({ kind: 'guest-limit', rejectedTurn: guestTurnLimit + guestCardGrace + 1, priorRevealRestored: true });
		await page.evaluate(id => localStorage.setItem('socratink-chat-conversation-id', id), savedConversationId);
		await page.reload();
		await page.setViewportSize({ width: 375, height: 667 });
		const earlierSteps = page.getByRole('button', { name: /^\d+ earlier steps?$/ });
		await earlierSteps.waitFor();
		const bookmark = await earlierSteps.evaluate(button => {
			const label = button.querySelector('span');
			return {
				fits: label.scrollWidth <= label.clientWidth + 1 && label.clientHeight > 1,
				ink: getComputedStyle(label).color, paper: getComputedStyle(document.documentElement).backgroundColor,
				height: button.getBoundingClientRect().height,
				clearOfText: button.getBoundingClientRect().bottom <= document.querySelector('.active-scroll').getBoundingClientRect().top + 1,
			};
		});
		assert.ok(bookmark.fits && bookmark.clearOfText, 'earlier step count fits above the transcript');
		assert.notEqual(bookmark.ink, bookmark.paper, 'the collapsed label is visible before hover');
		assert.ok(bookmark.height >= 44, 'Earlier steps has a full touch target');
		await earlierSteps.press('Enter');
		// The saved smoke conversation also holds a card hint and a corrected
		// reply to "no idea", which is the active turn.
		const earlier = page.locator('#messages .reveal-copy');
		await earlier.first().waitFor();
		assert.deepEqual(await earlier.locator('.reveal-mark').allInnerTexts(), ['Full answer from Socratink', 'Hint from Socratink']);
		assert.equal(await page.locator('#active-turn .reveal-mark').innerText(), 'Hint from Socratink');
		await expect(page.locator('.you .reveal-mark')).toHaveCount(0);
		for (const width of [375, 390, 1280]) {
			await page.setViewportSize({ width, height: 900 });
			await assertHelpLayout(earlier.nth(1));
			await earlier.first().scrollIntoViewIfNeeded();
			await page.screenshot({ path: `${out}/${width}-trail.png` });
		}
		artifacts.push({ kind: 'saved-history', earlierRevealAttributed: true });
		console.log('Reveal browser passed: native cursor, menu keyboard recovery, normal/reduced motion, prepaint preferences, live answer, signed-session reload, accessible attribution, guest turn limit, 390px/1280px screenshots.');
	} catch (error) {
		await page.screenshot({ path: `${out}/failure.png` }).catch(() => {});
		throw error;
	} finally {
		await writeFile(`${out}/proof.json`, JSON.stringify(artifacts, null, 2));
		try {
			await context.tracing.stop({ path: `${out}/trace.zip` });
		} finally {
			await browser.close();
		}
	}
}
