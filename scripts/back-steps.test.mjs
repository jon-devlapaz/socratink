import { before, after, test } from 'node:test';
import { expect } from 'playwright/test';
import { headerHarness } from './header-browser-harness.mjs';

// Failure case: on a phone, the back swipe with a sheet or a dialog open left Socratink
// and showed the page before it (phone audit on prod, 2026-12-12, 5 of 5 states). Socratink never added a
// history entry, so Back had nothing of its own to close. Back now closes the top step and stays in the app.
let harness;
before(async () => { harness = await headerHarness(); });
after(async () => { await harness?.close(); });

const back = (page) => page.evaluate(() => history.back());

test('Back closes History and Settings, and stays in Socratink', async t => {
	const page = await harness.page(t, 390);
	const url = page.url();
	const entries = await page.evaluate(() => history.length);
	const opener = page.getByRole('button', { name: 'History', exact: true });
	const history = page.getByRole('dialog', { name: 'History', exact: true });
	await opener.click();
	await expect(history).toBeVisible();
	await back(page);
	await expect(history).toBeHidden();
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
	await expect(history).toBeHidden();
	await opener.click();
	await back(page);
	await expect(history).toBeHidden();
	await expect(opener).toBeVisible();
	expect(await page.evaluate(() => history.length)).toBe(entries + 1);
});

