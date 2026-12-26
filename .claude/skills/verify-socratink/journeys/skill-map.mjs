#!/usr/bin/env node
// Feature: skill-map. Origin: #290 slice 2.
// A conversation with a stored map shows a Map button; the map page shows the goal on top,
// cleared, open, suggested-later and unexplored rooms, help marks and room details. The map and
// checks are seeded straight into the
// run's database, so the page is checked apart from the judge's accuracy.
// Saved maps, slice A: the menu's Map orb, or the map page's "Your maps", lists every map the learner owns and opens any of them.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { drawMap, recordCheck } from '../../../../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../../../../src/server/skill-map-store.ts';
import { journey, roomBack, send, waitForReply } from '../learner.mjs';
import { assertAccessible } from '../../../../scripts/browser-accessibility.mjs';

const room = (id, title, canDo, goal) => ({ id, title, canDo, ...(goal && { goal }) });
const drawn = drawMap({
	goal: 'Recursion',
	rooms: [
		room('functions-return', 'Functions return values', 'Say what a call gives back to its caller'),
		room('call-stack', 'The call stack', 'Show which calls are waiting at any moment'),
		room('base-case', 'Base case', 'Name when a recursion stops'),
		room('recursive-case', 'Recursive case', 'Shrink a problem toward the base case'),
		room('tracing', 'Tracing a recursion', 'Follow each call down to the base case and each return back up'),
		room('lists', 'Recursion on lists', 'Process a list as its head and the rest'),
		room('tree-shapes', 'Tree shapes', 'Describe a tree as a node and its subtrees'),
		room('tree-depth', 'Tree depth', 'Find how deep a tree goes'),
		room('walk-tree', 'Walk a tree recursively', 'Write a function that visits every node of a tree', true),
	],
	doors: [
		{ from: 'functions-return', to: 'base-case' }, { from: 'functions-return', to: 'recursive-case' },
		{ from: 'call-stack', to: 'recursive-case' }, { from: 'base-case', to: 'tracing' },
		{ from: 'base-case', to: 'lists' }, { from: 'recursive-case', to: 'lists' },
		{ from: 'tracing', to: 'tree-shapes' }, { from: 'lists', to: 'tree-depth' },
		{ from: 'tree-shapes', to: 'walk-tree' }, { from: 'tree-depth', to: 'walk-tree' },
	],
});
assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
const map = drawn.value;
const other = drawMap({ goal: 'SQL joins', rooms: [room('rows', 'Rows and columns', 'Read a table'), room('keys', 'Keys', 'Say what a key names'),
	room('match', 'Matching rows', 'Pair rows that share a key'), room('join', 'Join two tables', 'Write a join', true)],
	doors: [{ from: 'rows', to: 'keys' }, { from: 'keys', to: 'match' }, { from: 'match', to: 'join' }] });
assert.equal(other.ok, true, JSON.stringify(other.problems));
// Four counting answers clear a room (one level per check); an aided answer marks help and counts toward 3 only.
// A hint stays help on its room until a question on another room comes between, so call-stack's hint comes first.
const answers = [
	{ roomId: 'call-stack', aided: true },
	...['functions-return', 'base-case'].flatMap((roomId) => [0, 1, 2, 3].map(() => ({ roomId }))),
	...[0, 1, 2, 3].map(() => ({ roomId: 'call-stack' })),
	{ roomId: 'recursive-case', aided: true }, { roomId: 'recursive-case', result: 'partial', unprompted: false },
	{ roomId: 'recursive-case', result: 'wrong', dontKnow: true, unprompted: false }, { roomId: 'recursive-case' },
];

