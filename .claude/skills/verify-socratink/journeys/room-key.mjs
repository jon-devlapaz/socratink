#!/usr/bin/env node
// Feature: the map room key names the visit it opens (Astra level-set, 2026-12-18). On a phone, one learner goes from
// placement to the map, into a room, answers, reloads and comes back: a room with no check yet says "Study this room"
// (its answers count), a room whose check is still ahead says "Practice now" (practice moves nothing) and keeps saying
// so after a reload and a practice visit, and once the check time has passed it says "Check this room".
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { journey, roomBack, send, waitForReply } from '../learner.mjs';

await journey('room-key', async ({ state, newLearner, record, shot }) => {
	// Journeys share one app and database: only this learner's answers, stored after this point, are moved in time.
	const dbPath = join(state.appDir, '.cache/socratink/local.db');
	const before = (() => {
		const db = new DatabaseSync(dbPath);
		try { return db.prepare('SELECT COALESCE(MAX(seq), 0) AS seq FROM socratink_checks').get().seq; } catch { return 0; } finally { db.close(); }
	})();
	const tab = await (await newLearner({ viewport: { width: 390, height: 844 } })).newTab();
	const dialog = tab.locator('#skill-map-dialog');
	const openMap = async () => {
		await tab.locator('#menu-trigger').click();
		await tab.locator('#map-trigger').click();
		await dialog.locator('.skill-map-card:not(.skill-map-sheet)').waitFor();
	};
	const key = async (room, name) => {
		await openMap();
		await roomBack(dialog, room);
		await shot(tab, name);
		const text = (await dialog.locator('#skill-map-practice').textContent())?.trim();
		// Escape puts the room's sheet back first, and a second Escape closes the page.
		await tab.keyboard.press('Escape');
		await dialog.locator('.skill-map-sheet').waitFor({ state: 'detached' });
		await tab.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		return text;
	};

	// Placement on the library map, every answer "I don't know yet": only Base case is started, the rest are met in placement.
	// A new guest lands on Begin: its "See all" opens the library cards.
	await tab.getByRole('button', { name: 'See all' }).click();
	await tab.getByText('How can a function', { exact: false }).first().click();
	await tab.getByRole('button', { name: 'Find where I stand' }).click();
	for (let i = 0; i < 3; i += 1) {
		await tab.getByRole('button', { name: 'I don’t know yet' }).click();
		await tab.waitForTimeout(800);
	}
	await tab.getByRole('button', { name: /^Start with/ }).first().click();
	await tab.locator('#room-opening-question').waitFor();
	const metOnly = await key('Recursive step', '1-placement-only');

	// The first sitting counts: answer to the room's end.
	await send(tab, 'you check n equals zero and return, so the calls stop');
	await waitForReply(tab);
	await send(tab, 'the empty list returns zero');
	await tab.locator('#room-done-map').waitFor({ timeout: 30_000 });
	const afterSitting = await key('Base case', '2-check-ahead');
	await tab.reload();
	await tab.locator('#message').waitFor();
	const afterReload = await key('Base case', '3-check-ahead-reloaded');

	// Practice before the check: the opening says so, and the key still says practice after it.
	await openMap();
	await roomBack(dialog, 'Base case');
	await Promise.all([tab.waitForNavigation(), dialog.locator('#skill-map-practice').click()]);
	await tab.locator('#room-opening-question').waitFor();
	const hint = (await tab.locator('.room-opening-hint').textContent())?.trim();
	await shot(tab, '4-practice-opening');
	await send(tab, 'you stop at n equals zero');
	await waitForReply(tab);
	await tab.reload();
	await tab.locator('#message').waitFor();
	const afterPractice = await key('Base case', '5-after-practice');

	// Two days on: every answer in the run's database moves back 48 hours, so Base case's check has come.
	const db = new DatabaseSync(dbPath);
	const rows = db.prepare('SELECT seq, at, check_json FROM socratink_checks WHERE seq > ?').all(before);
	const back = (at) => new Date(Date.parse(at) - 48 * 3_600_000).toISOString();
	for (const { seq, at, check_json } of rows) {
		const check = JSON.parse(check_json);
		if (check.at) check.at = back(check.at);
		db.prepare('UPDATE socratink_checks SET at = ?, check_json = ? WHERE seq = ?').run(back(at), JSON.stringify(check), seq);
	}
	db.close();
	await tab.reload();
	// A load with a check due opens on Home (PR 679), so the journey goes back to this chat from History first.
	await tab.locator('#menu-trigger').click();
	await tab.locator('#history-trigger').click();
	await tab.locator('#history-list button').first().click();
	await tab.locator('#history-dialog').waitFor({ state: 'detached' });
	await tab.locator('#message').waitFor();
	const afterTwoDays = await key('Base case', '6-check-due');

	record('labels', { metOnly, afterSitting, afterReload, hint, afterPractice, afterTwoDays, checksMoved: rows.length });
	assert.equal(metOnly, 'Study this room', 'a room met only in placement opens a counted visit');
	assert.equal(afterSitting, 'Practice now', 'after the first sitting the check is ahead');
	assert.equal(afterReload, 'Practice now');
	assert.match(hint ?? '', /^Practice\b/u, 'the practice visit says it is practice');
	assert.equal(afterPractice, 'Practice now', 'practice leaves the check where it was');
	assert.ok(rows.length > 0, 'the sitting stored its answers');
	assert.equal(afterTwoDays, 'Check this room', 'a passed check time opens the check');
});
