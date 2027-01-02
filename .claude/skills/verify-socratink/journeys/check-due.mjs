#!/usr/bin/env node
// Feature: skill-map, come-back checks. Rooms answered on past days are seeded
// straight into the run's database: a room whose next check has come leads the summary, its details say
// "Ready to check" and offer "Check this room"; other answered rooms name their next check date.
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
	r('angle', 'Angle of sunlight', 'Explain why slanted light warms less'),
	r('seasons', 'Explain the seasons', 'Explain the seasons from tilt', true)],
	doors: [{ from: 'distance', to: 'tilt' }, { from: 'opposite', to: 'tilt' }, { from: 'tilt', to: 'angle' }, { from: 'angle', to: 'seasons' }] });
assert.equal(drawn.ok, true);
const hours = (h) => new Date(Date.now() - h * 3600_000).toISOString();
// distance: right on own 3 days ago and 2 days ago -> next check in about a week. opposite: once, 2 days ago -> due.
// tilt: taught (aided) 30 hours ago -> due. angle: wrong 2 hours ago -> tomorrow.
const answers = [
	{ roomId: 'distance', at: hours(72) }, { roomId: 'opposite', at: hours(50) }, { roomId: 'distance', at: hours(48) },
	{ roomId: 'tilt', aided: true, at: hours(30) }, { roomId: 'angle', result: 'wrong', at: hours(2) }];

await journey('check-due', async ({ state, newLearner, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const tab = await (await newLearner({ viewport })).newTab();
		await send(tab, 'Teach me the seasons');
		await waitForReply(tab);
		const id = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
		await store.saveMap(id, drawn.value, new Date());
		const checks = [];
		for (const [turn, { at, ...fields }] of answers.entries()) {
			const made = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
				{ map: drawn.value, checks, reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn: 100 + turn, at });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(id, made.value);
		}
		await store.close();
		await tab.reload();
		// A load with a check due opens on Home (PR 679), so the journey goes back to this chat from History first.
		await tab.locator('#menu-trigger').click();
		await tab.locator('#history-trigger').click();
		await tab.locator('#history-list button').first().click();
		await tab.locator('#history-dialog').waitFor({ state: 'detached' });
		await tab.locator('.map-rail:visible, .map-strip:visible').first().click(); // the drawer holds no Map since 2027-01-02
		const dialog = tab.locator('#skill-map-dialog');
		await dialog.locator('.skill-map-graph').waitFor();
		await tab.waitForTimeout(500);
		const summary = await dialog.locator('#skill-map-summary').textContent();
		// Before any tap, the map opens on the first due room, and due rooms carry their own mark (critique 2026-12-06).
		await shot(tab, `${size}-opened`);
		const opened = await roomState(dialog);
		const dueNodes = await dialog.locator('.skill-map-room[data-due]').evaluateAll((rooms) => rooms.map((room) => room.textContent));
		await roomBack(dialog);
		const openedOn = await dialog.locator('.skill-map-details h3').textContent();
		const pick = async (name, label) => {
			await roomBack(dialog, name);
			await tab.waitForTimeout(300);
			await shot(tab, `${size}-${label}`);
			const next = dialog.locator('#skill-map-next-check');
			return { state: await roomState(dialog), next: await next.count() ? await next.textContent() : null,
				button: await dialog.locator('#skill-map-practice').textContent().catch(() => null) };
		};
		const opposite = await pick('Opposite seasons', 'due');
		const distance = await pick('Distance is not', 'held');
		const angle = await pick('Angle of sunlight', 'missed');
		record({ size, summary, opened, openedOn, dueNodes, opposite, distance, angle });
		assert.equal(opened, 'Ready to check', 'the map opens on a due room, not on "You are here"');
		assert.equal(openedOn, 'Opposite seasons in each half');
		assert.deepEqual(dueNodes.map((text) => text.replace('Ready to check', '').trim()).sort(), ['Opposite seasons in each half', 'The tilted axis']);
		assert.equal(summary, 'Ready to check: Opposite seasons in each half and The tilted axis. Try them without help.');
		assert.equal(opposite.state, 'Ready to check');
		assert.equal(opposite.button, 'Check this room');
		assert.match(distance.next, /, without help$/);
		assert.match(angle.next, /, without help$/);
		// A due room says so once, on its band; its back gives no Next check line (map page redesign, 2026-12-17).
		assert.equal(opposite.next, null);
	}
});
