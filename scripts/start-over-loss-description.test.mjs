import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startOverBrowser } from './start-over-browser.mjs';

// The logo leaves a conversation with past turns; past turns alone ask nothing (home-logo.test.mjs).
for (const category of ['local', 'other-tab', 'card']) {
	test(`loss description names ${category} work honestly and cancel preserves it`, async (t) => {
		const ui = await startOverBrowser(t, { history: category === 'card' ? 'card' : 'past' });
		const page = await ui.open();
		let other;
		if (category === 'local') await page.locator('#message').fill('Local draft, unfinished.');
		if (category === 'other-tab') {
			other = await ui.open();
			await other.locator('#message').fill('Other draft, unfinished.');
		}
		if (category === 'card') await page.getByLabel('Your reason', { exact: true }).fill('Card reasoning, unfinished.');
		const before = await page.locator('#active-turn').innerText();
		const description = await ui.protect(page);
		const saved = 'Everything you sent is saved. You can open it again from History.';
		const expected = {
			local: `Your unsent text in this tab will be deleted. ${saved}`,
			'other-tab': `Text you did not send in your other Socratink tabs will be deleted. ${saved}`,
			card: `Your question-card work in this tab will be deleted. ${saved}`,
		};
		assert.equal(description, expected[category]);
		assert.equal(await page.locator('#active-turn').innerText(), before);
		assert.equal(await page.locator('#message').inputValue(), category === 'local' ? 'Local draft, unfinished.' : '');
		if (other) assert.equal(await other.locator('#message').inputValue(), 'Other draft, unfinished.');
		if (category === 'card') assert.equal(await page.getByLabel('Your reason', { exact: true }).inputValue(), 'Card reasoning, unfinished.');
	});
}
