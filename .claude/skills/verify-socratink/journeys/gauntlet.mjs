#!/usr/bin/env node
// Feature: voice gauntlet, basic page (experiments/2026-12-08-voice-gauntlet.md, Amendment 1).
// A learner opens /gauntlet, beats the child, misses the friend, gets Teach and a new question, and the
// run ends there even though the new answer is right. After a reload the child returns first and the
// climb starts at the friend: the answer after Teach beat nothing. Scripted model only (MISS).
import assert from 'node:assert/strict';
import { journey } from '../learner.mjs';

await journey('gauntlet', async ({ newLearner, origin, record, shot: take }) => {
	// Parts arrive with a 200ms fade (gauntlet.css): shoot the settled state.
	const shot = async (page, name) => { await page.waitForTimeout(300); await take(page, name); };
	const tab = await (await newLearner({ viewport: { width: 390, height: 844 } })).newTab();
	await tab.goto(`${origin}/gauntlet`);
	await tab.getByRole('button', { name: 'Begin' }).waitFor();
	await shot(tab, '01-intro');
	const answer = async (text) => {
		await tab.locator('#message').waitFor({ state: 'visible' });
		await tab.locator('#message').fill(text);
		await tab.locator('#message').press('Enter');
	};
	await tab.getByRole('button', { name: 'Begin' }).click();
	await tab.getByText('A child asks').waitFor();
	await shot(tab, '02-child-asks');
	await answer('It is what you give up, the best other option.');
	await tab.getByText('The listener follows you.').waitFor();
	await shot(tab, '03-child-follows');
	await tab.getByRole('button', { name: 'Next listener' }).click();
	await tab.getByText('A friend asks').waitFor();
	await answer('MISS the price is all that matters');
	await tab.getByText('Here is the idea.').waitFor();
	await shot(tab, '04-friend-teach');
	await tab.getByRole('button', { name: 'Try a new question' }).click();
	await tab.getByText('A friend asks again').waitFor();
	await shot(tab, '05-friend-again');
	await answer('The time could go to something else, so free is not free.');
	await tab.getByText('The listener follows you, after Teach.').waitFor();
	await shot(tab, '06-friend-helped');
	await tab.getByRole('button', { name: 'Finish' }).click();
	const heading = tab.getByText('Tomorrow’s climb starts with the friend.');
	await heading.waitFor();
	await shot(tab, '07-end');
	const end = await tab.locator('#end').innerText();
	record('end', end);
	assert.ok(end.includes('A friend, after Teach: followed'), 'the end lists the answer after Teach');

	await tab.reload();
	await tab.getByText('A listener returns first, then the climb starts at the friend.').waitFor();
	await shot(tab, '08-next-day-intro');
	await tab.getByRole('button', { name: 'Begin' }).click();
	await tab.getByText('A child returns').waitFor();
	await shot(tab, '09-child-returns');
	record('returner', await tab.locator('#who').innerText());
});
