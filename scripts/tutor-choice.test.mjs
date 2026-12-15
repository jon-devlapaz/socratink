import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chromium } from 'playwright';
import { expect } from 'playwright/test';
import { composerHarness, phones } from './composer-browser-harness.mjs';

// Learner journey: a learner opens Settings and sees only choices about their own app. The tutor trial
// ("Tutor A / B") confused learners (Impeccable critique fix 10), so learners never see a tutor pick.
// Jon's journey (2026-12-15): he opens the app once with ?models=1, and Settings then names both tutors
// by model; his pick goes with each message.
// Failure cases: a learner sees a tutor pick, a send names a tutor from a pick made before it was removed,
// or Jon's unlocked pick does not reach the server.
const send = async (page, submissions, text) => {
	const before = submissions.length;
	await page.locator('#message').fill(text);
	await page.locator('button[type="submit"]').click();
	await expect.poll(() => submissions.length).toBe(before + 1);
	return submissions.at(-1).body;
};
const tutorModels = ['claude-sonnet-5-5', 'gpt-6.2-sol'];
const openSettings = async (page) => {
	await page.locator('#settings-trigger').click();
	await expect(page.locator('#settings-dialog')).toBeVisible();
};

test('Settings offers no tutor pick, even when the server still has two tutors', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0], { session: { tutorModels } });
	await openSettings(page);
	await expect(page.locator('#tutor-choice')).toHaveCount(0);
	await expect(page.getByText('Tutor', { exact: true })).toHaveCount(0);
});

test('a learner who picked B before keeps no hidden pick: a send names no tutor', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0], { session: { tutorModels } });
	await page.evaluate(() => localStorage.setItem('socratink-tutor', 'b'));
	await page.reload();
	await expect(page.locator('#message')).toBeEnabled();
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x' });
});

test('after ?models=1, Settings names both tutors and the pick goes with each message', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0], { session: { tutorModels } });
	await page.goto(new URL('/?models=1', page.url()).href);
	await expect(page.locator('#message')).toBeEnabled();
	await page.goto(new URL('/', page.url()).href);
	await expect(page.locator('#message')).toBeEnabled();
	await openSettings(page);
	const pick = page.locator('#tutor-choice');
	await expect(pick.getByRole('radio', { name: 'Claude Sonnet 5.5' })).toHaveAttribute('aria-checked', 'true');
	await pick.getByRole('radio', { name: 'GPT-6.2 Sol' }).click();
	await expect(pick.getByRole('radio', { name: 'GPT-6.2 Sol' })).toHaveAttribute('aria-checked', 'true');
	await page.locator('#settings-close').click();
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x', tutor: 'b' });
});

test('the pick names prod\'s tutors by name, Opus included, never by raw model id', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0], { session: { tutorModels: ['claude-sonnet-5-5', 'claude-opus-5-5'] } });
	await page.goto(new URL('/?models=1', page.url()).href);
	await expect(page.locator('#message')).toBeEnabled();
	await openSettings(page);
	await expect(page.locator('#tutor-choice').getByRole('radio')).toHaveText(['Claude Sonnet 5.5', 'Claude Opus 5.5']);
});

test('with ?models=1 but one tutor on the server, Settings has no pick and a send names no tutor', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page, submissions } = await harness.page(t, phones[0]);
	await page.goto(new URL('/?models=1', page.url()).href);
	await expect(page.locator('#message')).toBeEnabled();
	await page.evaluate(() => localStorage.setItem('socratink-tutor-model', 'b'));
	await openSettings(page);
	await expect(page.locator('#tutor-choice')).toHaveCount(0);
	await page.locator('#settings-close').click();
	assert.deepEqual(await send(page, submissions, 'x'), { kind: 'user', body: 'x' });
});

test('a Settings pick is a CSS thumb, with no glass lens', async t => {
	const harness = await composerHarness(chromium);
	t.after(() => harness.close());
	const { page } = await harness.page(t, phones[0]);
	await openSettings(page);
	const pick = page.locator('#appearance');
	await expect(pick).toHaveAttribute('data-ready', '');
	// Glass is gone app-wide (2026-12-14): no lens on any device.
	await expect(pick).not.toHaveAttribute('data-glass-host');
	assert.equal(await pick.locator('canvas').count(), 0);
	assert.notEqual(await pick.evaluate((element) => getComputedStyle(element, '::before').content), 'none');
});
