import { before, after, test } from 'node:test';
import { expect } from 'playwright/test';
import { headerHarness } from './header-browser-harness.mjs';

// Failure case: History opens from the keyboard without focus inside it, or closing it (Escape or Done) leaves
// focus nowhere instead of on the key that opened it.
let harness;
before(async () => { harness = await headerHarness(); });
after(async () => { await harness?.close(); });

for (const width of [390, 1280]) {
	test(`History returns focus to its key at ${width}px`, async t => {
		const page = await harness.page(t, width);
		const opener = page.getByRole('button', { name: 'History', exact: true });
		const dialog = page.getByRole('dialog', { name: 'History', exact: true });
		for (const key of ['Enter', 'Space']) {
			await opener.focus();
			await page.keyboard.press(key);
			await expect(dialog).toBeVisible();
			await expect(dialog.locator(':focus')).toHaveCount(1);
			await page.keyboard.press('Escape');
			await expect(dialog).toBeHidden();
			await expect(opener).toBeFocused();
		}
		await opener.click();
		await page.locator('#history-close').click();
		await expect(dialog).toBeHidden();
		await expect(opener).toBeFocused();
	});
}
