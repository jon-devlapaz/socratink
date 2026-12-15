#!/usr/bin/env node
// Feature: skill-map. Origin: #392.
// A room the learner already answered in is never labelled "suggested later", on the map page and on the
// rail beside the conversation, and still not after a reload. The map and answers are seeded into the run's
// database, so the page is checked apart from the judge's accuracy.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey, send, waitForReply } from '../learner.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
// Base case and Call stack open; Recursive case needs both, so with no answers it is suggested later.
const drawn = drawMap({
	goal: 'Recursion',
	rooms: [room('base-case', 'Base case', 'Name when a recursion stops'), room('call-stack', 'The call stack', 'Show which calls are waiting'),
		room('recursive-case', 'Recursive case', 'Shrink a problem toward the base case'), room('write', 'Write a recursion', 'Write one', true)],
	doors: [{ from: 'base-case', to: 'recursive-case' }, { from: 'call-stack', to: 'recursive-case' }, { from: 'recursive-case', to: 'write' }],
});
assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
const map = drawn.value;
// One answer in Recursive case on the learner's own, then the latest answer in Base case, so "here" is Base case.
const answers = [{ roomId: 'recursive-case' }, { roomId: 'base-case' }];

async function seed(state, conversationId) {
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try {
		await store.saveMap(conversationId, map, new Date());
		const checks = [];
		for (const [turn, fields] of answers.entries()) {
			const made = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
				{ map, checks, reveals: [], submissionId: `seed-${turn}`, callId: `seed-${turn}`, turn: 100 + turn,
					at: new Date(Date.now() - (answers.length - turn) * 60_000).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(conversationId, made.value);
		}
	} finally {
		await store.close();
	}
}

await journey('answered-room', async ({ state, newLearner, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		await send(tab, 'Teach me how tree walks work');
		await waitForReply(tab);
		const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		await seed(state, conversationId);
		await tab.reload();
		const rail = tab.locator(size === '390x844' ? '.map-strip' : '.map-rail');
		await rail.waitFor();
		const railState = await rail.locator('[data-room]').evaluateAll((rooms) => rooms.map((each) => each.dataset.room));
		await shot(tab, `${size}-1-rail`);
		const openMap = async () => {
			await rail.click();
			await tab.locator('#skill-map-dialog .skill-map-graph').waitFor();
			await tab.waitForTimeout(400); // the dialog fades in over 200ms
		};
		const answeredLabel = async () => tab.locator('#skill-map-dialog').getByRole('button', { name: /^Recursive case/ }).getAttribute('aria-label');
		await openMap();
		const label = await answeredLabel();
		await tab.locator('#skill-map-dialog').getByRole('button', { name: /^Recursive case/ }).click();
		// The room's state: on its pinned key, or over its name when it has no key (final dogfood, 2026-12-15: it shows once).
		const roomState = await tab.locator('#skill-map-dialog').locator('.skill-map-bar-state, .skill-map-kicker').first().textContent();
		await shot(tab, `${size}-2-map-answered-room`);
		await tab.keyboard.press('Escape');
		await tab.reload();
		await rail.waitFor();
		await openMap();
		const reloadedLabel = await answeredLabel();
		await shot(tab, `${size}-3-map-after-reload`);

		record(size, { railState, label, roomState, reloadedLabel });
		assert.equal(label, 'Recursive case, open door, 1 answer: 1 on your own', 'an answered room is not suggested later');
		assert.equal(roomState, 'Open door');
		assert.equal(reloadedLabel, label, 'the same after a reload');
		assert.ok(!railState.includes('later'), `no answered room on the rail reads later: ${railState.join(' ')}`);
	}
});
