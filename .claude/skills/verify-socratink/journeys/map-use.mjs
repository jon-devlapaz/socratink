#!/usr/bin/env node
// Feature: map-use. Origin: Jon 2026-12-11, "do it" on the LearnVector follow-up: ask once where the learner
// will use a map, keep it with the map, and give it to the tutor so examples come from their world.
// After placement the learner meets one optional question, types where they will use the map, and begins a room.
// The words are kept on the map (the run's database), and the tutor's first reply names them, which the scripted
// model does only when Socratink's note carries them. A second learner presses Skip and the tutor gets no note.
// Checked at 390 and 1440, light and dark. A scripted pass proves the path, not the real tutor's wording.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { curatedHomeId } from '../../../../src/learning/placement-view.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { assertAccessible } from '../../../../scripts/browser-accessibility.mjs';
import { journey, waitForReply } from '../learner.mjs';

const use = 'Pricing at my bakery';

async function storedUse(state, userId) {
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try { return await store.mapUse(curatedHomeId(userId, 'recursion'), [userId]); } finally { await store.close(); }
}

await journey('map-use', async ({ state, newLearner, record, shot }) => {
	for (const colorScheme of ['light', 'dark']) for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}-${colorScheme}`;
		const skip = colorScheme === 'dark';
		const learner = await newLearner({ viewport, colorScheme });
		const tab = await learner.newTab();
		await tab.locator('#message').waitFor();
		const card = tab.locator('.discovery-card:visible', { hasText: /How can a function solve a problem/ });
		await tab.locator('.discovery-card:visible').first().waitFor();
		while (await card.count() === 0) await tab.getByRole('button', { name: 'Next card' }).click();
		await card.click();
		await tab.getByRole('button', { name: 'Find where I stand' }).click();
		for (let n = 0; n < 3; n += 1) {
			await tab.locator('.discovery-question:not([data-leaving])').waitFor();
			await tab.getByRole('button', { name: 'I don’t know yet' }).click();
		}
		const question = tab.locator('#discovery-question');
		await question.filter({ hasText: 'Where will you use this?' }).waitFor();
		const field = tab.getByRole('textbox', { name: 'Where you will use it' });
		assert.equal(await field.evaluate((element) => element === document.activeElement), true, 'the caret waits in the field');
		await tab.waitForTimeout(300);
		await shot(tab, `${size}-1-ask`);
		await assertAccessible(tab, '.discovery');
		const skipBox = await tab.getByRole('button', { name: 'Skip' }).boundingBox();
		assert.ok(skipBox.height >= 44, 'Skip is a full touch target');
		if (skip) await tab.getByRole('button', { name: 'Skip' }).click();
		else {
			await field.fill(use);
			await shot(tab, `${size}-2-typed`);
			await tab.getByRole('button', { name: 'Send', exact: true }).click();
		}
		const begin = tab.getByRole('button', { name: /^Begin with/ });
		await begin.waitFor();
		await shot(tab, `${size}-3-result`);
		await begin.click();
		await tab.locator('#room-opening-question').waitFor();
		await tab.locator('#message').fill('It stops when n is zero.');
		await tab.getByRole('button', { name: 'Send message', exact: true }).click();
		await waitForReply(tab);
		const reply = await tab.locator('#active-turn').innerText();
		await shot(tab, `${size}-4-first-reply`);
		const userId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id')?.split(':')[0]);
		const kept = await storedUse(state, userId);
		record(size, { skipped: skip, kept: kept ?? null, reply: reply.slice(0, 160) });
		if (skip) {
			assert.equal(kept, undefined, 'Skip keeps nothing');
			assert.ok(!reply.includes('Take it to'), 'no note reaches the tutor');
		} else {
			assert.equal(kept, use, 'the words are kept with the map');
			assert.ok(reply.includes(`Take it to ${use}.`), `the tutor got the note: ${reply.slice(0, 160)}`);
		}
	}
});
