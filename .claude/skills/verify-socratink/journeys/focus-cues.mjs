#!/usr/bin/env node
// Feature: focus-cues. Origin: My maps dogfood, 2026-12-08: eleven new controls and four old ones showed nothing on
// keyboard focus, because styles.css hides the browser's ring and lists by hand which controls get the underline.
// Every control in every page a learner opens from the menu shows keyboard focus: menu, Settings, History (empty, and
// with its row after a reply), Start over (after one message), Your maps, a map and its room's Your words. A map with one
// answer two days ago is seeded, so the map page offers Check and Your words. Home and its library too, for a second
// learner whose only map has every room cleared, so Home's way to it is "Your maps" (press-and-focus pass,
// 2026-12-14: History rows and "Open the map" showed nothing). Checked at 1440 (one pass since 2026-12-17).
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { controlsWithoutFocusCue, journey, roomBack, send, waitForReply } from '../learner.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const joins = drawMap({ goal: 'SQL joins', rooms: [room('rows', 'Rows and columns', 'Read a table'), room('keys', 'Keys', 'Say what a key names'),
	room('match', 'Matching rows', 'Pair rows that share a key'), room('join', 'Join two tables', 'Write a join', true)],
doors: [{ from: 'rows', to: 'keys' }, { from: 'keys', to: 'match' }, { from: 'match', to: 'join' }] });
assert.equal(joins.ok, true, JSON.stringify(joins.problems));

async function seed(state, owner) {
	const id = `${owner}:earlier`;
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

/** Every room cleared and nothing due: two right answers on each of two days per room. */
async function seedCleared(state, owner) {
	const id = `${owner}:cleared`;
	const hours = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
	const answers = [...['rows', 'keys', 'match', 'join'].flatMap((roomId, i) => [30, 29.5, 3, 2.5].map((h) => ({ roomId, at: hours(h - i * 0.1) })))]
		.sort((a, b) => a.at.localeCompare(b.at));
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try {
		await store.saveMap(id, joins.value, new Date(Date.now() - 2 * 86_400_000));
		const checks = [];
		for (const [turn, { at, ...fields }] of answers.entries()) {
			const made = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
				{ map: joins.value, checks, reveals: [], submissionId: `cleared-${turn}`, callId: `cleared-${turn}`, turn: 1 + turn, at });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(id, made.value);
		}
	} finally {
		await store.close();
	}
}

await journey('focus-cues', async ({ state, newLearner, record, shot }) => {
	// One desktop pass (2026-12-17, CI trim): keyboard focus is a desktop habit and the checks never branch on size.
	for (const viewport of [{ width: 1440, height: 1080 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const tab = await (await newLearner({ viewport })).newTab();
		await seed(state, (await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'))).split(':')[0]);
		await tab.reload();
		await tab.locator('#message').waitFor();
		const missing = {};
		const check = async (name, scope, page = tab) => {
			await page.locator(scope).waitFor();
			await page.waitForTimeout(400); // pages fade in
			missing[name] = await controlsWithoutFocusCue(page, scope);
			await shot(page, `${size}-${name}`);
		};
		const menu = async () => { await tab.locator('#menu-trigger').click(); await check('menu', '#menu-dialog'); };

		await tab.locator('#settings-trigger').click();
		await check('settings', '#settings-dialog');
		await tab.keyboard.press('Escape');
		await menu();
		await tab.locator('#history-trigger').click();
		await check('history', '#history-dialog');
		await tab.keyboard.press('Escape');
		await tab.locator('#history-dialog').waitFor({ state: 'detached' });
		await send(tab, 'Why is the sky blue?'); // Start over opens only once something was said
		await waitForReply(tab, { after: 'Why is the sky blue?' });
		await menu();
		await tab.locator('#history-trigger').click();
		await tab.locator('#history-list button').first().waitFor(); // the conversation has its row now
		await check('history-rows', '#history-dialog');
		await tab.keyboard.press('Escape');
		await tab.locator('#history-dialog').waitFor({ state: 'detached' });
		// The logo is the one way to start over since the drawer lost New topic (2027-01-02); it asks only with work unsent.
		await tab.locator('#message').fill('A draft, not sent.');
		await tab.locator('#home-trigger').click();
		await check('start-over', '#start-over-dialog');
		await tab.keyboard.press('Escape');
		await tab.locator('#start-over-dialog').waitFor({ state: 'detached' });
		await tab.locator('#message').fill('');
		// Your maps opens from Home now the drawer has no Map.
		await Promise.all([tab.waitForEvent('domcontentloaded'), tab.locator('#home-trigger').click()]);
		await tab.getByRole('button', { name: /^Your maps/ }).click();
		await check('your-maps', '#maps-dialog');
		await tab.getByRole('button', { name: 'Check Rows and columns' }).click();
		await check('map', '#skill-map-dialog');
		await tab.locator('#skill-map-tools').click();
		await check('manage-map', '#skill-map-dialog');
		await tab.locator('#skill-map-switch').click();
		await tab.locator('#skill-map-switcher [role=status]').waitFor({ state: 'detached' });
		await check('map-switcher', '#skill-map-dialog');
		await tab.locator('#skill-map-all').click();
		await tab.locator('#maps-dialog .maps-book').first().click();
		await check('map-from-cover', '#skill-map-dialog');
		// A room's words link is on its back: the cover opens on the drawing (map page redesign, 2026-12-17).
		await roomBack(tab.locator('#skill-map-dialog'));
		await check('map-room-back', '#skill-map-dialog');
		await tab.locator('#skill-map-words').click();
		await check('your-words', '#journal-dialog');

		const home = await (await newLearner({ viewport })).newTab();
		await seedCleared(state, (await home.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'))).split(':')[0]);
		await home.reload();
		await home.locator('.begin-maps').waitFor();
		await check('home', '.conversation-layout', home);

		record(size, missing);
		const unseen = Object.fromEntries(Object.entries(missing).filter(([, controls]) => controls.length));
		assert.deepEqual(unseen, {}, `${size}: every control shows keyboard focus`);
	}
});
