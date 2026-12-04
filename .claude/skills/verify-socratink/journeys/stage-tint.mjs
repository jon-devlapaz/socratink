#!/usr/bin/env node
// Feature: stage-tint. Origin: 2026-12-04 Jon, "a soft hum to the view".
// The paper leans a few percent toward the learner's stage: none before the first reply, a cool
// hue while the tutor asks, a warm hue once it teaches (See it), and back when it asks again.
// Light and dark keep text contrast; reduced motion drops the crossfade. Needs the scripted provider.
import assert from 'node:assert/strict';
import { journey, send, waitForReply } from '../learner.mjs';

const read = (tab) => tab.evaluate(() => {
	const root = document.documentElement;
	const style = getComputedStyle(root);
	// Paint each colour once to read it back as sRGB, whatever space the browser reports.
	const rgb = (color) => {
		const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
		context.fillStyle = color;
		context.fillRect(0, 0, 1, 1);
		return `rgb(${[...context.getImageData(0, 0, 1, 1).data.slice(0, 3)].join(', ')})`;
	};
	return {
		stage: root.dataset.stage ?? null,
		paper: rgb(getComputedStyle(document.body).backgroundColor),
		ink: rgb(style.color),
		transition: style.transitionDuration,
	};
});
// The crossfade takes 2s; read the paper after it settles.
const settle = (tab) => tab.waitForTimeout(2400);

await journey('stage-tint', async ({ newLearner, record, shot }) => {
	for (const colorScheme of ['light', 'dark']) {
		const learner = await newLearner({ colorScheme, viewport: { width: 390, height: 844 } });
		const tab = await learner.newTab();
		const empty = await read(tab);
		await shot(tab, `${colorScheme}-0-empty`);

		await send(tab, 'Which call of h stops, h(4) or h(3)? FULLANSWER');
		await tab.locator('#active-turn .questionnaire').getByText('I can show a full answer.', { exact: true }).waitFor();
		await waitForReply(tab);
		await settle(tab);
		const asking = await read(tab);
		await shot(tab, `${colorScheme}-1-asking`);

		await tab.locator('#active-turn .questionnaire').getByRole('button', { name: 'See it', exact: true }).click();
		await waitForReply(tab, { after: 'See it' });
		await settle(tab);
		const taught = await read(tab);
		await shot(tab, `${colorScheme}-2-taught`);

		await tab.reload();
		await waitForReply(tab, { after: 'See it' });
		const reloaded = await read(tab);

		await send(tab, 'So h(3) stops');
		await waitForReply(tab, { after: 'So h(3) stops' });
		await settle(tab);
		const askedAgain = await read(tab);
		await shot(tab, `${colorScheme}-3-asking-again`);

		record(colorScheme, { empty, asking, taught, reloaded, askedAgain });
		assert.equal(empty.stage, null, 'no stage before the first reply');
		assert.equal(asking.stage, 'asking', 'a card that offers the answer still asks');
		assert.equal(taught.stage, 'taught', 'See it shows the answer: teaching');
		assert.equal(reloaded.stage, 'taught', 'reload keeps the stage');
		assert.equal(askedAgain.stage, 'asking', 'the next question asks again');
		assert.notEqual(asking.paper, empty.paper, 'asking tints the paper');
		assert.notEqual(taught.paper, asking.paper, 'teaching tints it another way');
		assert.equal(empty.transition.split(',')[0], '2s', 'the tint crossfades');
		for (const seen of [asking, taught]) {
			const ratio = contrast(seen.ink, seen.paper);
			assert.ok(ratio >= 7, `${colorScheme} ink on tinted paper keeps AAA contrast (${ratio.toFixed(2)})`);
		}
	}
	const still = await newLearner({ reducedMotion: 'reduce' });
	const tab = await still.newTab();
	const reduced = await read(tab);
	record('reducedMotion', reduced);
	assert.equal(reduced.transition, '0s', 'reduced motion: the tint changes without a crossfade');
});

function contrast(a, b) {
	const lum = (rgb) => {
		const [r, g, bl] = rgb.match(/[\d.]+/g).slice(0, 3).map((v) => {
			const c = Number(v) / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}
