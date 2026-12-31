import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';

/** Whether a grade in another chat takes the first reply's words, written before its mark, as read (room-help.ts). */
const readIn = ({ submissions: [{ shown }] }) => shown.held !== true && shown.beforeMark === true;

// Failure case (Astra's read of PR 732 with PR 731, 2026-12-28): the tutor told the answer, wrote the room's next question, and then "The answer is
// zero." A running reply stops at that question, so the page never got those words and did not hold the reply back: the learner read the first
// sentence. Credit judged the whole text, took the reply as held back, and did not count the help.
const owner = 'learner-late-next';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const room = curated.map.rooms[0];
const next = curated.checks.get(room.id)[1].prompt;

/** Whether the words the tutor wrote before it marked them count as read before their card. */
async function readBeforeCard(words) {
	let found;
	await fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, curated.map);
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutorAt = async (count) => responses[(await until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (all) => all.length >= count))[count - 1]];
		try {
			const id = `${owner}:room`;
			await store.linkMap(id, home, room.id);
			await engine.submit(id, 'It stops at five.');
			const first = await tutorAt(1);
			chunk(first, { content: words });
			const live = await until(() => engine.snapshot(id), (value) => value.messages.at(-1)?.role === 'assistant' && value.messages.at(-1).text);
			assert.doesNotMatch(live.messages.at(-1).text, /The answer is zero\.$/u, 'nothing shows after the next question');
			finishTool(first, 'mark_reveal', { kind: 'full_answer' });
			finish(await tutorAt(2), '');
			const { messages } = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome);
			assert.equal(messages.at(-1).data?.questionnaire?.length, 1, 'the reply went behind the See it card');
			found = readIn(await engine.readChat(id));
		} finally {
			for (const response of responses) if (!response.writableEnded) response.end();
			await engine.close(); await store.close();
		}
	});
	return found;
}

test('words that showed above the next question count as help, whatever the tutor wrote below it', async () => {
	assert.equal(await readBeforeCard(`Stop at zero or the calls never end.\n\n${next}`), true, 'nothing below it');
	assert.equal(await readBeforeCard(`Stop at zero or the calls never end.\n\n${next}\n\nThe answer is zero.`), true, 'the page never got the words below it');
	// Astra's second read: the answer and the question on one line made one question.
	assert.equal(await readBeforeCard(`Stop at zero or the calls never end — now try this: ${next}\n\nTake your time.`), true, 'on one line with the question');
	// The third read: an answer that ends on a question mark.
	assert.equal(await readBeforeCard(`Stop at zero or the calls never end, okay?\n\n${next}\n\nTake your time.`), true, 'an answer that asks "okay?"');
	// The fourth read: an answer that is only symbols.
	assert.equal(await readBeforeCard(`[]\n\n${next}\n\nTake your time.`), true, 'an answer without a letter or number');
	// The fifth read: the page keeps a line that says "without giving the answer" because it ends on the question.
	assert.equal(await readBeforeCard(`Without giving the answer, consider stopping at zero — now try this: ${next}\n\nTake your time.`), true, 'a line that the page shows whole');
});
