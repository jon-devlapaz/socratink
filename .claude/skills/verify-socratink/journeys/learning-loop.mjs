#!/usr/bin/env node
// Feature: learning-loop. The whole loop on a learner's own page, start to finish, acting only through the page
// (Jon, 2026-12-31: every learner brings a page or a goal; the library this journey used to start from is gone).
//   day 1: words of their own go in the tray and offer a goal; the goal goes with the page; two tries, then the written
//   question on that goal; its answer ends the sitting; Keep puts it on their map.
//   Failure paths on the way: a send lost to a dropped network and recovered with Reconnect, a grade call that fails once
//   and is made again, and a reload while a reply streams.
//   day 2: every stored time moves two days back, as if two days had passed. Home leads with the check, it opens on the
//   question alone, and the map and Your words count the answer.
// The scripted model writes the goal and grades (fake-model.mjs), so this proves the app, engine, stream and browser, not the
// tutor's wording or the grader's judgment.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { holdStream, journey, waitForReply } from '../learner.mjs';

const line = 'Patients who are already at high risk are more likely to be given the drug.';
const words = `Causal modelling\n\n${line} They were also more likely to die, so the group that got it shows more deaths.`;
const goal = 'Explain why a helpful drug can look harmful';
const tries = ['I think some people just react badly to the drug.', 'So the sick ones were always going to do worse, drug or not.'];
const explained = 'Doctors give the drug mostly to the sickest patients, who were more likely to die anyway, so the treated group shows more deaths.';
const recalled = 'The drug goes to people at higher risk. Their deaths come from that risk, so comparing the groups makes the drug look bad.';
const squash = (text) => (text ?? '').replace(/\s+/g, ' ').trim();
const round = Number(process.env.LOOP_ROUND ?? 0);
const viewport = round % 2 ? { width: 1440, height: 1000 } : { width: 390, height: 844 };

/** Two days pass for the scheduler: every stored answer of this learner, and the day they kept the goal, move back by `days`. */
function passDays(appDir, owner, days) {
	const db = new DatabaseSync(join(appDir, '.cache/socratink/local.db'));
	const back = (at) => new Date(Date.parse(at) - days * 86_400_000).toISOString();
	try {
		const checks = db.prepare('SELECT seq, check_json FROM socratink_checks WHERE owner_user_id = ?').all(owner);
		for (const { seq, check_json } of checks) {
			const check = JSON.parse(check_json);
			db.prepare('UPDATE socratink_checks SET at = ?, check_json = ? WHERE seq = ?').run(back(check.at), JSON.stringify({ ...check, at: back(check.at) }), seq);
		}
		for (const { conversation_id, version, map } of db.prepare('SELECT conversation_id, version, map FROM socratink_maps WHERE owner_user_id = ?').all(owner)) {
			const saved = JSON.parse(map);
			if (saved.kept) db.prepare('UPDATE socratink_maps SET map = ? WHERE conversation_id = ? AND version = ?').run(JSON.stringify({ ...saved, kept: back(saved.kept) }), conversation_id, version);
		}
		return checks.length;
	} finally { db.close(); }
}

