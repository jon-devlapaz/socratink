#!/usr/bin/env node
// A reply taller than the screen keeps its start in view when it ends. While the reply streams, the learner's
// words stay at the top and they read down from there. Before the fix, the moment the reply ended the step
// before it moved to "earlier steps" and the page held the wrong thing still: the learner's words and the
// reply's first lines jumped about 300px up, off the screen (learner audit, 2026-12-14). DESIGN.md: never
// scroll the start of the current step out of view on the learner's behalf.
import assert from 'node:assert/strict';
import { send, waitForReply, journey } from '../learner.mjs';

await journey('long-reply', async ({ newLearner, record, shot }) => {
	for (const viewport of [{ width: 390, height: 844 }, { width: 1440, height: 900 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const tab = await (await newLearner({ viewport })).newTab();
		await send(tab, 'Why do tides happen?');
		await waitForReply(tab, { after: 'Why do tides happen?' });
		// The learner's last words, measured from the top of the reading box, on every frame.
		await tab.evaluate(() => {
			window.__tops = [];
			const scroller = document.querySelector('.active-scroll');
			const look = () => {
				const words = [...document.querySelectorAll('#active-turn > .turn.you')].at(-1);
				// From the reading box's top (is it in view?) and from the screen's top (did it jump?).
				if (words?.innerText.includes('LONG')) window.__tops.push({ top: Math.round(words.getBoundingClientRect().top - scroller.getBoundingClientRect().top),
					seen: Math.round(words.getBoundingClientRect().top),
					pending: Boolean(document.querySelector('#active-turn .turn.pending')) });
				requestAnimationFrame(look);
			};
			look();
		});
		await send(tab, 'LONG reply, please');
		await waitForReply(tab, { after: 'LONG reply, please' });
		await tab.waitForTimeout(600);
		const tops = await tab.evaluate(() => window.__tops);
		const streamed = tops.filter((frame) => frame.pending).at(-1);
		const settled = tops.at(-1);
		const latest = await tab.locator('#jump-latest').isVisible();
		await shot(tab, `${size}-settled`);
		record(size, { streamed, settled, latest, frames: tops.length });
		assert.ok(streamed && streamed.top >= 0, `while the reply streams, the learner's words are in view (${streamed?.top}px)`);
		// With the earlier step gone there is no fade above, so the words may rest a few px lower: never higher, never off the screen.
		assert.ok(settled.top >= 0 && settled.top <= streamed.top, `the reply ends and the learner's words stay in view (${streamed.top}px, then ${settled.top}px)`);
		// The glide may start a few px above the box's edge, inside the words' own line spacing.
		assert.ok(tops.every((frame) => frame.top >= -8), `on no frame do the learner's words leave the screen (lowest ${Math.min(...tops.map((frame) => frame.top))}px)`);
		// The Earlier steps row may come in above, so the words may ease a little way: never a jump of a line or more.
		const steps = tops.slice(1).map((frame, index) => Math.abs(frame.seen - tops[index].seen));
		const after = steps.slice(tops.findLastIndex((frame) => frame.pending));
		assert.ok(Math.max(...after) <= 16, `as the reply ends, the learner's words move at most a few px a frame (largest ${Math.max(...after)}px)`);
		assert.equal(latest, true, 'Latest offers the rest of the reply');
	}
});
