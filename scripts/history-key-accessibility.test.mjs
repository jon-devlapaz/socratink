import { before, after, test } from 'node:test';
import { expect } from 'playwright/test';
import { headerHarness } from './header-browser-harness.mjs';

// History is a key of its own beside Settings since the drawer went (Jon, 2027-01-02). Failure case: the key is
// missing, doubled or unnamed at a phone or laptop width, or only after a reload.
let harness;
before(async () => { harness = await headerHarness(); });
after(async () => { await harness?.close(); });

async function assertKey(page, options) {
	await expect(page.getByRole('button', { name: 'History', exact: true })).toHaveCount(1, options);
	await expect(page.getByRole('button', { name: 'History', exact: true })).toBeVisible(options);
}

for (const width of [390, 1280]) {
	test(`the History key is one named, visible button at ${width}px, after a reload too`, async t => {
		const page = await harness.page(t, width);
		await assertKey(page);
		await page.reload();
		await page.locator('#message:enabled').waitFor();
		await assertKey(page);
	});
}
