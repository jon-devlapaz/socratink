import assert from 'node:assert/strict';
import { before, after, test } from 'node:test';
import { expect } from 'playwright/test';
import { menuHarness } from './menu-browser-harness.mjs';

let harness;
before(async () => { harness = await menuHarness(); });
after(async () => { await harness?.close(); });

async function assertOpener(page, options) {
	await expect(page.getByRole('button', { name: 'Open menu', exact: true })).toHaveCount(1, options);
}

for (const width of [390, 1280]) {
	test(`the menu opener is one named button at ${width}px, after a reload too`, async t => {
		const page = await harness.page(t, width);
		await assertOpener(page);
		await page.reload();
		await page.locator('#message:enabled').waitFor();
		await assertOpener(page);
	});
}
