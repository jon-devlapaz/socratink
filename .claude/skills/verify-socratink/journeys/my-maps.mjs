#!/usr/bin/env node
// Feature: my-maps. Origin: Jon 2026-12-07, "a way to manage my maps";
// design picked on the canvas: rooms ready to check first, a shelf of constellation covers.
// Your maps leads with the room that has waited longest for a check, shows each map as its own cover, and
// restores an archived map. A cover opens the map page itself, where the learner renames or archives the map
// (nothing is deleted); the close-up that did this before was a second map page (map consolidation, Jon
// 2026-12-11: "The maps and the views of the maps need to be consolidated"). The library's
// shelf went with the library (Jon, 2026-12-31). Every control shows keyboard focus (dogfood 2026-12-08). Checked at 390, light and dark (phone only since 2026-12-17).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { controlsWithoutFocusCue, journey, roomState } from '../learner.mjs';
import { assertAccessible } from '../../../../scripts/browser-accessibility.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const joins = drawMap({ goal: 'SQL joins', rooms: [room('rows', 'Rows and columns', 'Read a table'), room('keys', 'Keys', 'Say what a key names'),
	room('match', 'Matching rows', 'Pair rows that share a key'), room('join', 'Join two tables', 'Write a join', true)],
doors: [{ from: 'rows', to: 'keys' }, { from: 'keys', to: 'match' }, { from: 'match', to: 'join' }] });
assert.equal(joins.ok, true, JSON.stringify(joins.problems));

