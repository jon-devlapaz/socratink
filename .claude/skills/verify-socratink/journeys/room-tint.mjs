#!/usr/bin/env node
// Feature: room-tint. Origin: 2026-12-04 Jon: "as socratink is most confident in your ability in a
// room, it saturates to a particular color." The paper is plain until there is a map and a room, then
// saturates with the room's level toward the target, full when the room clears. Light and dark keep
// ink contrast at 7:1 or better; reduced motion drops the crossfade. Needs SOCRATINK_SKILL_MAP=1.
// The map and checks are seeded into the run's database, so the page is checked apart from the judge.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey, send, waitForReply } from '../learner.mjs';

const drawn = drawMap({
	goal: 'Recursion',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'The call stack', canDo: 'Show which calls are waiting at any moment' },
		{ id: 'recursive-case', title: 'Recursive case', canDo: 'Shrink a problem toward the base case' },
		{ id: 'walk-tree', title: 'Walk a tree recursively', canDo: 'Write a function that visits every node of a tree', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-case' }, { from: 'call-stack', to: 'recursive-case' }, { from: 'recursive-case', to: 'walk-tree' }],
});
assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
const map = drawn.value;
const halfDay = 12 * 60 * 60 * 1000;

const read = (tab) => tab.evaluate(() => {
	const style = getComputedStyle(document.documentElement);
	const rgb = (color) => {
		const context = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d');
		context.fillStyle = color;
		context.fillRect(0, 0, 1, 1);
		return [...context.getImageData(0, 0, 1, 1).data.slice(0, 3)];
	};
	return { sure: style.getPropertyValue('--room-sure').trim(), paper: rgb(getComputedStyle(document.body).backgroundColor),
		ink: rgb(style.color), transition: style.transitionDuration };
});

await journey('room-tint', async ({ state, newLearner, record, shot }) => {
	for (const colorScheme of ['light', 'dark']) {
		const learner = await newLearner({ colorScheme, viewport: { width: 1440, height: 1080 } });
		const tab = await learner.newTab();
		await send(tab, 'Teach me recursion');
		await waitForReply(tab);
		const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
		const checks = [];
		const answer = async (kind) => {
			const made = recordCheck({ kind, roomId: 'base-case', unprompted: true, aided: false, result: 'correct', response: 'free' },
				{ map, checks, reveals: [], submissionId: `seed-${checks.length}`, callId: `seed-${checks.length}`, turn: 100 + checks.length,
					at: new Date(Date.now() - (60 - checks.length) * halfDay).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(conversationId, made.value);
		};
		const steps = {};
		try {
			await tab.waitForTimeout(2600);
			steps.noMap = await read(tab);
			await shot(tab, `${colorScheme}-0-no-map`);
			await store.saveMap(conversationId, map);
			for (const [index, kind] of ['recall', 'apply', 'explain', 'predict'].entries()) {
				await answer(kind);
				await send(tab, `Answer ${index + 1}`);
				await waitForReply(tab, { after: `Answer ${index + 1}` });
				await tab.waitForFunction((want) => getComputedStyle(document.documentElement).getPropertyValue('--room-sure').trim() === want,
					String((index + 1) / 4), { timeout: 20_000 });
				await tab.waitForTimeout(2800);
				steps[`after${index + 1}`] = await read(tab);
				await shot(tab, `${colorScheme}-${index + 1}-sure-${(index + 1) * 25}`);
			}
		} finally {
			await store.close();
		}
		record(colorScheme, steps);
		const distance = (step) => step.paper.reduce((sum, value, index) => sum + Math.abs(value - steps.noMap.paper[index]), 0);
		const distances = [1, 2, 3, 4].map((n) => distance(steps[`after${n}`]));
		record(`${colorScheme}Distances`, distances);
		assert.equal(steps.noMap.sure, '0', 'no map: plain paper');
		assert.ok(distances.every((value, index) => index === 0 || value > distances[index - 1]), `the tint deepens with each step (${distances})`);
		assert.equal(steps.noMap.transition, '2.4s', 'the tint crossfades');
		const ratio = contrast(steps.after4.ink, steps.after4.paper);
		assert.ok(ratio >= 7, `${colorScheme} ink on full tint keeps 7:1 (${ratio.toFixed(2)})`);
	}
	const still = await newLearner({ reducedMotion: 'reduce' });
	const reduced = await read(await still.newTab());
	record('reducedMotion', reduced);
	assert.equal(reduced.transition, '0s', 'reduced motion: no crossfade');
});

function contrast(a, b) {
	const lum = (rgb) => {
		const [r, g, bl] = rgb.map((v) => {
			const c = v / 255;
			return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
		});
		return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
	};
	const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}
