#!/usr/bin/env node
// Feature: learning-loop. Origin: Jon 2026-12-15, pilot held "until our learning loop e2e is flawless"; the bar is the
// whole loop start to finish, 10 runs in a row with zero failures (scripts/learning-loop.mjs repeats this file).
// One new learner on a library map (the pilot map, Base rates, unless LOOP_MAP names another), acting only through the page:
//   day 1: Home, the library card, placement (right, wrong, "I don't know yet"), the result, the first room's lesson and
//   written question, every written question in order until the room says it is done (PR 532), the map page's marks,
//   answers, "with help" verdict and next check, Your words and Your maps agreeing with the map page.
//   Failure paths on the way: a grade call that fails once (retried), a grade that fails twice (caught up on the next
//   answer, PR 531), a send lost to a dropped network and recovered with Reconnect, and a reload while a reply streams.
//   day 2: the learner's stored answers move two days back (the scheduler reads only stored answer times, so this is
//   two days passing, without waiting). Home leads with the due room, its check is answered from memory, and the map,
//   Your words and Your maps count it "on your own" with a later next check.
// The scripted model grades (fake-model.mjs), so this proves the app, engine, stream and browser, not the tutor's
// wording or the grader's judgment.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { holdStream, journey, roomBack, roomState, waitForReply } from '../learner.mjs';

