#!/usr/bin/env node
// Feature: composer-rest. Origin: PR #158.
// A short conversation rests just above the composer while the reply streams and
// after it settles, and nothing jumps when the reply finishes. Desktop and phone sizes.
// The settled reply's question is a taller card than the streamed line: the learner's words and the tutor's
// lead-in above it snapped up 100 to 150px in one frame (expensive audit 2026-12-14, item 6). They now start the
// first settled frame where they were, also when a room's first reply moves the room's opening to Earlier steps.
import assert from 'node:assert/strict';
import { composerGap, holdStream, journey, send, trackLastTurn, view, waitForReply } from '../learner.mjs';

const maxGapPx = 64;
const maxSettleJumpPx = 4;

/** On every frame, the tops of the learner's last words and of the reply's first block that is not its question card. */
async function trackAboveCard(page) {
	await page.evaluate(() => {
		window.__aboveCard = [];
		const tick = () => {
			const turns = [...document.querySelectorAll('#active-turn > .turn')];
			const reply = turns.findLast((turn) => turn.matches('.pending, .assistant'));
			const lead = reply?.querySelector(':scope > .turn-markdown:not([hidden]) > :not(.turn-question)');
			const top = (node) => node ? Math.round(node.getBoundingClientRect().top) : null;
			window.__aboveCard.push({ you: top(turns.findLast((turn) => turn.matches('.you'))), lead: top(lead),
				pending: Boolean(document.querySelector('#active-turn .turn.pending')) });
			window.__aboveCardFrame = requestAnimationFrame(tick);
		};
		tick();
	});
	return async () => page.evaluate(() => { cancelAnimationFrame(window.__aboveCardFrame); return window.__aboveCard; });
}

/** Home -> the recursion card -> Find where I stand -> I don't know yet (3) -> Begin: the room's opening and question. */
async function beginRoom(tab) {
	const card = tab.locator('.discovery-card:visible', { hasText: /How can a function solve a problem/ });
	// A new guest lands on Begin: its "See all" opens the library cards.
	await tab.getByRole('button', { name: 'See all' }).click();
	await tab.locator('.discovery-card:visible').first().waitFor();
	while (await card.count() === 0) await tab.getByRole('button', { name: 'Next card' }).click();
	await card.click();
	await tab.getByRole('button', { name: 'Find where I stand' }).click();
	for (let n = 0; n < 3; n += 1) {
		await tab.locator('.discovery-question:not([data-checking])').waitFor();
		await tab.getByRole('button', { name: 'I don’t know yet' }).click();
	}
	await tab.getByRole('button', { name: /^Start with/ }).click();
	await tab.locator('#room-opening-question').waitFor();
}

await journey('composer-rest', async ({ newLearner, model, record, shot }) => {
	for (const { viewport, room } of [{ viewport: { width: 1440, height: 1080 } }, { viewport: { width: 390, height: 844 } },
		{ viewport: { width: 390, height: 844 }, room: true }]) {
		const size = `${viewport.width}x${viewport.height}${room ? '-room' : ''}`;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		if (room) await beginRoom(tab);
		else {
			await shot(tab, `${size}-empty`);
			assert.equal(await tab.locator('#message').getAttribute('placeholder'), 'I’m trying to understand why prices rise…', 'Begin, a new guest’s Home');
		}

		const frames = await trackLastTurn(tab);
		const aboveFrames = await trackAboveCard(tab);
		await holdStream(tab, model, () => send(tab, room ? 'It stops when n is zero.' : 'Why do tides happen?'));
		await shot(tab, `${size}-streaming`);
		await model.release();
		const reply = await waitForReply(tab);
		await tab.waitForTimeout(500);
		const bottoms = await frames();
		const above = await aboveFrames();
		await shot(tab, `${size}-settled`);

		const lastPending = bottoms.findLast((frame) => frame.pending)?.bottom;
		const firstSettled = bottoms.find((frame, i) => !frame.pending && bottoms[i - 1]?.pending)?.bottom;
		const settleAt = above.findIndex((frame, i) => !frame.pending && above[i - 1]?.pending);
		const [beforeSettle, atSettle] = [above[settleAt - 1], above[settleAt]];
		const gap = await composerGap(tab);
		const seen = await view(tab);
		record(size, { gapPx: gap, lastPendingBottom: lastPending, firstSettledBottom: firstSettled,
			settleJumpPx: Math.abs(firstSettled - lastPending), frames: bottoms.length, placeholder: seen.placeholder,
			replyChars: reply.length, wordsTop: [beforeSettle?.you, atSettle?.you], leadInTop: [beforeSettle?.lead, atSettle?.lead],
			card: await tab.locator('#active-turn .turn.assistant .turn-question').count() });

		assert.ok(reply.trim().length > 0, 'a real reply settled');
		assert.ok(gap !== null && gap >= 0 && gap <= maxGapPx, `${size}: reply rests on the composer (gap ${gap}px, max ${maxGapPx})`);
		assert.ok(Math.abs(firstSettled - lastPending) <= maxSettleJumpPx,
			`${size}: nothing jumps when the reply settles (${lastPending} -> ${firstSettled})`);
		assert.equal(await tab.locator('#active-turn .turn.assistant .turn-question').count(), 1, `${size}: the reply's question is dealt as a card`);
		for (const key of ['you', 'lead']) {
			assert.ok(beforeSettle?.[key] != null && atSettle?.[key] != null && Math.abs(atSettle[key] - beforeSettle[key]) <= maxSettleJumpPx,
				`${size}: ${key === 'you' ? 'the learner’s words' : 'the tutor’s lead-in'} above the card stay put in the frame the card is dealt (${beforeSettle?.[key]} -> ${atSettle?.[key]})`);
		}
		assert.equal(seen.placeholder, 'Your reply', 'the in-conversation composer says "Your reply"');
	}
});
