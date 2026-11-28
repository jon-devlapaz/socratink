#!/usr/bin/env node
// Feature: ask-once. Origin: #163.
// A reply whose text ends on a question and then calls present_question with
// that question shows it once: on the card. The text keeps its feedback,
// after the reply settles and after a reload. A reply that lists the choices
// in text and then boxes them after the correction shows them only on the
// card. Scripted model only (ASKTWICE, LISTTWICE).
import assert from 'node:assert/strict';
import { journey, send, waitForReply } from '../learner.mjs';

const textQuestion = 'Which half do you search after checking the middle?';
const cardQuestion = 'After checking the middle element, which half do you search next?';

await journey('ask-once', async ({ newLearner, model, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		await model.hold();
		await send(tab, 'ASKTWICE Teach me binary search.');
		await tab.locator('#active-turn .turn.pending .turn-markdown').filter({ hasText: /\S/ }).waitFor();
		await shot(tab, `${size}-streaming`);
		await model.release();
		await waitForReply(tab);
		await tab.getByText(cardQuestion).first().waitFor();
		await tab.waitForTimeout(300);
		await shot(tab, `${size}-settled`);
		const settled = await tab.locator('#active-turn').innerText();
		await tab.reload();
		await tab.getByText(cardQuestion).first().waitFor();
		await shot(tab, `${size}-reloaded`);
		const reloaded = await tab.locator('#active-turn').innerText();
		record(size, { settled, reloaded });
		for (const [name, text] of [['settled', settled], ['reloaded', reloaded]]) {
			assert.ok(text.includes('Each check halves the list.'), `${size} ${name}: the feedback stays`);
			assert.ok(!text.includes(textQuestion), `${size} ${name}: the text does not ask the card's question again`);
			assert.ok(text.includes(cardQuestion), `${size} ${name}: the card asks it`);
		}

		// A card hides the composer, so the second case starts a fresh learner.
		const listing = await (await newLearner({ viewport })).newTab();
		const ask = 'LISTTWICE Quiz me on binary search.';
		await send(listing, ask);
		await waitForReply(listing, { after: ask });
		await listing.waitForTimeout(300);
		await shot(listing, `${size}-listed-settled`);
		const listed = await listing.locator('#active-turn').innerText();
		await listing.reload();
		await listing.getByText(ask).first().waitFor();
		await listing.waitForTimeout(300);
		await shot(listing, `${size}-listed-reloaded`);
		const listedReloaded = await listing.locator('#active-turn').innerText();
		record(`${size}-listed`, { settled: listed, reloaded: listedReloaded });
		for (const [name, text] of [['settled', listed], ['reloaded', listedReloaded]]) {
			assert.ok(text.includes(cardQuestion), `${size} listed ${name}: the card asks it`);
			assert.ok(!text.includes('Which half do you search next?'), `${size} listed ${name}: the text does not ask it again`);
			assert.equal(text.split('The whole list again').length, 2, `${size} listed ${name}: each choice shows once, on the card`);
		}
	}
});
