#!/usr/bin/env node
// Feature: share a cleared room (2026-12-08, Jon: "share on LinkedIn or X when a person clears a room").
// A map with one cleared room (four own answers, the last a day and a half after the first) and one open
// room is seeded. The learner opens the cleared room's words: a share field holds their latest own answer,
// they edit it, and Post on X opens X with exactly their edited text. An open room shows its one answer in place
// on the map (one map page, 2026-12-11) and offers no share; Your words at the map's foot opens every room.
// Checked at 390, light (one pass since 2026-12-17). The share links leave the app, so the run blocks them and reads
// the address the browser asked for.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { controlsWithoutFocusCue, journey, send, waitForReply } from '../learner.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const joins = drawMap({ goal: 'SQL joins', rooms: [room('rows', 'Rows and columns', 'Read a table'), room('keys', 'Keys', 'Say what a key names'),
	room('match', 'Matching rows', 'Pair rows that share a key'), room('join', 'Join two tables', 'Write a join', true)],
doors: [{ from: 'rows', to: 'keys' }, { from: 'keys', to: 'match' }, { from: 'match', to: 'join' }] });
assert.equal(joins.ok, true, JSON.stringify(joins.problems));

const answers = [
	{ words: 'A table is rows of things and columns of facts about them.', roomId: 'rows', hours: 40 },
	{ words: 'Each row is one thing, each column one kind of fact.', roomId: 'rows', hours: 39 },
	{ words: 'A cell is where one row meets one column.', roomId: 'rows', hours: 38 },
	{ words: 'A row is one record; its columns say what we know about it.', roomId: 'rows', hours: 2 },
	{ words: 'A key is the column that names each row.', roomId: 'keys', hours: 1 },
];
const hoursAgo = (h) => new Date(Date.now() - h * 3600_000).toISOString();

await journey('share-room', async ({ state, newLearner, record, shot }) => {
	// One phone pass (2026-12-17, CI trim): no check here branches on size or colour scheme, and this journey runs no
	// contrast check, so the other three passes only added screenshots.
	for (const viewport of [{ width: 390, height: 844 }]) {
		for (const colorScheme of ['light']) {
			const size = `${viewport.width}x${viewport.height}-${colorScheme}`;
			const learner = await newLearner({ viewport, colorScheme });
			const asked = [];
			learner.context.on('request', (request) => asked.push(request.url()));
			const tab = await learner.newTab();
			for (const { words } of answers) {
				await send(tab, words);
				await waitForReply(tab, { after: words });
			}
			// Seeding only: the map and its checks go straight into the run's database, keyed to the
			// submissions the learner just made (read from the journal's unjudged turns).
			const id = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
			const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
			await store.saveMap(id, joins.value, new Date(Date.now() - 3 * 86_400_000));
			const said = await tab.evaluate(async (conversation) => {
				const response = await fetch(`/api/agents/chat/${encodeURIComponent(conversation)}/journal`);
				return (await response.json()).journal.other;
			}, id).catch(() => undefined);
			assert.ok(Array.isArray(said), 'the journal lists the learner\'s turns before any check');
			const checks = [];
			for (const [turn, { words, roomId, hours }] of answers.entries()) {
				const submissionId = said.find((each) => each.words === words)?.submissionId;
				assert.ok(submissionId, `submission for "${words}"`);
				const made = recordCheck({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
					{ map: joins.value, checks, reveals: [], submissionId, callId: `c${turn}`, turn: 100 + turn, at: hoursAgo(hours) });
				assert.equal(made.ok, true, JSON.stringify(made.problems));
				checks.push(made.value);
				await store.recordCheck(id, made.value);
			}
			await store.close();

			await tab.reload();
			const openMap = () => tab.locator('.map-rail:visible, .map-strip:visible').first().click();
			await openMap();
			const map = tab.locator('#skill-map-dialog');
			await map.getByRole('button', { name: /^Rows and columns/u }).click();
			const words = map.locator('#skill-map-words');
			await words.scrollIntoViewIfNeeded();
			const wordsLabel = (await words.textContent()).trim();
			await shot(tab, `${size}-1-cleared-room`);
			await words.click();
			const journal = tab.locator('#journal-dialog');
			const field = journal.locator('#journal-share-text');
			await field.waitFor();
			await tab.waitForTimeout(400);
			await journal.locator('.journal-share').scrollIntoViewIfNeeded();
			await shot(tab, `${size}-2-share`);
			const draft = await field.inputValue();
			const noFocusCue = await controlsWithoutFocusCue(tab, '.journal-share');

			const edited = 'Rows and columns, in my own words:\n\nA row is one record. Its columns are what we know about it.';
			await field.fill(edited);
			const href = await journal.locator('#journal-share-x').getAttribute('href');
			const popup = learner.context.waitForEvent('page');
			await journal.locator('#journal-share-x').click();
			await (await popup).close();
			const opened = asked.find((url) => url.startsWith('https://x.com/intent/post'));

			await field.fill('x'.repeat(300));
			const long = await journal.locator('#journal-share-long').textContent();
			await shot(tab, `${size}-3-too-long-for-x`);

			// Second view: the open room shows its one answer on the map itself, with no share and no second page.
			await tab.keyboard.press('Escape');
			await journal.waitFor({ state: 'detached' });
			await openMap();
			await map.getByRole('button', { name: /^Keys/u }).click();
			const inPlace = map.locator('#skill-map-said');
			await inPlace.waitFor();
			const openSaid = (await inPlace.locator('blockquote').allTextContents()).map((text) => text.trim());
			const openWords = await map.locator('#skill-map-words').count();
			await inPlace.scrollIntoViewIfNeeded();
			await shot(tab, `${size}-4-open-room-words-in-place`);
			const mapNoFocusCue = await controlsWithoutFocusCue(tab, '#skill-map-dialog');
			// Every room's words sit with the map's tools, behind the head's Manage map key (map page redesign, 2026-12-17).
			await map.locator('#skill-map-tools').click();
			await map.locator('#skill-map-journal').click();
			await journal.locator('.journal-entry').first().waitFor();
			const openShare = await journal.locator('.journal-share').count();
			const allRooms = await journal.locator('.journal-room > h3').allTextContents();

			record(size, { noFocusCue, wordsLabel, draft, href, opened, long, openSaid, openWords, mapNoFocusCue, openShare, allRooms });
			assert.deepEqual(noFocusCue, [], 'every share control shows keyboard focus');
			assert.equal(wordsLabel, 'Your words and share');
			assert.equal(draft, 'Rows and columns, in my own words:\n\nA row is one record; its columns say what we know about it.');
			assert.equal(opened, `https://x.com/intent/post?text=${encodeURIComponent(edited)}`, 'X opens with the edited words, nothing added');
			assert.match(long, /300 of 280/u);
			assert.deepEqual(openSaid, ['A key is the column that names each row.'], 'the open room shows its answer in place');
			assert.equal(openWords, 0, 'one answer already shows, so the room offers no second page');
			assert.deepEqual(mapNoFocusCue, [], 'every map control shows keyboard focus');
			assert.equal(openShare, 0, 'every room\'s words offer no share; sharing starts from a cleared room');
			assert.deepEqual(allRooms, ['Rows and columns', 'Keys'], 'Your words opens every room');
		}
	}
});
