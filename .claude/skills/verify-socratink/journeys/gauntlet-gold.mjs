#!/usr/bin/env node
// Feature: gauntlet gold (Jon 2026-12-08, "gold if you pass through all 5"), on the hand-written topic only:
// model-written listeners for every room were dropped (experiments/2026-12-08-gauntlet-questions-2.md).
// Beating all five in one sitting is not gold yet. A day later the returner is beaten again and the stones
// turn gold. Checked at 390 and 1440, light and dark. Scripted model only: every key point is met unless the
// answer says MISS.
import assert from 'node:assert/strict';
import { journey } from '../learner.mjs';
import { assertAccessible } from '../../../../scripts/browser-accessibility.mjs';

const day = 24 * 3600e3;

await journey('gauntlet-gold', async ({ newLearner, origin, record, shot: take }) => {
	const shot = async (page, name) => { await page.waitForTimeout(300); await take(page, name); };
	for (const colorScheme of ['light', 'dark']) for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}-${colorScheme}`;
		const learner = await newLearner({ viewport, colorScheme });
		// The learner's own clock, so "a day later" is a real later day to the page (gold needs 12 hours between passes).
		const start = Date.now();
		await learner.context.clock.install({ time: start });
		const tab = await learner.newTab();
		const answer = async (text) => {
			await tab.locator('#message').waitFor({ state: 'visible' });
			await tab.locator('#message').fill(text);
			await tab.locator('#message').press('Enter');
		};
		const facts = {};

		// Day 1: climb all five.
		await tab.goto(`${origin}/gauntlet?topic=opportunity-cost`);
		await tab.getByRole('button', { name: 'Begin' }).click();
		for (let listener = 0; listener < 5; listener++) {
			await answer('It is the best other option you give up, in time or money, not the price.');
			await tab.getByText('The listener follows you.').waitFor();
			await tab.getByRole('button', { name: listener < 4 ? 'Next listener' : 'Finish' }).click();
		}
		await tab.getByText('All five follow you. One returns on a later day for gold.').waitFor();
		facts.sameDayGold = await tab.locator('#stones[data-gold]').count();
		await shot(tab, `${size}-1-five-same-day`);

		// Day 2: the returner, then gold.
		await learner.context.clock.setSystemTime(start + day);
		await tab.reload();
		facts.introBefore = await tab.locator('#intro-note').innerText();
		await tab.getByRole('button', { name: 'Begin' }).click();
		await tab.getByText('A child returns').waitFor();
		await answer('What you give up: the best other option.');
		await tab.getByText('The listener follows you.').waitFor();
		await tab.getByRole('button', { name: 'Finish' }).click();
		await tab.getByText('Gold. All five follow you, on more than one day.').waitFor();
		facts.stonesLabel = await tab.locator('#stones').getAttribute('aria-label');
		await shot(tab, `${size}-2-gold-end`);
		await assertAccessible(tab, `${size} gold end`);
		await tab.reload();
		facts.introAfter = await tab.locator('#intro-note').innerText();
		await shot(tab, `${size}-3-gold-intro`);

		record(size, facts);
		assert.equal(facts.sameDayGold, 0, 'one sitting is not gold');
		assert.equal(facts.introBefore, 'All five follow you. One returns on a later day for gold.');
		assert.equal(facts.stonesLabel, 'Five listeners, gold');
		assert.equal(facts.introAfter, 'Gold. A run is one returning listener.');
	}
});
