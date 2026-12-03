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
