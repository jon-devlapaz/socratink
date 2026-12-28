import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { helpInForce, drawMap } from '../src/learning/skill-map.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Failure case (#668): the tutor explains an idea in the first chat of a map drawn from the learner's own question, the
// learner opens that room in a fresh chat, repeats the explanation, and it is stored as their own work.
const owner = 'learner-drawn';
const home = `${owner}:one`;
const visit = `${owner}:visit`;
const at = (hours) => new Date(Date.UTC(2026, 11, 1, 9) + hours * 3_600_000);
const lesson = Array(5).fill('Each failed call is sent again up to three times, so the dependency sees four times the load it had before.').join(' ');
const map = () => {
	const drawn = drawMap({ goal: 'Explain a retry storm', rooms: [
		{ id: 'load', title: 'Retry load', canDo: 'Work out the load retries add' },
		{ id: 'loop', title: 'Feedback loop', canDo: 'Say why the outage feeds itself' },
		{ id: 'budget', title: 'Retry budget', canDo: 'Say what a retry budget caps' },
		{ id: 'fix', title: 'Pick a fix', canDo: 'Choose a fix and defend it', goal: true },
	], doors: [{ from: 'load', to: 'loop' }, { from: 'loop', to: 'fix' }, { from: 'budget', to: 'fix' }] });
	assert.ok(drawn.ok, JSON.stringify(drawn));
	return drawn.value;
};
/** One entry a turn: the learner's words, the reply, and the hour it was sent. */
const chat = (...turns) => ({ revision: 1,
	submissions: turns.map(({ text, hour, reply: _reply, data: _data, outcome = 'completed', ...rest }, index) => ({ id: String(index + 1), text, outcome, at: at(hour).getTime(), ...rest })),
	messages: turns.flatMap(({ text, reply = '', data }, index) => [{ role: 'user', submissionId: String(index + 1), text },
		{ role: 'assistant', submissionId: String(index + 1), text: reply, ...(data ? { data } : {}) }]) });
const check = (submissionId, roomId, hour, more = {}) => ({ roomId, kind: 'recall', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free',
	submissionId, callId: `grade-${submissionId}`, turn: Number(submissionId) - 1, at: at(hour).toISOString(), ...more });

/** The learner answers one question about `roomId` in a fresh chat opened from `linked`, and gives the check that was stored. */
async function answerIn({ first, checks = [], roomId = 'load', linked = roomId, hour = 1, others = {} }) {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, map(), at(0));
		for (const stored of checks) await store.recordCheck(home, stored);
		for (const [id, { room }] of Object.entries(others)) await store.linkMap(id, home, room, at(0));
		await store.linkMap(visit, home, linked, at(hour));
		const chats = { [home]: first, ...Object.fromEntries(Object.entries(others).map(([id, { snapshot }]) => [id, snapshot])) };
		const snapshot = chat({ text: 'I want to practice this.', reply: 'What load does it see?', hour }, { text: 'Four times the load.', reply: 'Yes.', hour });
		const complete = async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' });
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: visit, snapshot, submissionId: '2', now: at(hour),
			readChat: async (id) => chats[id] }), { grade: 'recorded' });
		const [stored] = await store.checks(visit, [owner]);
		const all = await store.mapChecks(home, [owner]);
		return { ...stored, counted: helpInForce(all)(all.find((entry) => entry.submissionId.startsWith(visit))) ? 'helped' : 'own' };
	} finally { await store.close(); }
}
const asked = { text: 'Why do retries make an outage worse?', reply: 'What load does it see?', hour: 0 };
const explained = { text: 'Just tell me.', reply: `${lesson}\n\nWhat load does it see?`, hour: 0 };

