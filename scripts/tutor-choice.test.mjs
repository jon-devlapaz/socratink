import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { composerHarness, phones } from './composer-browser-harness.mjs';

// Learner journey: a learner opens Settings and sees only choices about their own app. The tutor trial
// ("Tutor A / B") confused learners (Impeccable critique fix 10), so it is gone.
// Failure cases: Settings shows a tutor pick, or a send names a tutor from a pick made before it was removed.
const send = async (page, submissions, text) => {
	const before = submissions.length;
	await page.locator('#message').fill(text);
	await page.locator('button[type="submit"]').click();
	await expect.poll(() => submissions.length).toBe(before + 1);
	return submissions.at(-1).body;
};
const openSettings = async (page) => {
	await page.locator('#settings-trigger').click();
	await expect(page.locator('#settings-dialog')).toBeVisible();
};

test('Settings offers no tutor pick, even when the server still has two tutors', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0], { session: { tutorChoice: true } });
	await openSettings(page);
	await expect(page.locator('#tutor-choice')).toHaveCount(0);
	await expect(page.getByText('Tutor', { exact: true })).toHaveCount(0);
});

test('a learner who picked B before keeps no hidden pick: a send names no tutor', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0], { session: { tutorChoice: true } });
	await page.evaluate(() => localStorage.setItem('socratink-tutor', 'b'));
	await page.reload();
	await expect(page.locator('#message')).toBeEnabled();
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x' });
});

test('on a software GPU a Settings pick keeps its CSS thumb, with no glass lens', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0]);
	await openSettings(page);
	const pick = page.locator('#appearance');
	await expect(pick).toHaveAttribute('data-ready', '');
	// Headless Chromium draws WebGL on SwiftShader, which useGlassOk turns down.
	await expect(pick).not.toHaveAttribute('data-glass-host');
	assert.equal(await pick.locator('canvas').count(), 0);
	assert.notEqual(await pick.evaluate((element) => getComputedStyle(element, '::before').content), 'none');
});

test('while the glass lens travels, the picked label reads as unpicked, not ink on clear glass', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0]);
	await openSettings(page);
	const pick = page.locator('#appearance');
	await expect(pick).toHaveAttribute('data-ready', '');
	// The lens sets these on a GPU; headless has none, so set them as the lens does.
	const colors = await pick.evaluate((group) => {
		group.setAttribute('data-glass-host', '');
		const picked = group.querySelector('button[aria-checked="true"]');
		const unpicked = group.querySelector('button[aria-checked="false"]');
		const resting = getComputedStyle(picked).color;
		group.setAttribute('data-glass-traveling', '');
		return { resting, traveling: getComputedStyle(picked).color, unpicked: getComputedStyle(unpicked).color };
	});
	assert.notEqual(colors.resting, colors.unpicked, 'at rest the pick reads on its ink lens');
	assert.equal(colors.traveling, colors.unpicked, 'under clear glass the pick takes the unpicked colour');
});
