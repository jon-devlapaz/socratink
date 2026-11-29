import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { expect } from 'playwright/test';
import { browserAt, buildUI, inDirectory, openApp, staticApp } from './grouping-test-support.mjs';

test('a learner tests a shape judgment, revises the original placements, and can try the same tool on filters', { timeout: 60_000 }, async t => {
	const dir = await inDirectory(t);
	const dist = join(dir, 'preview');
	buildUI('build:grouping-preview', dist);
	const origin = await openApp(t, staticApp(dist));
	const { page, context } = await browserAt(t, origin, dir);
	const api = [];
	await context.route('**/api/**', route => { api.push(route.request().url()); return route.abort(); });
	const button = name => page.getByRole('button', { name, exact: true });
	const followUp = page.getByRole('region', { name: 'Follow-up question' });
	const rectangle = 'Every rectangle is a square.';
	const submit = button('Submit');
	try {
		const preview = JSON.parse(await readFile('tinkery.preview', 'utf8'));
		assert.equal(new URL(preview.url).pathname, '/true-false.html');
		await page.goto(origin + new URL(preview.url).pathname);
		await expect(page.getByText('Rehearsal · Scripted replies', { exact: true })).toBeVisible();
		await expect(page.getByText(rectangle, { exact: true })).toBeVisible();
		await expect(followUp).toHaveCount(0);
		await button('True').tap();
		await button('True').tap();
		await button('True').tap();
		await submit.tap();
		await expect(followUp).toContainText('Does this 5-by-2 rectangle fit both names?');
		await expect(followUp.getByRole('img', { name: /five grid units/ })).toBeVisible();
		await button('Revise placements').tap();
		await page.getByRole('group', { name: 'True', exact: true }).getByRole('button', { name: rectangle, exact: true }).tap();
		await button('False').tap();
		await submit.tap();
		await expect(followUp).toContainText('Why is this one rectangle enough');
		await expect(page.getByRole('group', { name: 'False', exact: true }).getByText(rectangle, { exact: true })).toBeVisible();
		await page.getByText('Earlier placements · attempt 1', { exact: true }).tap();
		await expect(page.locator('details[open]').getByRole('group', { name: 'True', exact: true }).getByText(rectangle, { exact: true })).toBeVisible();

		await button('Playlist filters').tap();
		await expect(page.getByText('Which songs pass the playlist filter?', { exact: true })).toBeVisible();
		await button('False').tap();
		await button('True').tap();
		await button('False').tap();
		await submit.tap();
		await expect(followUp).toContainText('If the filter changed to Jazz OR Live');
		assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false);
		assert.deepEqual(api, []);
	} finally { await context.close(); }
});
