import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpedFor } from '../src/learning/help.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { shortPrompt } from '../src/learning/short-tutor.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture, pageGoal, pageLine, pageText, sentinel } from './page-room-fixture.mjs';

// First-encounter walk, 2026-12-30: the tutor of a page goal's first messages promised a course of five topics, then the app asked
// one question and ended, in another tutor's voice. Failure case: with `shortOpening` on, one of those messages goes to the other
// tutor, the short one is not told what the app does next, or the first answer passes for the learner's own work.
const owner = 'learner-page';
const id = `${owner}:opening`;
const page = { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText };
const question = explainQuestion(pageGoal);
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });

function sitting(extra, run) {
	return engineFixture({ judge: (prompt) => prompt.startsWith('You plan') ? '{"skip": true}' : right }, async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, roomTutor: true, shortOpening: true, ...extra });
		const send = async (text, first, line = pageLine) => {
			const before = requests.length;
			const submission = await engine.submit(id, text, undefined, undefined, undefined, undefined, undefined, first && page, first ? line : undefined);
			await settle();
			const state = await engine.snapshot(id);
			const asked = requests.slice(before).map((body) => JSON.parse(body));
			return { submission, asked, system: String(asked[0]?.messages[0].content), state, sent: state.submissions.at(-1),
				reply: state.messages.findLast((message) => message.role === 'assistant')?.text };
		};
		try { await run({ send, store, engine }); } finally { await engine.close(); await store.close(); }
	});
}
const byShort = ({ asked, system, sent }) => {
	assert.equal(asked.length, 1, 'one plain call');
	assert.ok(system.startsWith(shortPrompt));
	assert.equal(asked[0].tools, undefined);
	assert.equal(sent.short, true);
};

test('one tutor from the goal to the ending, told at each message what the app does next', () => sitting({}, async ({ send, store }) => {
	const goal = await send(pageGoal, true);
	byShort(goal);
	assert.match(goal.system, /first message/u);
	assert.match(goal.system, /from a page they added/u, 'a goal with a page is not told that Socratink wrote its key');
	assert.ok(goal.system.includes(pageGoal) && goal.system.includes(sentinel));
	assert.ok(JSON.stringify(goal.asked[0].messages.at(-1)).includes('A cell sits in water.'), 'it has the page');
	const guess = await send('The water goes in, I think.');
	byShort(guess);
	assert.match(guess.system, /has not asked its question yet/u);
	const second = await send('Because the salt pulls it.');
	byShort(second);
	assert.ok(second.system.includes(`Under your reply the app asks: "${question}"`));
	assert.ok(second.reply.endsWith(question));
	const answer = await send('Water crosses toward the saltier side, which is inside the cell, so it swells.');
	byShort(answer);
	assert.match(answer.system, /Their answer is marked: right\./u);
	assert.deepEqual((await store.mapChecks(id, [owner])).map((check) => [check.submissionId, check.result, helpedFor('mark', check)]), [[answer.submission, 'correct', true]]);
}));

test('a learner who does not know is asked for a guess, then taught, and the teaching is marked as help', () => sitting({}, async ({ send }) => {
	await send(pageGoal, true);
	const stuck = await send("I don't know");
	byShort(stuck);
	assert.match(stuck.system, /one-line guess/u);
	const taught = await send('maybe the salt?');
	byShort(taught);
	assert.match(taught.system, /this reply teaches/u);
	assert.deepEqual(taught.state.messages.at(-1).data?.reveal, [{ kind: 'full_answer' }]);
	const ask = await send('so it goes where the salt is');
	const next = await send('and it keeps going in');
	assert.ok([ask, next].some(({ reply }) => reply.endsWith(question)));
}));

test('off, or with no line for the goal, the other tutor opens the chat', async () => {
	await sitting({ shortOpening: undefined }, async ({ send }) => {
		const goal = await send(pageGoal, true);
		assert.equal(goal.system.startsWith(shortPrompt), false);
		assert.equal(goal.sent.short, undefined);
	});
	await sitting({}, async ({ send }) => {
		const goal = await send('Say why tides come twice a day', true, 'This line is on no page of theirs at all.');
		assert.equal(goal.system.startsWith(shortPrompt), false);
		assert.equal((await send('the moon?')).sent.short, undefined);
	});
});
