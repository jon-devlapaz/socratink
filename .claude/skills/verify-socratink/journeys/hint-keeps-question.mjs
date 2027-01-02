#!/usr/bin/env node
// After the learner presses Hint, the question the hint is for stays in view. Before the fix the question folded into
// "earlier steps" and only the hint showed (Fable dogfood 2026-12-06). Since the question card (Jon, 2027-01-02), Hint
// turns the card over and the hint is written on its back, and turning back shows the question; the press and the hint are
// not turns of their own, so nothing in the learner's name shows. No line sits above the current turn.
import assert from 'node:assert/strict';
import { send, waitForReply, journey } from '../learner.mjs';

await journey('hint-keeps-question', async ({ learner, record, shot }) => {
	const tab = await learner.newTab();
	await send(tab, 'Why does ice float?');
	await waitForReply(tab, { after: 'Why does ice float?' });
	await send(tab, 'Because it is lighter, I guess.');
	const asked = await waitForReply(tab, { after: 'lighter' });
	// The scripted replies rotate across journeys, so read the question this run got: its last question line.
	const question = asked.split('\n').map((line) => line.trim()).findLast((line) => line.endsWith('?'));
	assert.ok(question, 'the scripted tutor asks a question');
	const card = tab.locator('#active-turn .question-card');
	await card.getByRole('button', { name: 'Hint', exact: true }).click();
	const back = card.locator('.question-card-back');
	await back.locator('.question-card-hint:not(:has(.question-card-skeleton))').waitFor({ timeout: 60_000 });
	const hinted = await back.locator('.question-card-hint').innerText();
	record('question', question);
	record('hint', hinted);
	assert.ok(hinted.trim(), 'the hint is written on the back of the card');
	for (const [width, height] of [[1440, 1080], [390, 844]]) {
		await tab.setViewportSize({ width, height });
		await shot(tab, `${width}x${height}-after-hint`);
	}
	const current = await tab.locator('#active-turn').innerText();
	record('activeTurn', current);
	assert.ok(!current.includes('Can I get a hint?'), 'the press is not shown as the learner\'s words');
	assert.equal(await tab.locator('#active-turn .turn.you p.turn-action').count(), 0, 'the press is on the card, not a turn');
	// Turning back shows the question's face again.
	await back.getByRole('button', { name: 'Back to the question' }).click();
	assert.ok((await card.locator('.question-card-front').innerText()).includes(question), 'the question stays on the card');
	// With earlier steps folded above, the "earlier steps" row marks the break; no line is drawn over the current turn.
	assert.ok(await tab.getByRole('button', { name: /earlier step/ }).isVisible(), 'the earlier steps row shows');
	assert.equal(await tab.locator('.active-node').evaluate((node) => getComputedStyle(node).borderTopWidth), '0px', 'no line above the current turn');
	await tab.reload();
	await card.locator('.question-card-back .question-card-hint').waitFor({ state: 'attached' });
	assert.ok((await card.locator('.question-card-front').innerText()).includes(question), 'and after a reload, with the hint still on its back');
	await shot(tab, '390x844-reloaded');
});