// The loop runs on one library map, named by LOOP_MAP (default: the pilot map). Per map: the words on its Home card, a
// right first placement answer (the scripted grader grades by length), and answers for the room placement leaves the
// learner in, which is the map's second room. Room names and the lesson come from the map's file.
const maps = {
	'base-rates': {
		card: /positive test/,
		placed: 'The base rate is 1 in 200, or 0.5 percent: how common the condition is before any test is run.',
		answers: [
			'A 90% hit rate flags 90 percent of the sick, so 45 of 50 sick people; a 10% false-alarm rate flags 20 of 200 healthy people.',
			'The hit rate is the share of sick people the test catches; the false-alarm rate is the share of healthy people it wrongly flags.',
		],
		due: 'I would ask for the hit rate and the false-alarm rate. One figure is not enough, since a test can catch most real cases and still flag many healthy people.',
	},
	'language-models': {
		card: /chatbot doing/,
		placed: 'It makes a token for The, a token for cat, a token for sat, and the full stop is one more token of its own.',
		answers: [
			'The other tokens share the 10 percent that is left, because the odds over every possible next token add up to 100 percent.',
			'The text that comes before the token decides its odds, so the same token gets different odds after a different text.',
		],
		due: 'It gives back odds for the next token given the text so far. It does not look up a stored sentence and return it.',
	},
};
const mapId = process.env.LOOP_MAP || 'base-rates';
const plan = maps[mapId];
if (!plan) throw new Error(`learning-loop knows no map "${mapId}". Known: ${Object.keys(maps).join(', ')}.`);
const curated = JSON.parse(readFileSync(new URL(`../../../../src/learning/curated-maps/${mapId}.json`, import.meta.url), 'utf8'));
const [solid, room, third] = curated.map.rooms;
// The subject as Home's pile tab prints it: the broad field only, in sentence case (curated-maps.ts fieldName).
const field = curated.field.replace(/\s*\(.*$/u, '').replace(/^\p{Ll}/u, (first) => first.toUpperCase());
const { lesson, checks } = curated.rooms.find((entry) => entry.room === room.id);
const written = checks.map((check) => check.prompt);
const escaped = (words) => words.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const squash = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
const round = Number(process.env.LOOP_ROUND ?? 0);
const viewport = round % 2 ? { width: 390, height: 844 } : { width: 1440, height: 1000 };

/** Two days pass for the scheduler: every stored answer of this learner moves back by `days`. */
function passDays(appDir, owner, days) {
	const db = new DatabaseSync(join(appDir, '.cache/socratink/local.db'));
	try {
		const rows = db.prepare('SELECT seq, at, check_json FROM socratink_checks WHERE owner_user_id = ?').all(owner);
		const update = db.prepare('UPDATE socratink_checks SET at = ?, check_json = ? WHERE seq = ?');
		for (const row of rows) {
			const at = new Date(Date.parse(row.at) - days * 86_400_000).toISOString();
			update.run(at, JSON.stringify({ ...JSON.parse(row.check_json), at }), row.seq);
		}
		return rows.length;
	} finally { db.close(); }
}

await journey('learning-loop', async ({ state, learner, model, network, record, shot }) => {
	if (!model) throw new Error('learning-loop needs the scripted provider.');
	const tab = await learner.newTab();
	const serverErrors = [];
	tab.on('response', (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
	const text = async (locator) => squash(await locator.innerText());
	const lastReply = () => tab.locator('#active-turn .turn.assistant').last();
	const sendKey = () => tab.getByRole('button', { name: 'Send message', exact: true });
	const answer = async (words) => { await tab.locator('#message').fill(words); await sendKey().click(); return waitForReply(tab, { after: words }); };
	const openMenu = async () => {
		// Touch-width layouts hide the menu key behind the pull-down handle; a script presses the hidden key.
		const trigger = tab.locator('#menu-trigger');
		if (await trigger.isVisible() && (await trigger.boundingBox()).width > 8) await trigger.click();
		else await trigger.evaluate((node) => node.click());
		await tab.locator('#menu-dialog').waitFor();
	};
	const dialog = tab.locator('#skill-map-dialog');
	const roomDetails = async () => {
		await dialog.locator('.skill-map-graph').waitFor();
		await roomBack(dialog, room.title);
		await tab.waitForTimeout(300);
		// A room with no answer of its own yet shows no Answers or Next check row.
		const row = async (id) => { const found = dialog.locator(id); return await found.count() ? squash(await found.textContent()) : null; };
		return { state: squash(await roomState(dialog)), answers: await row('#skill-map-answers'), next: await row('#skill-map-next-check') };
	};
	/** The map page from the room's strip or rail, read until `ready` holds: a grade is stored after its reply ends. */
	const mapUntil = async (ready, label) => {
		let seen;
		for (let attempt = 0; attempt < 30; attempt += 1) {
			await tab.locator('.map-strip:visible, .map-rail:visible').first().click();
			seen = await roomDetails();
			if (ready(seen)) return seen;
			await tab.keyboard.press('Escape');
			await tab.waitForTimeout(500);
		}
		throw new Error(`${label}: the map page never showed it. Last seen: ${JSON.stringify(seen)}`);
	};
	const yourWords = async () => {
		// Your words sits with the map's tools, behind the head's Manage map key (map page redesign, 2026-12-17).
		if (await dialog.locator('#skill-map-tools').getAttribute('aria-expanded') !== 'true') await dialog.locator('#skill-map-tools').click();
		await dialog.locator('#skill-map-journal').click();
		const journal = tab.locator('#journal-dialog');
		await journal.waitFor();
		await tab.waitForTimeout(400);
		const words = await text(journal);
		await tab.keyboard.press('Escape');
		await journal.waitFor({ state: 'hidden' });
		return words;
	};
	const yourMaps = async () => {
		if (!await dialog.isVisible()) await tab.locator('.map-strip:visible, .map-rail:visible').first().click();
		await dialog.locator('#skill-map-switch').click();
		await tab.getByRole('button', { name: 'Your maps' }).click();
		const page = tab.locator('#maps-page');
		await page.waitFor();
		await tab.waitForTimeout(400);
		const shelf = await text(page.locator('.maps-card, article, li', { hasText: curated.topic.split(' ').slice(0, 2).join(' ') }).first());
		await tab.keyboard.press('Escape');
		return shelf;
	};
	const startCalls = await model.calls();
	const { answers } = plan;

	// Day 1. Home, the pilot map's library card, its preview.
	const card = tab.locator('.discovery-card:visible', { hasText: plan.card });
	// A new guest lands on Begin: its "See all" opens the library cards.
	await tab.getByRole('button', { name: 'See all' }).click();
	await tab.locator('.discovery-card:visible').first().waitFor();
	// Home shows one pile for each subject. A map that is not its pile's top card is reached through the pile.
	const pile = tab.locator('.discovery-cards > li:visible', { has: tab.locator('.discovery-tab', { hasText: field }) }).locator('.discovery-card');
	// On a phone the cards are a deck: let each one finish sliding in before reading which is on top.
	const deal = async (wanted) => {
		for (let i = 0; i < 10 && await wanted.count() === 0; i += 1) {
			await tab.getByRole('button', { name: 'Next card' }).click();
			await tab.waitForTimeout(600);
		}
	};
	await deal(pile);
	if (await card.count() === 0) {
		await pile.click();
		await tab.getByRole('button', { name: 'All subjects' }).waitFor();
		await deal(card);
	}
	await card.click();
	await tab.getByRole('button', { name: 'Find where I stand' }).click();

	// Placement: right, wrong, "I don't know yet". The scripted grader grades by length.
	const placement = [plan.placed, 'maybe the 90', null];
	for (const words of placement) {
		await tab.locator('.discovery-question:not([data-checking])').waitFor();
		if (words === null) { await tab.getByRole('button', { name: 'I don’t know yet' }).click(); continue; }
		await tab.locator('#discovery-answer').fill(words);
		await tab.getByRole('button', { name: 'Send answer' }).click();
	}
	const begin = tab.getByRole('button', { name: `Start with ${room.title}` });
	await begin.waitFor();
	const result = await text(tab.locator('.discovery'));
	await shot(tab, `r${round}-1-result`);
	record('result', result.slice(0, 200));
	assert.ok(result.includes(`${solid.title} looks solid. ${room.title} is new to you.`), `placement reads right, wrong and new: ${result}`);

	// The room opens on its lesson, then its first unspent written question (placement spent the first).
	await begin.click();
	await tab.locator('#room-opening-question').waitFor();
	const opening = await text(tab.locator('#active-turn'));
	assert.ok(opening.includes(squash(written[1])), 'the room opens on its next written question');
	assert.ok(opening.includes(squash(lesson).slice(0, 40)), 'a room new to the learner opens on its lesson');
	await shot(tab, `r${round}-2-opening`);

	// Written question 1: both grade calls fail, and the network drops as the learner sends.
	await model.failGrades(2);
	network.drop();
	await tab.locator('#message').fill(answers[0]);
	await sendKey().click();
	const reconnect = tab.getByRole('button', { name: 'Reconnect' });
	await reconnect.waitFor({ timeout: 30_000 });
	await shot(tab, `r${round}-3-lost-send`);
	network.restore();
	await reconnect.click();
	// Words that never arrived go back to the composer; the learner sends them again. Words that did arrive show their reply.
	await tab.waitForFunction(() => document.querySelector('#message')?.value || document.querySelector('#active-turn .turn.assistant:last-child'));
	const resent = (await tab.locator('#message').inputValue()) === answers[0];
	if (resent) await sendKey().click();
	const reply1 = squash(await waitForReply(tab, { after: answers[0] }));
	record('lostSend', { resent });
	assert.ok(reply1.includes(squash(written[2])), `after Reconnect the reply ends on the room's next written question: ${reply1}`);

	// Written question 2, the last of the sitting (the room's last question is held back for a later day): its grade call
	// fails once and the judge makes it again, and the page reloads while the reply streams. The ungraded answer before it is caught up.
	// Grading runs after the reply, so wait until both scripted failures of answer 1 are spent: the next failure is then
	// answer 2's own, not a third one for answer 1 (CI run 50320076279, when failGrades still set the count).
	for (let wait = 0; (await model.calls()).failedGrades - startCalls.failedGrades < 2; wait += 1) {
		assert.ok(wait < 150, 'both grade calls for the first answer failed as scripted');
		await tab.waitForTimeout(200);
	}
	const callsBefore = (await model.calls()).calls;
	await model.failGrades(1);
	await holdStream(tab, model, async () => {
		await tab.locator('#message').fill(answers[1]);
		await sendKey().click();
	});
	await tab.reload();
	await tab.locator('#message').waitFor();
	await model.release();
	const reply2 = squash(await waitForReply(tab, { after: answers[1] }));
	assert.match(reply2, /That was the last written question/, `the sitting ends when its written questions run out: ${reply2}`);
	assert.ok(!squash(await tab.locator('.active-scroll').textContent()).includes(squash(written[3])), 'the held-back question is never shown in the sitting');
	// Earlier steps fold away above the active turn; their text is still on the page.
	const transcript = squash(await tab.locator('.active-scroll').textContent());
	for (const words of answers) assert.equal(transcript.split(words).length - 1, 1, `each answer shows once: ${words.slice(0, 30)}`);
	await shot(tab, `r${round}-4-room-done`);

	// The map: two answers with help (the lesson came first), none lost or counted twice, next check tomorrow.
	const day1 = await mapUntil((seen) => /^2 with help/.test(seen.answers ?? ''), 'every room answer reaches the map');
	record('day1', day1);
	assert.equal(day1.state, 'You are here');
	assert.match(day1.answers, /^2 with help/, 'help in the room counts as help');
	assert.doesNotMatch(day1.answers, /on your own/, 'nothing in a taught room counts as on your own on day 1');
	assert.match(day1.next, /, without help$/);
	assert.notEqual(day1.next, 'Now, without help', 'the room is not due on the day it was taught');
	const calls = await model.calls();
	record('modelCalls', { calls: calls.calls - startCalls.calls, grades: calls.grades - startCalls.grades, failedGrades: calls.failedGrades - startCalls.failedGrades, afterReload: calls.calls - callsBefore });
	assert.equal(calls.failedGrades - startCalls.failedGrades, 3, 'three grade calls failed as scripted');
	await shot(tab, `r${round}-5-map-day1`);
	const words1 = await yourWords();
	for (const words of answers) assert.equal(words1.split(words).length - 1, 1, `Your words keeps each answer once: ${words.slice(0, 30)}`);
	const shelf1 = await yourMaps();
	record('day1Views', { words: words1.slice(0, 300), shelf: shelf1 });
	assert.ok(shelf1.includes(room.title), 'Your maps names the room the map page says you are in');

	// Two days pass.
	const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
	const moved = passDays(state.appDir, conversationId.split(':')[0], 2);
	record('movedAnswers', moved);
	assert.ok(moved >= 4, `placement and room answers moved back (${moved})`);

	// Day 2. Home leads with the due room; its check is answered from memory.
	await tab.reload();
	await tab.locator('#message').waitFor();
	await openMenu();
	await tab.getByRole('button', { name: 'New topic' }).click();
	const confirm = tab.getByRole('button', { name: 'Start new topic' });
	await tab.waitForTimeout(400);
	if (await confirm.count() && await confirm.first().isVisible()) await confirm.first().click();
	const ready = tab.locator('.home-desk-card').first();
	await ready.waitFor();
	const readyText = await text(ready);
	await shot(tab, `r${round}-6-home-due`);
	record('home', readyText);
	assert.ok(readyText.includes(room.title), 'Home leads with the due room');
	assert.ok(readyText.includes(squash(written[3])), `Home asks the written question held back for this day: ${readyText}`);
	await ready.locator('.ink-key').first().click();
	await tab.locator('.room-opening-question, #room-opening-question').first().waitFor();
	assert.ok((await text(tab.locator('#active-turn'))).includes(squash(written[3])), 'the check opens on the same held-back question');
	const { due } = plan;
	await answer(due);
	const day2 = await mapUntil((seen) => /on your own/.test(seen.answers ?? ''), 'the due check reaches the map');
	record('day2', day2);
	assert.match(day2.answers, /^1 on your own/, 'an unaided due check counts on your own');
	assert.match(day2.answers, /2 with help/, 'day 1 stays as it was');
	assert.notEqual(day2.state, 'Ready to check', 'an answered check is no longer due');
	assert.match(day2.next, /, without help$/);
	assert.notEqual(day2.next, 'Now, without help');
	await shot(tab, `r${round}-7-map-day2`);
	const words2 = await yourWords();
	assert.equal(words2.split(due).length - 1, 1, 'Your words keeps the due answer once');
	const count = (words, label) => words.split(label).length - 1;
	assert.deepEqual({ own: count(words2, 'On your own.'), helped: count(words2, 'With help.') }, { own: 1, helped: 2 },
		'Your words gives each answer the verdict the map counts');
	const shelf2 = await yourMaps();
	record('day2Views', { words: words2, shelf: shelf2 });
	assert.ok(shelf2.includes(room.title) || shelf2.includes(third.title), 'Your maps names a room of this map');
	assert.deepEqual(serverErrors, [], 'no server errors on the way');
}, { viewport });
