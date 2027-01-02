#!/usr/bin/env node
// Feature: skill-map, answer to grade to map (audit 2026-12-15). A room answered two days ago is due. The learner
// opens its check from the map, answers from memory, and the map then counts the answer: the room is no longer
// "Ready to check" and its Answers row has two. The scripted model grades it (fake-model.mjs), so this proves the
// path from a sent answer to the map page, not the grader's judgment.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey, roomBack, roomState, send, waitForReply } from '../learner.mjs';

const r = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const drawn = drawMap({ goal: 'Explain the seasons', rooms: [
	r('distance', 'Distance is not the cause', 'Say why distance cannot cause the seasons'),
	r('opposite', 'Opposite seasons in each half', 'Say which half has summer in December'),
	r('tilt', 'The tilted axis', 'Describe how the axis leans all year'),
	r('seasons', 'Explain the seasons', 'Explain the seasons from tilt', true)],
	doors: [{ from: 'distance', to: 'tilt' }, { from: 'opposite', to: 'tilt' }, { from: 'tilt', to: 'seasons' }] });
assert.equal(drawn.ok, true);

await journey('graded-answer', async ({ state, newLearner, record, shot }) => {
	const tab = await (await newLearner({ viewport: { width: 390, height: 844 } })).newTab();
	await send(tab, 'Teach me the seasons');
	await waitForReply(tab);
	const id = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	const made = recordCheck({ roomId: 'opposite', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
		{ map: drawn.value, checks: [], reveals: [], submissionId: 's0', callId: 'c0', turn: 100, at: new Date(Date.now() - 50 * 3600_000).toISOString() });
	assert.equal(made.ok, true, JSON.stringify(made.problems));
	await store.saveMap(id, drawn.value, new Date());
	await store.recordCheck(id, made.value);
	await store.close();
	await tab.reload();
	// A load with a check due opens on Home (PR 679), so the journey goes back to this chat from History first.
	await tab.locator('#menu-trigger').click();
	await tab.locator('#history-trigger').click();
	await tab.locator('#history-list button').first().click();
	await tab.locator('#history-dialog').waitFor({ state: 'detached' });
	const dialog = tab.locator('#skill-map-dialog');
	const details = async () => {
		await dialog.locator('.skill-map-graph').waitFor();
		await roomBack(dialog, 'Opposite seasons');
		await tab.waitForTimeout(300);
		const next = dialog.locator('#skill-map-next-check');
		return { kicker: await roomState(dialog), answers: await dialog.locator('#skill-map-answers').textContent(),
			next: await next.count() ? await next.textContent() : null };
	};
	await tab.locator('.map-rail:visible, .map-strip:visible').first().click(); // the drawer holds no Map since 2027-01-02
	const before = await details();
	await dialog.locator('#skill-map-practice').click();
	await tab.locator('.room-opening-question, #room-opening-question').first().waitFor();
	await shot(tab, 'check-opened');
	await send(tab, 'The southern half, because it leans toward the sun then.');
	await waitForReply(tab);
	// The grade is stored after the reply ends.
	let after;
	for (let attempt = 0; attempt < 20; attempt += 1) {
		await tab.locator('.map-strip:visible, .map-rail:visible').first().click();
		after = await details();
		if (after.next !== before.next) break;
		await tab.keyboard.press('Escape');
		await tab.waitForTimeout(500);
	}
	await shot(tab, 'map-after-answer');
	record('before', before);
	record('after', after);
	assert.equal(before.kicker, 'Ready to check');
	// A due room says so once, on its band; its back gives no Next check line (map page redesign, 2026-12-17).
	assert.equal(before.next, null);
	assert.match(before.answers, /^1 on your own/);
	assert.notEqual(after.kicker, 'Ready to check', 'an answered check is no longer due');
	assert.match(after.answers, /^2 on your own/, 'the map counts the answer just given');
	assert.match(after.next, /, without help$/);
	assert.notEqual(after.next, null);
});
