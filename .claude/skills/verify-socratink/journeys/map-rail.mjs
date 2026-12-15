#!/usr/bin/env node
// Feature: map-rail. Origin: 2026-12-03 "looks like ChatGPT" review.
// Once a conversation has a map, it stays in view: a rail in the left margin on wide screens, a
// strip under the header on narrow ones. A fresh answer mark and a cleared room show there after
// the reply that follows them. News belongs to one answer: the next answer takes it down until its
// own mark lands, which the judge files after that reply (states audit 2026-12-14). The map and checks
// are seeded into the run's database, so the page is checked apart from the judge's accuracy.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey, send, waitForReply } from '../learner.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const drawn = drawMap({
	goal: 'Recursion',
	rooms: [
		room('base-case', 'Base case', 'Name when a recursion stops'),
		room('call-stack', 'The call stack', 'Show which calls are waiting at any moment'),
		room('recursive-case', 'Recursive case', 'Shrink a problem toward the base case'),
		room('tracing', 'Tracing a recursion', 'Follow each call down and back up'),
		room('walk-tree', 'Walk a tree recursively', 'Write a function that visits every node of a tree', true),
	],
	doors: [
		{ from: 'base-case', to: 'recursive-case' }, { from: 'call-stack', to: 'recursive-case' },
		{ from: 'recursive-case', to: 'tracing' }, { from: 'tracing', to: 'walk-tree' },
	],
});
assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
const map = drawn.value;