async function seed(state, conversationId, seeded = map, seededAnswers = answers, at = new Date()) {
	const store = createSqliteSkillMapStore(join(state.appDir, '.cache/socratink/local.db'));
	try {
		await store.saveMap(conversationId, seeded, at);
		const checks = [];
		for (const [turn, fields] of seededAnswers.entries()) {
			const made = recordCheck({ kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
				{ map: seeded, checks, reveals: [], submissionId: `seed-${turn}`, callId: `seed-${turn}`, turn: 100 + turn,
				// Twelve hours apart, so rooms can clear: clearing needs right answers on separate days.
				at: new Date(Date.now() - (seededAnswers.length - turn) * 12 * 60 * 60 * 1000).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			checks.push(made.value);
			await store.recordCheck(conversationId, made.value);
		}
	} finally {
		await store.close();
	}
}

await journey('skill-map', async ({ state, newLearner, record, shot }) => {
	for (const viewport of [{ width: 1440, height: 1080 }, { width: 390, height: 844 }]) {
		const size = `${viewport.width}x${viewport.height}`;
		const learner = await newLearner({ viewport });
		const tab = await learner.newTab();
		// Not a library topic: a typed library topic starts on its library map at once (curated-start.ts).
		await send(tab, 'Teach me how tree walks work');
		await waitForReply(tab);
		const ring = tab.locator('#menu-trigger[data-new-map]');
		const openMap = async () => {
			await tab.locator('#menu-trigger').click();
			await tab.locator('#map-trigger').click();
		};
		await tab.locator('#menu-trigger').click();
		await tab.locator('#menu-dialog').waitFor();
		const beforeMap = await ring.count() + await tab.locator('.map-rail, .map-strip').count();
		await tab.keyboard.press('Escape');
		await tab.locator('#menu-dialog').waitFor({ state: 'detached' });
		const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		const maps = tab.locator('#maps-dialog');
		// One Map orb: with no map here it opens every map; with one, the map page links to every map.
		const openYourMaps = async () => {
			await tab.locator('#menu-trigger').click();
			await tab.locator('#map-trigger').click();
			await tab.locator('#maps-dialog, #skill-map-dialog').first().waitFor();
			if (await tab.locator('#skill-map-dialog').count()) {
				await tab.locator('#skill-map-switch').click();
				await tab.locator('#skill-map-all').click();
			}
			await maps.locator('#maps-list, #maps-empty').first().waitFor();
			await tab.waitForTimeout(400);
		};
		await openYourMaps();
		const emptyMaps = await maps.locator('#maps-empty').textContent();
		await shot(tab, `${size}-0-maps-empty`);
		await tab.keyboard.press('Escape');
		await maps.waitFor({ state: 'detached' });
		await seed(state, conversationId);
		// A map drawn two days ago in another conversation of the same learner.
		await seed(state, `${conversationId.split(':')[0]}:earlier`, other.value, [], new Date(Date.now() - 2 * 86_400_000));
		await tab.reload();
		// No Map button in the header: a new map puts an ink dot on the menu's button and marks the menu's Map orb.
		await ring.waitFor();
		// The map is also in view beside the conversation (map-rail journey); no ready line under the reply.
		const readyLine = await tab.locator('#map-ready').count();
		const headerButtons = await tab.locator('.app-header-row button:not(#settings-trigger)').count();
		await tab.waitForTimeout(500); // the ring settles in over 240ms
		await shot(tab, `${size}-1-chat`);
		await tab.locator('#menu-trigger').click();
		await tab.locator('#map-trigger[data-new-map]').waitFor();
		await tab.waitForTimeout(400);
		await shot(tab, `${size}-1b-menu`);
		// On a phone, open it from the strip under the header; on desktop, from the menu.
		if (size === '390x844') {
			await tab.keyboard.press('Escape');
			await tab.locator('#menu-dialog').waitFor({ state: 'detached' });
			await tab.locator('.map-strip').click();
		} else await tab.locator('#map-trigger').click();
		const dialog = tab.locator('#skill-map-dialog');
		await dialog.locator('.skill-map-graph').waitFor();
		await tab.waitForTimeout(400); // the dialog fades in over 200ms
		const summary = await dialog.locator('#skill-map-summary').textContent();
		const named = await dialog.locator('.skill-map-node-button').evaluateAll((buttons) => buttons.map((b) => b.getAttribute('aria-label')));
		const unexplored = await dialog.locator('[role="img"][aria-label="Unexplored room"]').count();
		const pageText = await dialog.textContent();
		const title = await dialog.locator('h2').first().textContent();
		const checkedRooms = await dialog.locator('.skill-map-graph [data-checked]').count();
		const unchecked = await dialog.getByRole('button', { name: /^Tracing a recursion/ }).getAttribute('aria-label');
		const key = await dialog.locator('.skill-map-bar').textContent();
		await shot(tab, `${size}-2-map`);
		await assertAccessible(tab, `${size} map`);
		// The room's facts are on its back: a tapped room turns the card over (map page redesign, 2026-12-17).
		await roomBack(dialog);
		const details = await dialog.locator('.skill-map-details').textContent();
		const marks = await dialog.locator('.skill-map-marks').count();
		await shot(tab, `${size}-2b-room-back`);
		await assertAccessible(tab, `${size} room back`);

		await roomBack(dialog, 'Recursion on lists');
		const laterDetails = await dialog.locator('.skill-map-details').textContent();
		const laterState = await dialog.locator('.skill-map-card .skill-map-kicker').textContent();
		const laterKey = await dialog.locator('.skill-map-bar').textContent();
		await shot(tab, `${size}-3-later-room`);
		await assertAccessible(tab, `${size} later room`);

		// Escape puts the room's sheet back first, and a second Escape closes the page.
		await tab.keyboard.press('Escape');
		await dialog.locator('.skill-map-sheet').waitFor({ state: 'detached' });
		await tab.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		const focusBack = await tab.evaluate(() => document.activeElement?.id);
		const ringAfterOpen = await ring.count();
		await tab.reload();
		await tab.locator('#message').waitFor();
		await tab.waitForTimeout(1500);
		const ringAfterReload = await ring.count();

		// Practice in a new conversation (saved maps, slice B): a new conversation on the same map, opener in the composer.
		await openMap();
		await roomBack(dialog, 'Recursion on lists');
		await Promise.all([tab.waitForNavigation(), dialog.getByRole('button', { name: 'Study this room' }).click()]);
		// The map is the one the learner just opened: its strip or rail comes, with no "Your map is ready" again
		// (it was kept by conversation, so every new room and check on a known map announced it; learner audit, 2026-12-14).
		await tab.locator('.map-rail:visible, .map-strip:visible').first().waitFor();
		await tab.waitForTimeout(1500);
		const ringOnPractice = await ring.count() + await tab.locator('.map-rail-ready:visible, .map-strip-ready:visible').count();
		const practiceId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
		const opener = await tab.locator('#message').inputValue();
		// A drafted room has no authored opening: the room stays on screen and Home stays away (2026-12-14).
		await tab.locator('.room-opening-room').waitFor();
		const practiceRoom = await tab.locator('.room-opening-room').textContent();
		const practiceOnHome = await tab.evaluate(() => document.body.classList.contains('conversation-empty'));
		await shot(tab, `${size}-4-practice-chat`);
		await openMap();
		await dialog.locator('.skill-map-graph').waitFor();
		await tab.waitForTimeout(400);
		const practiceSummary = await dialog.locator('#skill-map-summary').textContent();
		await shot(tab, `${size}-5-practice-map`);
		await tab.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });

		// Your maps: both maps, latest activity first; a row opens that map, even one this conversation did not draw.
		await openYourMaps();
		const rows = await maps.locator('#maps-list li').evaluateAll((items) => items.map((item) =>
			[item.querySelector('.maps-title').textContent, item.querySelector('.maps-progress').textContent]));
		await shot(tab, `${size}-6-your-maps`);
		await assertAccessible(tab, `${size} your maps`);
		// A cover opens the map page itself (map consolidation, 2026-12-11).
		await maps.getByRole('button', { name: /^Join two tables/ }).click();
		await dialog.locator('.skill-map-graph').waitFor();
		await tab.waitForTimeout(400);
		const listedTitle = await dialog.locator('h2').first().textContent();
		const listedSummary = await dialog.locator('#skill-map-summary').textContent();
		await shot(tab, `${size}-7-listed-map`);
		await tab.keyboard.press('Escape');
		await dialog.waitFor({ state: 'detached' });
		await openMap();
		await dialog.locator('.skill-map-graph').waitFor();
		const ownTitle = await dialog.locator('h2').first().textContent();
		await tab.keyboard.press('Escape');

		record(size, { ringOnPractice, marks, readyLine, headerButtons, ringAfterOpen, ringAfterReload, emptyMaps, rows, listedTitle, listedSummary, ownTitle, beforeMap, title, checkedRooms, summary, named, unchecked, unexplored, details, laterDetails, focusBack,
			practiceId, opener, practiceRoom, practiceOnHome, practiceSummary });
		assert.equal(emptyMaps, 'No maps yet. Add one from the library, or ask Socratink about any topic.');
		assert.deepEqual(rows, [['Walk a tree recursively', '3 of 9 cleared'], ['Join two tables', '4 rooms']],
			'one row per map, the practice conversation adds none, latest activity first');
		assert.equal(listedTitle, 'Join two tables', 'a row opens its own map');
		assert.match(listedSummary, /^Start with [^.]+\.$/, 'a map with no answers names where to start, not "0 of 4"');
		assert.equal(ownTitle, 'Walk a tree recursively', 'afterwards Map shows this conversation\'s map again');
		assert.notEqual(practiceId, conversationId, 'a new conversation');
		assert.equal(opener, 'I want to practice "Recursion on lists" from my map for Walk a tree recursively. By the end I want to process a list as its head and the rest.');
		assert.equal(practiceRoom, 'Recursion on lists', 'the practised room shows, not Home');
		assert.equal(practiceOnHome, false, 'Practice never lands on Home');
		assert.equal(ringOnPractice, 0, 'a map already opened is not announced as ready again in a new room');
		// Practice opens the room it names: the same map, with the practised room in play until the learner answers (#518).
		assert.equal(practiceSummary, 'Working on Recursion on lists. 3 of 9 rooms cleared.', 'the new conversation shows the same map, in the room it practises');
		assert.equal(beforeMap, 0, 'no ring, rail or strip before a map exists');
		assert.equal(headerButtons, 2, 'besides Settings (#344), the header holds only the wordmark (Home) and the menu: no Map button');
		assert.equal(readyLine, 0, 'the map beside the conversation replaced the ready line');
		assert.equal(ringAfterOpen, 0, 'opening the map clears the ring');
		assert.equal(ringAfterReload, 0, 'and they stay cleared after a reload');
		assert.equal(summary, 'Working on Recursive case. 3 of 9 rooms cleared.', 'the room in play first, then the count');
		assert.equal(title, 'Walk a tree recursively', 'the goal room\'s short name, not the goal sentence');
		assert.equal(checkedRooms, 1, 'only the answered, uncleared room is drawn as checked');
		assert.equal(named[0], 'Walk a tree recursively, goal, unexplored, no answers here yet', 'the goal is first and named');
		assert.ok(named.includes('Recursive case, you are here, open door, 4 answers: 1 on your own, 1 partly there, 1 with help, 1 not there yet'),
			named.join(' | '));
		assert.ok(named.includes('The call stack, cleared, 5 answers: 4 on your own, 1 with help'), named.join(' | '));
		assert.equal(unchecked, 'Tracing a recursion, open door, no answers here yet', 'a room with no answer shows no marks');
		assert.ok(!/level/iu.test(pageText), 'no levels on the page until the grader is proven');
		assert.ok(!pageText.includes('Socratink’s plan'), 'no note under the drawing (map page redesign, 2026-12-17)');
		assert.equal(unexplored, 1, 'one room is past the frontier');
		assert.ok(!pageText.includes('Tree depth'), 'the unexplored room keeps its name hidden');
		// Over the drawing the room's key is pinned at the foot of the screen, naming the room it opens (map cards build,
		// 2026-12-14). The room's back opens on its name, then what is left, its answers and its help, one line each.
		// Its check is still to come, so the key says practice and the check's own time stands by it (onboarding, 2026-12-18).
		assert.match(key, /^Recursive case · You are herePractice nowCheck from memory (today|tomorrow) at \d{1,2}(?::\d{2})?\s[AP]M\. Practice won't move your check or change your progress\.( Practicing now can make that check count as with help\.)?$/u);
		assert.match(details, /^Recursive case.*Answers: 1 on your own, 1 partly there, 1 with help, 1 not there yet/);
		// The latest answer in this room was on the learner's own, so the help line no longer stands. The count above keeps the help.
		assert.doesNotMatch(details, /You had help here/);
		assert.equal(marks, 0, 'no row of answer marks: the answers line says them');
		assert.match(laterDetails, /Comes after Recursive case\./);
		assert.equal(laterState, 'Suggested later');
		assert.equal(laterKey, 'Study this room', 'on the room\'s back the key needs no name: the card gives it');
		assert.equal(focusBack, 'menu-trigger', 'closing the map returns focus to the menu button, where it opened');
	}
});
