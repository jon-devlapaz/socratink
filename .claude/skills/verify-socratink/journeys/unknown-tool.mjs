#!/usr/bin/env node
// Feature: unknown-tool (features/unknown-tool.md). A tutor call to a tool the app
// does not offer never shows its tool row or the raw harness error, while the
// reply streams, after it settles, or after a reload. Needs the scripted provider (SKILLTOOL).
import assert from 'node:assert/strict';
import { journey, send, waitForReply } from '../learner.mjs';

const leaks = (tab) => tab.evaluate(() => ({
	toolCards: [...document.querySelectorAll('.tool-card')].map((card) => card.getAttribute('aria-label')),
	harness: /harness|not available/i.test(document.body.innerText),
}));

await journey('unknown-tool', async ({ newLearner, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		await send(tab, 'I want to understand orcas SKILLTOOL');
		await tab.locator('#active-turn .turn.pending .turn-markdown').filter({ hasText: /\S/ }).waitFor();
		const streaming = await leaks(tab);
		await shot(tab, `${size}-streaming`);
		const reply = await waitForReply(tab);
		const settled = await leaks(tab);
		await shot(tab, `${size}-settled`);
		await tab.reload();
		const reloadedReply = await waitForReply(tab);
		const reloaded = await leaks(tab);
		await shot(tab, `${size}-reloaded`);
		record(size, { streaming, settled, reloaded, reply, reloadedReply });
		for (const [step, seen] of Object.entries({ streaming, settled, reloaded })) {
			assert.deepEqual(seen.toolCards, [], `${size} ${step}: no tool row`);
			assert.equal(seen.harness, false, `${size} ${step}: no harness error text`);
		}
		assert.ok(reply.trim().length > 0 && reloadedReply === reply, `${size}: the reply shows and survives a reload`);
	}
});
