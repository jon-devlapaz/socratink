#!/usr/bin/env node
// Feature: gold rooms (Jon 2026-12-08, "a gauntlet per room, gold if you pass through all 5", "for all rooms").
// Any named room of any map has a gauntlet once its 1-day check is done (Amendment 3); before that the room says
// when it opens. The model writes each listener when it first asks. Beating all five in one sitting is not gold
// yet. A day later the returner is beaten again and the room turns gold: on the gauntlet's stones, and on the
// map's node and room details. Checked at 390 and 1440, light and dark. Scripted model only: it writes a
// listener naming the room, and every key point is met unless the answer says MISS.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey } from '../learner.mjs';
import { assertAccessible } from '../../../../scripts/browser-accessibility.mjs';

const day = 24 * 3600e3;
const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const joins = drawMap({ goal: 'SQL joins', rooms: [room('rows', 'Rows and columns', 'Read a table'), room('keys', 'Keys', 'Say what a key names'),
	room('match', 'Matching rows', 'Pair rows that share a key'), room('join', 'Join two tables', 'Write a join', true)],
doors: [{ from: 'rows', to: 'keys' }, { from: 'keys', to: 'match' }, { from: 'match', to: 'join' }] });
assert.equal(joins.ok, true, JSON.stringify(joins.problems));

/** A map the tutor drew in another conversation. Rows and columns was answered two days ago and again a day ago
 * (its 1-day check is done); Keys was answered once, today. */
async function seed(state, conversationId) {
	const id = `${conversationId.split(':')[0]}:earlier`;
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try {
		await store.saveMap(id, joins.value, new Date(Date.now() - 3 * day));
		const checks = [];
		for (const [n, roomId, ago] of [[1, 'rows', 2 * day], [2, 'rows', day], [3, 'keys', 3600e3]]) {
			const made = recordCheck({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
				{ map: joins.value, checks, reveals: [], submissionId: `seed-${n}`, callId: `seed-${n}`, turn: n, at: new Date(Date.now() - ago).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(id, made.value);
		}
	} finally {
		await store.close();
	}
}

await journey('gauntlet-gold', async ({ state, newLearner, record, shot: take }) => {
	const shot = async (page, name) => { await page.waitForTimeout(300); await take(page, name); };
	for (const colorScheme of ['light', 'dark']) for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}-${colorScheme}`;
		const learner = await newLearner({ viewport, colorScheme });
		// The learner's own clock, so "a day later" is a real later day to the page (gold needs 12 hours between passes).
		const start = Date.now();
		await learner.context.clock.install({ time: start });
		const tab = await learner.newTab();
		const maps = tab.locator('#maps-dialog');
		const mapPage = tab.locator('#skill-map-dialog');
		const openRoom = async (name) => {
			await tab.locator('#menu-trigger').click();
			await tab.locator('#map-trigger').click();
			const all = tab.locator('#skill-map-dialog #skill-map-all');
			await Promise.race([maps.locator('#maps-page').waitFor(), all.waitFor()]);
			if (await all.isVisible()) await all.click();
			await maps.locator('#maps-list li[data-map$=":earlier"] .maps-book').click();
			await maps.getByRole('button', { name: 'Open map' }).first().click();
			await mapPage.locator('.skill-map-graph').waitFor();
			await mapPage.getByRole('button', { name: new RegExp(`^${name}`, 'u') }).click();
			await mapPage.locator('#skill-map-gauntlet-state').waitFor();
			await tab.waitForTimeout(400);
		};
		const answer = async (text) => {
			await tab.locator('#message').waitFor({ state: 'visible' });
			await tab.locator('#message').fill(text);
			await tab.locator('#message').press('Enter');
		};
		const facts = {};

		await seed(state, await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id')));
		await tab.reload();
		await tab.locator('#message').waitFor();
		await openRoom('Keys');
		facts.notYet = await mapPage.locator('#skill-map-gauntlet-state').innerText();
		facts.notYetLink = await mapPage.locator('#skill-map-gauntlet').count();
		await shot(tab, `${size}-0-room-not-yet`);
		await tab.keyboard.press('Escape');
		await openRoom('Rows and columns');
		facts.before = await mapPage.locator('#skill-map-gauntlet-state').innerText();
		await shot(tab, `${size}-1-room-before`);

		// Day 1: climb all five.
		await mapPage.locator('#skill-map-gauntlet').click();
		await tab.waitForURL(/\/gauntlet(\.html)?\?map=/u);
		facts.header = await tab.locator('#topic').innerText();
		await tab.getByRole('button', { name: 'Begin' }).click();
		await tab.getByText('Listener 1: what is Rows and columns?').waitFor();
		await shot(tab, `${size}-1b-written-question`);
		for (let listener = 0; listener < 5; listener++) {
			await tab.getByText(`Listener ${listener + 1}: what is`).waitFor();
			await answer('A table holds rows of records, and each column is one field of every record.');
			await tab.getByText('The listener follows you.').waitFor();
			await tab.getByRole('button', { name: listener < 4 ? 'Next listener' : 'Finish' }).click();
		}
		await tab.getByText('All five follow you. One returns on a later day for gold.').waitFor();
		facts.sameDayGold = await tab.locator('#stones[data-gold]').count();
		await shot(tab, `${size}-2-five-same-day`);

		// Day 2: the returner, then gold.
		await learner.context.clock.setSystemTime(start + day);
		await tab.reload();
		await tab.getByRole('button', { name: 'Begin' }).click();
		await tab.getByText('A child returns').waitFor();
		facts.sameQuestion = await tab.locator('#question').innerText();
		await answer('Each row is one record; each column names one field.');
		await tab.getByText('The listener follows you.').waitFor();
		await tab.getByRole('button', { name: 'Finish' }).click();
		await tab.getByText('Gold. All five follow you, on more than one day.').waitFor();
		facts.stonesLabel = await tab.locator('#stones').getAttribute('aria-label');
		await shot(tab, `${size}-3-gold-end`);
		await assertAccessible(tab, `${size} gold end`);

		// Back on the map: the room is gold.
		await tab.getByRole('button', { name: 'Back to Socratink' }).click();
		await tab.locator('#message').waitFor();
		await openRoom('Rows and columns');
		facts.after = await mapPage.locator('#skill-map-gauntlet-state').innerText();
		facts.nodeGold = await mapPage.locator('.skill-map-room[data-gold]').count();
		facts.nodeLabel = await mapPage.locator('.skill-map-room[data-gold] .skill-map-node-button').getAttribute('aria-label');
		await shot(tab, `${size}-4-room-gold`);
		await assertAccessible(tab, `${size} gold room`);

		record(size, facts);
		assert.match(facts.notYet, /^Opens after this room’s check on a later day$/u);
		assert.equal(facts.notYetLink, 0, 'no way in before the 1-day check');
		assert.match(facts.before, /^Not started\s*Enter the gauntlet$/u);
		assert.equal(facts.header, 'Rows and columns');
		assert.equal(facts.sameDayGold, 0, 'one sitting is not gold');
		assert.equal(facts.sameQuestion, 'Listener 1: what is Rows and columns?', 'a later run asks the question this browser kept');
		assert.equal(facts.stonesLabel, 'Five listeners, gold');
		assert.match(facts.after, /^Gold in this browser\s*Enter the gauntlet$/u);
		assert.equal(facts.nodeGold, 1, 'only the room that was climbed is gold');
		assert.match(facts.nodeLabel, /^Rows and columns.*, gold$/u);
	}
});
