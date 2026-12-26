import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp, openTopic } from './home-browser.mjs';

// A simulated keyboard learner (prod, 2026-12-26) pressed Enter here: the room opened with focus nowhere, the next Tab
// went to "Skip to main content", and nothing said the page had changed. A plain load or a reload moves no focus.
test('a room opened from the keyboard puts focus on its heading, once, and never in the writing field', async (t) => {
	const { page } = await openApp(t);
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Start at the beginning' }).focus();
	await page.keyboard.press('Enter');
	const heading = page.getByRole('heading', { level: 1, name: 'Room: Base case', exact: true });
	await expect(heading).toBeFocused();
	await expect(heading).toHaveCSS('outline-style', 'none');
	await expect(page.locator('#room-opening-question')).toBeVisible();
	await expect(page.locator('.room-opening-room')).toBeInViewport();
	assert.equal(await page.locator('.active-scroll').evaluate((scroller) => scroller.scrollTop), 0, 'the room stays at its title');
	await page.keyboard.press('Tab');
	assert.equal(await page.evaluate(() => Boolean(document.activeElement.closest('.conversation-layout'))), true, 'the next Tab goes on from the room');
	for (const draft of ['', 'It stops at']) {
		await page.locator('#message').fill(draft);
		await page.reload();
		await expect(page.locator('#room-opening-question')).toBeVisible();
		await expect(page.locator('#message')).toBeEnabled();
		await expect(page.locator('#message')).toHaveValue(draft);
		assert.equal(await page.evaluate(() => document.activeElement.tagName), 'BODY', 'a reload moves no focus');
	}
});
