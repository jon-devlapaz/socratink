#!/usr/bin/env node
// After the learner presses Hint, the question the hint is for stays on screen above it. Before the fix
// the question folded into "earlier steps" and only the hint showed (Fable dogfood 2026-12-06). The press
// shows as an action, "You asked for a hint", not as words in the learner's name (#436). No line sits
// above the current turn: the earlier steps row already marks the break.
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
	await tab.getByRole('button', { name: 'Hint', exact: true }).click();
	const hinted = await waitForReply(tab, { after: 'You asked for a hint' });
	record('question', question);
	record('hint', hinted);
	for (const [width, height] of [[1440, 1080], [390, 844]]) {
		await tab.setViewportSize({ width, height });
		await shot(tab, `${width}x${height}-after-hint`);
	}
	const current = await tab.locator('#active-turn').innerText();
	record('activeTurn', current);
	assert.ok(current.includes(question), 'the question stays in the current step after a hint');
	assert.ok(!current.includes('Can I get a hint?'), 'the press is not shown as the learner\'s words');
	assert.equal(await tab.locator('#active-turn .turn.you p.turn-action').innerText(), 'You asked for a hint');
	// With earlier steps folded above, the "earlier steps" row marks the break; no line is drawn over the current turn.
	assert.ok(await tab.getByRole('button', { name: /earlier step/ }).isVisible(), 'the earlier steps row shows');
	assert.equal(await tab.locator('.active-node').evaluate((node) => getComputedStyle(node).borderTopWidth), '0px', 'no line above the current turn');
	await tab.reload();
	await waitForReply(tab, { after: 'You asked for a hint' });
	assert.ok((await tab.locator('#active-turn').innerText()).includes(question), 'and after a reload');
	await shot(tab, '390x844-reloaded');
});