await journey('learning-loop', async ({ state, learner, model, network, record, shot }) => {
	if (!model) throw new Error('learning-loop needs the scripted provider.');
	const tab = await learner.newTab();
	const serverErrors = [];
	tab.on('response', (response) => { if (response.status() >= 500) serverErrors.push(`${response.status()} ${new URL(response.url()).pathname}`); });
	const send = async (text) => { await tab.locator('#message').fill(text); await tab.getByRole('button', { name: 'Send message', exact: true }).click(); };
	const answer = async (text) => { await send(text); return squash(await waitForReply(tab, { after: text })); };
	const dialog = tab.locator('#skill-map-dialog');
	const openMap = async () => {
		await tab.locator('.map-rail:visible, .map-strip:visible').first().click(); // the drawer holds no Map since 2027-01-02
		await dialog.locator('#skill-map-practice').waitFor();
	};
	const closeMap = async () => {
		for (let press = 0; press < 3 && await dialog.isVisible(); press += 1) { await tab.keyboard.press('Escape'); await tab.waitForTimeout(250); }
	};

	// Day 1. Home has one way in: a goal, with a page or without one.
	await tab.locator('#message').waitFor();
	assert.equal(await tab.getByText(/library/i).count(), 0, 'no library on Home');
	await tab.locator('.tray-open').click();
	await tab.getByRole('button', { name: 'Paste words' }).click();
	await tab.locator('.tray-words').fill(words);
	await tab.getByRole('button', { name: 'Add text' }).click();
	await tab.waitForFunction((offered) => document.querySelector('#message')?.placeholder === offered, goal);
	await shot(tab, `r${round}-1-goal-offered`);
	await tab.getByRole('button', { name: 'Send message', exact: true }).click();
	await waitForReply(tab, { after: goal });

	// The first try is lost to the network, and Reconnect gets it there once.
	network.drop();
	await send(tries[0]);
	const reconnect = tab.getByRole('button', { name: 'Reconnect' });
	await reconnect.waitFor({ timeout: 30_000 });
	network.restore();
	await reconnect.click();
	await tab.waitForFunction(() => document.querySelector('#message')?.value || document.querySelector('#active-turn .turn.assistant:last-child'));
	const resent = await tab.locator('#message').inputValue() === tries[0];
	if (resent) await tab.getByRole('button', { name: 'Send message', exact: true }).click();
	await waitForReply(tab, { after: tries[0] });
	record('lostSend', { resent });

	// The second try leads to the written question on their goal, and its reply survives a reload while it streams.
	await holdStream(tab, model, () => send(tries[1]));
	await tab.reload();
	await tab.locator('#message').waitFor();
	await model.release();
	const asked = squash(await waitForReply(tab, { after: tries[1] }));
	assert.ok(asked.toLowerCase().includes(goal.toLowerCase()), `the written question is their own goal: ${asked}`);
	await shot(tab, `r${round}-2-written-question`);

	// Its grade fails once and is made again. The answer ends the sitting, and nothing is on the map until they keep it.
	const before = await model.calls();
	await model.failGrades(1);
	await answer(explained);
	const keep = tab.getByRole('button', { name: 'Keep this on my map' });
	await keep.waitFor({ timeout: 30_000 });
	assert.equal((await model.calls()).failedGrades - before.failedGrades, 1, 'one grade call failed as scripted');
	const transcript = squash(await tab.locator('.active-scroll').textContent());
	for (const said of [...tries, explained]) assert.equal(transcript.split(said).length - 1, 1, `each answer shows once: ${said.slice(0, 30)}`);
	await shot(tab, `r${round}-3-keep`);
	await keep.click();
	await tab.getByText('On your map.', { exact: true }).waitFor();
	await openMap();
	assert.equal(squash(await dialog.locator('#skill-map-practice').textContent()), 'Practice now', 'the check is still ahead');
	await shot(tab, `r${round}-4-map-day1`);
	await closeMap();

	// Two days pass.
	const conversationId = await tab.evaluate(() => localStorage.getItem('socratink-chat-conversation-id'));
	const moved = passDays(state.appDir, conversationId.split(':')[0], 2);
	record('movedAnswers', moved);
	assert.equal(moved, 1, 'one graded answer is stored');

	// Day 2. A load with a check due opens on Home by itself (PR 679), and the check opens on the question alone.
	await tab.reload();
	const ready = tab.locator('.home-next-line[data-due]');
	await ready.waitFor();
	await shot(tab, `r${round}-5-home-due`);
	await ready.click();
	await tab.locator('#room-opening-question').waitFor();
	const opening = squash(await tab.locator('#active-turn').textContent());
	assert.ok(opening.toLowerCase().includes(goal.toLowerCase()), `the check asks their goal: ${opening}`);
	for (const said of [line, explained]) assert.ok(!opening.includes(said), 'the check shows neither the page nor their earlier answer');
	await shot(tab, `r${round}-6-check`);
	await answer(recalled);
	await openMap();
	await dialog.locator('#skill-map-practice', { hasText: 'Practice now' }).waitFor({ timeout: 30_000 });
	await shot(tab, `r${round}-7-map-day2`);
	if (await dialog.locator('#skill-map-tools').getAttribute('aria-expanded') !== 'true') await dialog.locator('#skill-map-tools').click();
	await dialog.locator('#skill-map-journal').click();
	const journal = squash(await tab.locator('#journal-dialog', { hasText: recalled }).textContent());
	for (const said of [explained, recalled]) assert.equal(journal.split(said).length - 1, 1, `Your words keeps each answer once: ${said.slice(0, 30)}`);
	record('yourWords', journal.slice(0, 400));
	assert.deepEqual(serverErrors, [], 'no server errors on the way');
}, { viewport });