await journey('map-rail', async ({ state, newLearner, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const wide = viewport.width >= 1120;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		// Not a library topic: a typed library topic starts on its library map at once (curated-start.ts).
		await send(tab, 'Teach me how tree walks work');
		await waitForReply(tab);
		const beforeMap = await tab.locator('.map-rail, .map-strip').count();
		const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
		const checks = [];
		const halfDay = 12 * 60 * 60 * 1000;
		const answer = async (fields, turn = 100 + checks.length) => {
			const made = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
				{ map, checks, reveals: [], submissionId: `seed-${checks.length}`, callId: `seed-${checks.length}`, turn,
					// Twelve hours apart, so a room can clear: clearing needs right answers on separate days.
					at: new Date(Date.now() - (60 - checks.length) * halfDay).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(conversationId, made.value);
		};
		const shown = tab.locator(wide ? '.map-rail' : '.map-strip');
		const hidden = tab.locator(wide ? '.map-strip' : '.map-rail');
		const news = tab.locator(wide ? '.map-rail-news' : '.map-strip-news');
		const newsRoom = tab.locator(wide ? '.map-rail-room:has(.map-rail-news) .map-rail-name' : '.map-strip-room');
		try {
			await store.saveMap(conversationId, map);
			for (const kind of ['recall', 'apply', 'explain']) await answer({ roomId: 'base-case', kind });
			await tab.reload();
			await shown.waitFor();
			await tab.waitForTimeout(400);
			const hiddenVisible = await hidden.isVisible();
			const newsOnLoad = await news.count();
			const firstText = await shown.textContent();
			const label = await shown.getAttribute('aria-label');
			// The strip sits under the header; the conversation starts below it, not under it.
			const overlap = await tab.evaluate(() => {
				const bar = document.querySelector('.app-header')?.getBoundingClientRect();
				const turn = document.querySelector('#active-turn .turn, #messages .turn')?.getBoundingClientRect();
				return bar && turn ? Math.round(bar.bottom - turn.top) : null;
			});
			await shot(tab, `${size}-1-rail`);

			// The fourth counting answer clears Base case; the strip and rail say so after the next reply.
			await answer({ roomId: 'base-case', kind: 'predict' });
			await send(tab, 'It stops when the list is empty');
			await waitForReply(tab, { after: 'It stops when the list is empty' });
			await news.waitFor({ timeout: 15_000 });
			const clearedNews = await news.textContent();
			const clearedRoom = await newsRoom.textContent();
			await tab.waitForTimeout(600);
			await shot(tab, `${size}-2-cleared`);

			await answer({ roomId: 'call-stack', aided: true });
			await send(tab, 'The calls wait on a stack');
			await waitForReply(tab, { after: 'The calls wait on a stack' });
			await tab.waitForFunction((selector) => /help/.test(document.querySelector(selector)?.textContent ?? ''),
				wide ? '.map-rail-news' : '.map-strip-news', { timeout: 15_000 });
			const markNews = await news.textContent();
			const markRoom = await newsRoom.textContent();
			await tab.waitForTimeout(600);
			await shot(tab, `${size}-3-mark`);

			// News belongs to one answer. The learner answers again on their own, and the judge grades it only after
			// the reply settles (engine.ts), so its check is seeded then. Every frame from the new answer on is kept:
			// "with help" must never stand beside it.
			const nextAnswer = 'They pop off in reverse order';
			await tab.evaluate(({ selector, sent }) => {
				window.__railNews = [];
				const tick = () => {
					const text = document.querySelector(selector)?.textContent ?? null;
					const answered = [...document.querySelectorAll('#active-turn .turn.you')].some((turn) => turn.innerText.includes(sent));
					const last = window.__railNews.at(-1);
					if (!last || last.text !== text || last.answered !== answered) window.__railNews.push({ text, answered });
					window.__railFrame = requestAnimationFrame(tick);
				};
				tick();
			}, { selector: wide ? '.map-rail-news' : '.map-strip-news', sent: nextAnswer });
			await send(tab, nextAnswer);
			await waitForReply(tab, { after: nextAnswer });
			const repliedAt = Date.now();
			// Well past the help and half a day on, so the help no longer reaches this answer and its mark is the learner's own.
			await answer({ roomId: 'call-stack' }, 200);
			await tab.waitForFunction((selector) => /on your own/.test(document.querySelector(selector)?.textContent ?? ''),
				wide ? '.map-rail-news' : '.map-strip-news', { timeout: 15_000 });
			const nextNewsMs = Date.now() - repliedAt;
			const framesSeen = await tab.evaluate(() => { cancelAnimationFrame(window.__railFrame); return window.__railNews; });
			await shot(tab, `${size}-4-next-answer`);

			await shown.click();
			await tab.locator('#skill-map-dialog .skill-map-graph').waitFor();
			const opened = await tab.locator('#skill-map-dialog h2').first().textContent();

			const readyLine = await tab.locator('#map-ready').count();
			record(size, { beforeMap, hiddenVisible, newsOnLoad, firstText, label, overlap, clearedNews, clearedRoom, markNews, markRoom,
				framesSeen, nextNewsMs, readyLine, opened });
			assert.equal(beforeMap, 0, 'no rail or strip before a map exists');
			assert.equal(hiddenVisible, false, wide ? 'wide screens show the rail, not the strip' : 'narrow screens show the strip, not the rail');
			assert.equal(newsOnLoad, 0, 'a fresh load has nothing new to say');
			assert.equal(label, 'Your map is ready. Open your full map. You are in Base case.', 'an unopened map says it is ready');
			if (wide) assert.equal(firstText, 'Walk a tree recursivelyYour map is readyRecursive caseBase caseThe call stack', 'goal and unexplored rooms are marks only; no count, no link text');
			assert.equal(readyLine, 0, 'no ready line under the reply: the rail or strip is the cue');
			assert.ok(overlap !== null && overlap <= 0, `the conversation starts below the header (overlap ${overlap}px)`);
			assert.equal(clearedNews, 'Cleared');
			assert.match(clearedRoom, /^Base case/);
			assert.equal(markNews, wide ? 'Last answer: with help' : 'with help');
			assert.match(markRoom, /^The call stack/);
			assert.deepEqual(framesSeen.filter((frame) => frame.answered && /help/.test(frame.text ?? '')), [],
				'the last answer\'s "with help" never stands beside the next answer');
			assert.ok(nextNewsMs < 6_000, `the new mark shows soon after its grade lands (${nextNewsMs}ms after the reply)`);
			assert.equal(opened, 'Walk a tree recursively', 'the rail and strip open the full map');
		} finally {
			await store.close();
		}
	}
});
