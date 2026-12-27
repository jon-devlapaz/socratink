import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect, openApp, openTopic } from './home-browser.mjs';

// What a topic and its placement result show without a scroll or a cut. Failure cases: on a laptop the way on is below
// the fold of the topic page; the answer that is the reason for the pick ends in an ellipsis.
test('1280x800: a topic\'s way on is on the screen when the topic opens', async (t) => {
	const { page } = await openApp(t, { viewport: { width: 1280, height: 800 } });
	await openTopic(page, /How can a function solve a problem/);
	await expect(page.getByRole('button', { name: 'Find where I stand' })).toBeInViewport({ ratio: 1 });
});

test('on a phone the answer given as the reason for the pick shows whole', async (t) => {
	const { page } = await openApp(t, { grade: () => ({ json: { mark: 'partly' } }) });
	await openTopic(page, /How can a function solve a problem/);
	await page.getByRole('button', { name: 'Find where I stand' }).click();
	const answer = page.getByRole('textbox', { name: 'Your answer' });
	const reason = 'It must check for the smallest case, n == 0, and stop there. Without that check the calls never end and it runs out of memory.';
	for (const said of [reason, '5! is 5 times 4!.', 'It prints 3, then 2, then 1.']) {
		await answer.fill(said);
		await answer.press('Control+Enter');
	}
	await expect(page.locator('.discovery-result .ink-key')).toContainText('Start with Base case');
	const shown = page.locator('.discovery-pick:has(:checked) .discovery-said');
	await expect(shown).toContainText(reason);
	const { cut, lines } = await shown.evaluate((words) => ({ cut: words.scrollHeight - words.clientHeight, lines: words.scrollHeight / parseFloat(getComputedStyle(words).lineHeight) }));
	assert.ok(lines > 2.5, `the answer is long enough to be cut (${lines.toFixed(1)} lines)`);
	assert.ok(cut <= 1, `${cut}px of the learner's answer is hidden`);
});
