import assert from 'node:assert/strict';
import { test } from 'node:test';
import { expect } from 'playwright/test';
import { composerHarness, engines, phones } from './composer-browser-harness.mjs';
import { openApp } from './home-browser.mjs';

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

// Swarm S097, 2026-12-26 (prod, 500px): a refused microphone's message was cut to "Microphone access is unavailable.
// You can ...", so the learner never read that typing still works. Failure cases: any of these messages is cut off,
// leaves the composer, or lies over its keys or the learner's words.
async function expectWholeMessage(page, words) {
	const error = page.locator('.dictation-error');
	await expect(error).toBeVisible();
	await expect(error).toHaveText(words);
	const seen = await page.evaluate(() => {
		const box = (selector) => document.querySelector(selector).getBoundingClientRect().toJSON();
		const error = document.querySelector('.dictation-error');
		const field = document.querySelector('#message');
		return { error: box('.dictation-error'), form: box('#chat'), send: box('.composer-send'), pages: document.querySelector('.tray-open')?.getBoundingClientRect().right,
			wordsEnd: field.getBoundingClientRect().bottom - parseFloat(getComputedStyle(field).paddingBottom),
			cut: error.scrollWidth > error.clientWidth || error.scrollHeight > error.clientHeight };
	});
	const where = `${words} ${JSON.stringify(seen)}`;
	assert.equal(seen.cut, false, `the message is cut off: ${where}`);
	assert.ok(seen.error.left >= seen.form.left && seen.error.bottom <= seen.form.bottom, `the message leaves the composer: ${where}`);
	assert.ok(seen.error.right <= seen.send.left && !(seen.pages > seen.error.left), `the message lies over the keys: ${where}`);
	assert.ok(seen.error.top >= seen.wordsEnd, `the message lies over the learner's words: ${where}`);
}

const refusals = [
	['network', "Your browser's speech service is unavailable. You can keep typing."],
	['audio-capture', 'No microphone is available. You can keep typing.'],
	// Last: a refusal turns the mic off until the page is opened again.
	['not-allowed', 'Microphone access is unavailable. You can keep typing.'],
];
for (const [name, engine] of Object.entries(engines)) {
	for (const width of [390, 500]) {
		test(`${name} ${width}, Big text: a microphone that does not work says so in full`, async t => {
			const harness = await composerHarness(engine);
			t.after(() => harness.close());
			const { page } = await harness.page(t, { width, height: 900 });
			await page.evaluate(() => { document.documentElement.dataset.typeSize = 'big'; });
			for (const [error, words] of refusals) {
				await page.evaluate((error) => {
					window.SpeechRecognition.prototype.start = function () { this.dispatchEvent(Object.assign(new Event('error'), { error })); };
				}, error);
				await page.locator('#dictation-toggle').tap();
				await expectWholeMessage(page, words);
			}
		});
	}
}

for (const width of [390, 500]) {
	test(`${width}, Big text: on a new learner's Home, beside its + key, a refused microphone says so in full`, async t => {
		const { page } = await openApp(t, { fresh: true, viewport: { width, height: 900 }, init: () => {
			window.SpeechRecognition = class extends EventTarget {
				start() { this.dispatchEvent(Object.assign(new Event('error'), { error: 'not-allowed' })); }
				abort() {}
			};
		} });
		await page.getByRole('heading', { name: 'What would you like to understand?' }).waitFor();
		await page.evaluate(() => { document.documentElement.dataset.typeSize = 'big'; });
		await expect(page.locator('.tray-open')).toBeVisible();
		await page.locator('#dictation-toggle').click();
		await expectWholeMessage(page, 'Microphone access is unavailable. You can keep typing.');
	});
}
