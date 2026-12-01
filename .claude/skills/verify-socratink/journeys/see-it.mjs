#!/usr/bin/env node
// After the learner presses See it, the full answer shows, even when the tutor
// marks it with a reworded target. Before the fix a second consent card asked
// again (skill map dogfood 2026-12-01). Needs the scripted provider (FULLANSWER).
import assert from 'node:assert/strict';
import { send, waitForReply, journey } from '../learner.mjs';

const consentLine = 'I can show a full answer.';
const answer = 'The base case is n == 0';

await journey('see-it', async ({ learner, record, shot }) => {
	const tab = await learner.newTab();
	await send(tab, 'Which call of h stops, h(4) or h(3)? FULLANSWER');
	const consent = tab.locator('#active-turn .questionnaire');
	await consent.getByText(consentLine, { exact: true }).waitFor();
	const gated = await waitForReply(tab);
	record('gated', gated);
	assert.ok(!gated.includes(answer), 'the answer stays behind the card until See it');
	for (const [width, height] of [[1440, 1080], [390, 844]]) {
		await tab.setViewportSize({ width, height });
		await shot(tab, `${width}x${height}-1-consent`);
	}
	await tab.setViewportSize({ width: 1440, height: 1080 });
	await consent.getByRole('button', { name: 'See it', exact: true }).click();
	const seen = await waitForReply(tab, { after: 'See it' });
	record('afterSeeIt', seen);
	for (const [width, height] of [[1440, 1080], [390, 844]]) {
		await tab.setViewportSize({ width, height });
		await shot(tab, `${width}x${height}-2-after-see-it`);
		await tab.reload();
		const reloaded = await waitForReply(tab, { after: 'See it' });
		record(`reloaded${width}`, reloaded);
		await shot(tab, `${width}x${height}-3-reloaded`);
		assert.ok(reloaded.includes(answer) && !reloaded.includes(consentLine), `reload at ${width} keeps the answer, with no second card`);
	}
	assert.ok(seen.includes(answer), 'See it shows the answer');
	assert.ok(!seen.includes(consentLine), 'See it never asks again');
});