describe('help in another chat of a map drawn from the learner\'s own question', () => {
	it('an explanation in the first chat marks the answer in a fresh room', async () => {
		const stored = await answerIn({ first: chat(asked, explained) });
		assert.deepEqual([stored.aided, stored.seenHelp, stored.unprompted, stored.counted], [true, true, false, 'helped']);
	});

	it('an answer with no help before it stays the learner\'s own', async () => {
		assert.equal((await answerIn({ first: chat(asked, { text: 'More of it?', reply: 'What makes you say that?', hour: 0 }) })).counted, 'own');
	});

	it('an explanation between two graded answers marks their rooms and no other', async () => {
		const first = chat(asked, { text: 'Twice the load.', reply: `${lesson}\n\nWhy does it feed itself?`, hour: 0 }, { text: 'The timeouts add calls.', reply: 'Yes.', hour: 0 });
		const checks = [check('2', 'load', 0, { result: 'wrong' }), check('3', 'loop', 0, { aided: true, seenHelp: true })];
		assert.equal((await answerIn({ first, checks, roomId: 'load' })).counted, 'helped');
		assert.equal((await answerIn({ first, checks, roomId: 'loop' })).counted, 'helped');
		assert.equal((await answerIn({ first, checks, roomId: 'budget' })).counted, 'own');
	});

	it('feedback that opens the reply to a right answer is not help', async () => {
		const first = chat(asked, { text: 'Four times.', reply: `${lesson}\n\nWhy does it feed itself?`, hour: 0 }, { text: 'The timeouts add calls.', reply: 'Yes.', hour: 0 });
		assert.equal((await answerIn({ first, checks: [check('2', 'load', 0), check('3', 'loop', 0)], roomId: 'budget' })).counted, 'own');
		assert.equal((await answerIn({ first, checks: [check('2', 'load', 0), check('3', 'loop', 0)], roomId: 'load' })).counted, 'own');
	});

	it('a marked hint, a pressed hint, a stopped explanation and an answer read before its card are help', async () => {
		for (const turn of [{ text: 'Go on.', reply: 'Count the first try too.', data: { reveal: [{ kind: 'partial' }] } },
			{ text: 'Hint', reply: 'Count the first try too.', cardHelp: { kind: 'hint' } },
			{ text: 'Just tell me.', reply: lesson, outcome: 'aborted' },
			{ text: 'Go on.', reply: 'See it?', readBeforeCard: true }]) {
			assert.equal((await answerIn({ first: chat(asked, { ...turn, hour: 0 }) })).counted, 'helped', turn.reply);
		}
	});

	it('help in another visit marks the room that visit was opened from, and no other', async () => {
		const others = { [`${owner}:other`]: { room: 'load', snapshot: chat(asked, explained) } };
		assert.equal((await answerIn({ first: chat(asked), others, roomId: 'load' })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked), others, roomId: 'budget' })).counted, 'own');
	});

	it('help from more than 12 hours before is over', async () => {
		assert.equal((await answerIn({ first: chat(asked, explained), hour: 11 })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked, explained), hour: 13 })).counted, 'own');
	});
});

/** Two chats through the real engine: the first ends on `reply`, then the learner answers in a fresh room. */
async function throughEngine(reply) {
	let stored;
	const grade = JSON.stringify({ roomId: 'load', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	await engineFixture({ script: [asked.reply, reply, 'What load does it see?', 'Yes.'], judge: (prompt) => prompt.startsWith('You grade') ? grade : '{"skip": true}' }, async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store });
		const send = async (id, text) => {
			const sent = await engine.submit(id, text);
			for (let tries = 0; tries < 500 && !(await engine.snapshot(id)).submissions.find((entry) => entry.id === sent)?.outcome; tries += 1) await delay(20);
			await delay(50);
			await settle();
		};
		try {
			await send(home, asked.text);
			await store.saveMap(home, map());
			await send(home, 'Just tell me.');
			await store.linkMap(visit, home, 'load');
			await send(visit, 'I want to practice this.');
			await send(visit, 'Four times the load.');
			stored = (await store.checks(visit, [owner])).at(-1);
		} finally { await engine.close(); await store.close(); }
	});
	return stored;
}

it('the engine gives the grader the first chat', async () => {
	assert.equal((await throughEngine(explained.reply)).aided, true);
	assert.equal((await throughEngine('What makes you say that?')).aided, false);
});
