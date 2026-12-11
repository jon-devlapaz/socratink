import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from 'playwright/test';
import { composerHarness, engines, phones } from './composer-browser-harness.mjs';

// A phone has no hover, so a title on the mic never shows: while listening, the composer itself
// says how to send by voice, inside the composer and clear of its buttons.
for (const [name, engine] of Object.entries(engines)) {
	for (const phone of phones) {
		test(`${name} ${phone.width}: listening says how to send by voice`, async t => {
			const harness = await composerHarness(engine);
			t.after(() => harness.close());
			const { page } = await harness.page(t, phone);
			const cue = page.locator('.dictation-cue');
			await expect(cue).toBeHidden();
			await page.locator('#dictation-toggle .is-mic svg').tap();
			await expect(cue).toBeVisible();
			await expect(cue).toHaveText('Say “Send message” to send');
			const boxes = await page.evaluate(() => {
				const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
				const cue = document.querySelector('.dictation-cue');
				return { cue: box('.dictation-cue'), form: box('#chat'), send: box('.composer-send'), clipped: cue.scrollWidth > cue.clientWidth };
			});
			assert.ok(boxes.cue.left >= boxes.form.left && boxes.cue.right <= boxes.form.right, 'the cue stays inside the composer');
			assert.ok(boxes.cue.right <= boxes.send.left, 'the cue stays clear of the mic and Send');
			assert.equal(boxes.clipped, false, 'the cue is not cut off');
			assert.equal(await page.locator('#dictation-toggle').getAttribute('title'), null, 'no hover-only hint on the mic');
			await page.locator('#dictation-toggle .is-stop svg').tap();
			await expect(cue).toBeHidden();
		});
	}
}