/** A map the tutor drew in another conversation, with one right answer two days ago: that room is ready to check. */
async function seed(state, conversationId) {
	const id = `${conversationId.split(':')[0]}:earlier`;
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try {
		await store.saveMap(id, joins.value, new Date(Date.now() - 3 * 86_400_000));
		const made = recordCheck({ roomId: 'rows', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
			{ map: joins.value, checks: [], reveals: [], submissionId: 'seed-1', callId: 'seed-1', turn: 1, at: new Date(Date.now() - 2 * 86_400_000).toISOString() });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		await store.recordCheck(id, made.value);
	} finally {
		await store.close();
	}
}

await journey('my-maps', async ({ state, newLearner, record, shot }) => {
	// Phone only (2026-12-17, CI trim): phone is the tighter layout. Both schemes stay, since assertAccessible's contrast
	// check can fail in one scheme and not the other.
	for (const colorScheme of ['light', 'dark']) for (const viewport of [{ width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}-${colorScheme}`;
		const learner = await newLearner({ viewport, colorScheme });
		const tab = await learner.newTab();
		await tab.locator('#message').waitFor();
		const maps = tab.locator('#maps-dialog');
		const dialog = tab.locator('#skill-map-dialog');
		const mapTitle = dialog.locator('[data-slot=dialog-title]');
		const openMapPage = async () => {
			// The card, on whichever face it opens: an offered check opens on its room's back (map page redesign, 2026-12-17).
			await dialog.locator('.skill-map-card:not(.skill-map-sheet)').waitFor();
			await settle();
		};
		const manage = async () => {
			if (await dialog.locator('#skill-map-tools').getAttribute('aria-expanded') !== 'true') await dialog.locator('#skill-map-tools').click();
		};
		const settle = () => tab.waitForTimeout(400); // pages fade in
		const openYourMaps = async () => {
			// Home's Your maps, or, in a chat on a map, its strip and the map page's switcher: the drawer holds no Map since 2027-01-02.
			const shelf = tab.locator('.begin-maps');
			await tab.locator('.begin-maps, .map-rail:visible, .map-strip:visible').first().waitFor();
			if (await shelf.isVisible()) await shelf.click();
			else {
				await tab.locator('.map-rail:visible, .map-strip:visible').first().click();
				await tab.locator('#skill-map-dialog #skill-map-switch').click();
				await tab.locator('#skill-map-dialog #skill-map-all').click();
			}
			await maps.locator('#maps-page').waitFor();
			await settle();
		};
		const facts = { mapCuesMissing: [] };

		await seed(state, await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id')));
		await tab.reload();
		await tab.locator('#message').waitFor();
		await openYourMaps();
		facts.ready = await maps.locator('#maps-ready').textContent();
		facts.shelf = await maps.locator('#maps-list li').evaluateAll((items) => items.map((item) =>
			[item.querySelector('.maps-title').textContent, item.querySelector('.maps-progress').textContent]));
		facts.dueRing = await maps.locator('#maps-list li[data-map$=":earlier"] circle[data-due]').count();
		await shot(tab, `${size}-4-shelf`);
		await assertAccessible(tab, `${size} shelf`);

		// The cover opens the map page, where Manage map renames it.
		await maps.locator('#maps-list li[data-map$=":earlier"] .maps-book').click();
		await openMapPage();
		facts.earlierTitle = await mapTitle.textContent();
		facts.earlierSummary = await dialog.locator('#skill-map-summary').textContent();
		await shot(tab, `${size}-5-cover-opens-map`);
		await assertAccessible(tab, `${size} map from a cover`);
		// Escape in the name field cancels the rename and keeps the page open.
		await manage();
		await dialog.getByRole('button', { name: 'Rename' }).click();
		await dialog.locator('#skill-map-name').fill('Not this');
		await tab.keyboard.press('Escape');
		await dialog.locator('#skill-map-name').waitFor({ state: 'detached' });
		facts.escapeKeepsPage = await dialog.isVisible();
		facts.escapeFocus = await tab.evaluate(() => document.activeElement?.textContent);
		facts.escapeTitle = await mapTitle.textContent();
		await dialog.getByRole('button', { name: 'Rename' }).click();
		await dialog.locator('#skill-map-name').fill('Joins, my way');
		await dialog.getByRole('button', { name: 'Save' }).click();
		await mapTitle.filter({ hasText: 'Joins, my way' }).waitFor();

		// Archive, then Undo: one tap takes it back, and focus follows each change.
		await manage();
		await dialog.getByRole('button', { name: 'Archive' }).click();
		await dialog.locator('#skill-map-undo:focus').waitFor();
		await dialog.locator('#skill-map-undo').click();
		await dialog.locator('#skill-map-news', { hasText: 'back in Your maps' }).waitFor();
		facts.undoNews = await dialog.locator('#skill-map-news').textContent();
		facts.undoFocus = await tab.evaluate(() => document.activeElement?.id);
		await tab.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		await openYourMaps();
		facts.archivedAfterUndo = await maps.locator('#maps-archived').count();

		// Archive: the map moves under Archived on the shelf and out of Ready to check.
		await maps.locator('#maps-list li[data-map$=":earlier"] .maps-book').click();
		await openMapPage();
		await manage();
		await dialog.getByRole('button', { name: 'Archive' }).click();
		await dialog.locator('#skill-map-news', { hasText: 'Archived' }).waitFor();
		facts.archiveNews = await dialog.locator('#skill-map-news').textContent();
		await dialog.locator('#skill-map-switch').click();
		await dialog.locator('#skill-map-all').click();
		await maps.locator('#maps-archived').waitFor();
		await settle();
		facts.archived = await maps.locator('#maps-archived .maps-title').allTextContents();
		facts.readyWhileArchived = await maps.locator('#maps-ready').count();
		await shot(tab, `${size}-6-archived`);
		await assertAccessible(tab, `${size} archived`);

		// Restore, then reload: what the server kept is what the page shows.
		await maps.getByRole('button', { name: 'Restore Joins, my way' }).click();
		await maps.locator('#maps-list li[data-map$=":earlier"]').waitFor();
		await tab.reload();
		await tab.locator('#message').waitFor();
		await openYourMaps();
		facts.afterReload = await maps.locator('#maps-list .maps-title').allTextContents();
		facts.archivedAfterReload = await maps.locator('#maps-archived .maps-title').allTextContents();

		// Check opens the map on the room that is ready.
		await maps.getByRole('button', { name: 'Check Rows and columns' }).click();
		await openMapPage();
		facts.checkOpens = await roomState(dialog);
		facts.mapPageTitle = await mapTitle.textContent();
		await manage();
		facts.mapCuesMissing.push(...await controlsWithoutFocusCue(tab, '#skill-map-dialog'));
		await shot(tab, `${size}-7-check-opens-map`);

		// The title is a switcher (map consolidation PR 4): it lists the other maps in use and opens one in place.
		// Escape closes the list and keeps the page; the shelf stays one tap further, under Your maps.
		await dialog.locator('#skill-map-switch').click();
		await dialog.locator('#skill-map-switcher .skill-map-switch-list, #skill-map-switcher > p:not([role=status])').first().waitFor();
		facts.switcherOthers = await dialog.locator('#skill-map-switcher .skill-map-switch-name').allTextContents();
		facts.mapCuesMissing.push(...await controlsWithoutFocusCue(tab, '#skill-map-dialog'));
		await shot(tab, `${size}-7b-switcher`);
		await assertAccessible(tab, `${size} map switcher`);
		await tab.keyboard.press('Escape');
		await dialog.locator('#skill-map-switcher').waitFor({ state: 'detached' });
		facts.switcherEscape = { pageOpen: await dialog.isVisible(), focus: await tab.evaluate(() => document.activeElement?.id) };
		if (facts.switcherOthers.length > 0) {
			await dialog.locator('#skill-map-switch').click();
			await dialog.locator('.skill-map-switch-map').first().click();
			await mapTitle.filter({ hasText: facts.switcherOthers[0] }).waitFor();
			facts.switchedTitle = await mapTitle.textContent();
			facts.switchedFocus = await tab.evaluate(() => document.activeElement?.id);
		}
		await tab.keyboard.press('Escape');

		record(size, facts);
		assert.match(facts.ready, /^Rows and columns.*· without help.*Check$/u, 'the room that waited longest leads');
		assert.deepEqual(facts.shelf.find(([title]) => title === 'Join two tables'), ['Join two tables', '4 rooms']);
		assert.equal(facts.dueRing, 1, 'the cover rings the room that is ready');
		assert.equal(facts.earlierTitle, 'Join two tables', 'a cover opens its own map');
	assert.match(facts.earlierSummary, /Rows and columns/u, 'the map page names the room that is ready');
		assert.equal(facts.escapeKeepsPage, true, 'Escape in the name field does not close Your maps');
		assert.equal(facts.escapeFocus, 'Rename', 'focus returns to Rename');
		assert.equal(facts.escapeTitle, 'Join two tables', 'the name is unchanged');
		assert.equal(facts.undoNews, 'Joins, my way is back in Your maps.');
	assert.equal(facts.undoFocus, 'skill-map-tools', 'after Undo, focus returns to Manage map');
		assert.equal(facts.archivedAfterUndo, 0);
		assert.ok(facts.archived.includes('Joins, my way'), 'archived under its new name');
		assert.equal(facts.readyWhileArchived, 0, 'an archived map asks for no check');
		assert.equal(facts.archiveNews, 'Joins, my way moved to Archived. Your answers are kept.');
		assert.ok(facts.afterReload.includes('Joins, my way'), 'restore and name survive a reload');
		assert.deepEqual(facts.archivedAfterReload, []);
		assert.equal(facts.checkOpens, 'Ready to check', 'Check opens the map on the ready room');
		assert.equal(facts.mapPageTitle, 'Joins, my way', 'the map page carries the shelf name');
		assert.deepEqual(facts.mapCuesMissing, [], 'every map page control shows keyboard focus');
		assert.ok(!facts.switcherOthers.includes('Joins, my way'), 'the switcher leaves out the map already open');
		assert.deepEqual(facts.switcherEscape, { pageOpen: true, focus: 'skill-map-switch' }, 'Escape closes the switcher, not the map page');
		if (facts.switcherOthers.length > 0) {
			assert.equal(facts.switchedTitle, facts.switcherOthers[0], 'a map in the switcher opens in place');
			assert.equal(facts.switchedFocus, 'skill-map-switch', 'focus lands on the new map\'s title');
		}
	}
});
