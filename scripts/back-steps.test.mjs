import { before, after, test } from 'node:test';
import { expect } from 'playwright/test';
import { menuHarness } from './menu-browser-harness.mjs';

// Failure case: on a phone, the back swipe with the menu, a dialog or a discovery screen open left Socratink
// and showed the page before it (phone audit on prod, 2026-12-12, 5 of 5 states). Socratink never added a
// history entry, so Back had nothing of its own to close. Back now closes the top step and stays in the app.
let harness;
before(async () => { harness = await menuHarness(); });
after(async () => { await harness?.close(); });

const back = (page) => page.evaluate(() => history.back());

test('Back closes the menu and a dialog, and stays in Socratink', async t => {
	const page = await harness.page(t, 390);
	const url = page.url();
	const entries = await page.evaluate(() => history.length);
	const opener = page.getByRole('button', { name: 'Open menu', exact: true });
	const menu = page.getByRole('dialog', { name: 'Menu', exact: true });
	await opener.click();
	await expect(menu).toBeVisible();
	await back(page);
	await expect(menu).toBeHidden();
	await expect(opener).toBeVisible();
	expect(page.url()).toBe(url);

	await page.getByRole('button', { name: 'Settings', exact: true }).click();
	const settings = page.getByRole('dialog', { name: 'Settings' });
	await expect(settings).toBeVisible();
	await back(page);
	await expect(settings).toBeHidden();
	await expect(opener).toBeVisible();
	expect(page.url()).toBe(url);

	// Closing in the app takes the entry away again, so a later Back has no empty step to pass.
	await opener.click();
	await page.keyboard.press('Escape');
	await expect(menu).toBeHidden();
	await opener.click();
	await back(page);
	await expect(menu).toBeHidden();
	await expect(opener).toBeVisible();
	expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

test('Back steps back through the discovery screens to the question cards', async t => {
	const page = await harness.page(t, 390, { library: true });
	const url = page.url();
	const cards = page.getByRole('heading', { name: /^Pick one\./ });
	const card = page.locator('[data-front] .discovery-card');
	const find = page.getByRole('button', { name: 'Find where I stand' });
	// A guest with no maps lands on Begin: its "See all" is one step in, and Back goes back to it.
	const begin = page.getByRole('heading', { name: 'What would you like to understand?' });
	await page.getByRole('button', { name: 'See all' }).click();
	await card.click();
	await expect(find).toBeVisible();
	await back(page);
	await expect(cards).toBeVisible();

	await card.click();
	await find.click();
	await expect(page.getByLabel('Your answer')).toBeVisible();
	await back(page);
	await expect(find).toBeVisible();
	await back(page);
	await expect(cards).toBeVisible();
	expect(page.url()).toBe(url);

	// The screen's own Back takes its entry away too.
	await card.click();
	await page.getByRole('button', { name: 'All questions' }).click();
	await expect(cards).toBeVisible();
	await card.click();
	await back(page);
	await expect(cards).toBeVisible();
	await back(page);
	await expect(begin).toBeVisible();
	expect(page.url()).toBe(url);

	// A map opened from Begin's shelf steps back to Begin.
	await page.getByRole('button', { name: 'Recursion', exact: true }).click();
	await expect(find).toBeVisible();
	await back(page);
	await expect(begin).toBeVisible();
});
