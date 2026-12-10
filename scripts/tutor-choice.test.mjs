import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { composerHarness, phones } from './composer-browser-harness.mjs';

// Failure cases: the pick shows when there is only one tutor, a send names a tutor nobody picked,
// the pick does not reach the next send, or it is forgotten on reload.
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

test('with one tutor, Settings offers no pick and a send names no tutor', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0]);
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x' });
	await openSettings(page);
	await expect(page.locator('#tutor-choice')).toHaveCount(0);
});

test('with two tutors, the pick starts on A, B goes with the next send, and the pick survives a reload', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0], { session: { tutorChoice: true } });
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x' });
	await openSettings(page);
	const pick = page.getByRole('radiogroup', { name: 'Tutor' });
	await expect(pick.getByRole('radio')).toHaveText(['A', 'B']);
	await expect(pick.getByRole('radio', { name: 'A' })).toHaveAttribute('aria-checked', 'true');
	await pick.getByRole('radio', { name: 'B' }).click();
	await expect(pick.getByRole('radio', { name: 'B' })).toHaveAttribute('aria-checked', 'true');
	await page.locator('#settings-close').click();
	assert.deepEqual(await send(page, submissions, 'y'), { kind: 'user', body: 'y', tutor: 'b' });
	await page.reload();
	await expect(page.locator('#message')).toBeEnabled();
	await openSettings(page);
	await expect(page.getByRole('radiogroup', { name: 'Tutor' }).getByRole('radio', { name: 'B' })).toHaveAttribute('aria-checked', 'true');
	await page.getByRole('radiogroup', { name: 'Tutor' }).getByRole('radio', { name: 'A' }).click();
	await page.locator('#settings-close').click();
	assert.deepEqual(await send(page, submissions, 'z'), { kind: 'user', body: 'z' });
});

test('on a software GPU the pick keeps its CSS thumb, with no glass lens', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0], { session: { tutorChoice: true } });
	await openSettings(page);
	const pick = page.locator('#tutor-choice');
	await expect(pick).toHaveAttribute('data-ready', '');
	// Headless Chromium draws WebGL on SwiftShader, which useGlassOk turns down.
	await expect(pick).not.toHaveAttribute('data-glass-host');
	assert.equal(await pick.locator('canvas').count(), 0);
	assert.notEqual(await pick.evaluate((element) => getComputedStyle(element, '::before').content), 'none');
});

test('while the glass lens travels, the picked label reads as unpicked, not ink on clear glass', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0], { session: { tutorChoice: true } });
	await openSettings(page);
	const pick = page.locator('#tutor-choice');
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
