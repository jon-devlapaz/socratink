import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { nextCheckAt } from '../src/learning/check-schedule.ts';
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
async function answerIn({ first, checks = [], roomId = 'load', linked = roomId, hour = 1, gradedAt = hour, others = {}, returned = {}, readChat }) {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, map(), at(0));
		for (const stored of checks) await store.recordCheck(home, stored);
		for (const [id, { room }] of Object.entries(others)) await store.linkMap(id, home, room, at(0));
		await store.linkMap(visit, home, linked, at(hour));
		const chats = { [home]: first, ...Object.fromEntries(Object.entries(others).map(([id, { snapshot }]) => [id, snapshot])), ...returned };
		const { title, canDo } = map().rooms.find((room) => room.id === linked);
		const snapshot = chat({ text: 'Four times the load.', reply: 'Yes.', hour, step: { kind: 'due-check', roomId: linked, roomTitle: title, canDo, question: 'What load does it see?' } });
		const complete = async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' });
		assert.deepEqual(await judgeSubmission({ store, complete, conversationId: visit, snapshot, submissionId: '1', now: at(gradedAt),
			readChat: readChat ?? (async (id) => chats[id]), recentChats: async () => Object.keys(returned) }), { grade: 'recorded' });
		const [stored] = await store.checks(visit, [owner]);
		const all = await store.mapChecks(home, [owner]);
		return { ...stored, counted: helpInForce(all)(all.find((entry) => entry.submissionId.startsWith(visit))) ? 'helped' : 'own' };
	} finally { await store.close(); }
}
const asked = { text: 'Why do retries make an outage worse?', reply: 'What load does it see?', hour: -13 };
const explained = { text: 'Just tell me.', reply: `${lesson}\n\nWhat load does it see?`, hour: 0 };

describe('help in another chat of a map drawn from the learner\'s own question', () => {
	it('an explanation in the first chat marks the answer in a fresh room', async () => {
		const stored = await answerIn({ first: chat(asked, explained) });
		assert.deepEqual([stored.aided, stored.seenHelp, stored.unprompted, stored.counted], [true, true, false, 'helped']);
	});

	it('any reply the learner could read in the 12 hours before is help, whatever it held; one from the day before is not', async () => {
		assert.equal((await answerIn({ first: chat(asked, { text: 'More of it?', reply: 'What makes you say that?', hour: 0 }) })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked) })).counted, 'own');
	});

	it('an explanation between two graded answers marks their rooms and no other', async () => {
		const first = chat(asked, { text: 'Twice the load.', reply: `${lesson}\n\nWhy does it feed itself?`, hour: 0 }, { text: 'The timeouts add calls.', reply: '', hour: 0 });
		const checks = [check('2', 'load', 0, { result: 'wrong' }), check('3', 'loop', 0, { aided: true, seenHelp: true })];
		assert.equal((await answerIn({ first, checks, roomId: 'load' })).counted, 'helped');
		assert.equal((await answerIn({ first, checks, roomId: 'loop' })).counted, 'helped');
		assert.equal((await answerIn({ first, checks, roomId: 'budget' })).counted, 'own');
	});

	it('a marked hint, a pressed hint, and a stopped explanation are help', async () => {
		for (const turn of [{ text: 'Go on.', reply: 'Count the first try too.', data: { reveal: [{ kind: 'partial' }] } },
			{ text: 'Hint', reply: 'Count the first try too.', cardHelp: { kind: 'hint' } },
			{ text: 'Just tell me.', reply: lesson, outcome: 'aborted' }]) {
			assert.equal((await answerIn({ first: chat(asked, { ...turn, hour: 0 }) })).counted, 'helped', turn.reply);
		}
	});

	it('help in another visit marks the room that visit was opened from, and no other', async () => {
		const others = { [`${owner}:other`]: { room: 'load', snapshot: chat(asked, explained) } };
		assert.equal((await answerIn({ first: chat(asked), others, roomId: 'load' })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked), others, roomId: 'budget' })).counted, 'own');
	});

	it('what the tutor says to a question that came back is help for the room it was kept in, or for every room when it was kept in the first chat', async () => {
		const other = `${owner}:other`;
		const others = { [other]: { room: 'load', snapshot: chat(asked) } };
		const back = (from, turn) => ({ [`${owner}:again-row-1`]: chat({ text: 'More calls?', reply: 'What fits: more calls.\n\nWhat’s missing: the first try counts too.', hour: 0, ...turn,
			step: { kind: 'asked-again', question: asked.text, from: { conversationId: from, submissionId: '1' } } }) });
		const counted = async (roomId, returned) => (await answerIn({ first: chat(asked), others, roomId, returned })).counted;
		assert.equal(await counted('load', back(other)), 'helped');
		assert.equal(await counted('budget', back(other)), 'own');
		assert.equal(await counted('budget', back(home)), 'helped');
		assert.equal(await counted('load', back(`${owner}:elsewhere`)), 'own');
		assert.equal(await counted('load', back(other, { hour: -12 })), 'own');
		assert.equal(await counted('load', back(other, { reply: '', outcome: 'failed' })), 'own');
	});

	it('help from more than 12 hours before is over', async () => {
		assert.equal((await answerIn({ first: chat(asked, explained), hour: 11 })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked, explained), hour: 13 })).counted, 'own');
	});

	it('a late grade goes by when the answer was sent, not when it was graded', async () => {
		assert.equal((await answerIn({ first: chat(asked, { ...explained, hour: 3 }), hour: 1, gradedAt: 4 })).counted, 'own');
		assert.equal((await answerIn({ first: chat(asked, explained), hour: 11, gradedAt: 20 })).counted, 'helped');
	});

	it('a chat that cannot be read counts as help, and one that can be read the second time is read', async () => {
		const failing = (times) => async () => { if (times-- > 0) throw new Error('Unreadable.'); return chat(asked); };
		assert.equal((await answerIn({ first: chat(asked), readChat: failing(Infinity) })).counted, 'helped');
		assert.equal((await answerIn({ first: chat(asked), readChat: failing(1) })).counted, 'own');
	});

	it('an explanation to an answer placed in two rooms is help on both', async () => {
		const first = chat(asked, { text: 'Twice the load.', reply: `${lesson}\n\nWhat does a budget cap?`, hour: 0 }, { text: 'The retries.', reply: '', hour: 0 });
		const placed = (submissionId, roomId) => check(submissionId, roomId, 0, { kind: 'placement', unprompted: false, callId: `place-${roomId}-${submissionId}` });
		const checks = [placed('2', 'loop'), placed('2', 'load'), placed('3', 'budget')];
		for (const roomId of ['load', 'loop', 'budget']) assert.equal((await answerIn({ first, checks, roomId })).counted, 'helped', roomId);
		assert.equal((await answerIn({ first, checks, roomId: 'fix' })).counted, 'own');
	});
});

/** Two chats through the real engine: the learner sends `words` in the first, the tutor answers with `replies`, and the learner answers in
 * a fresh room when that reply has ended (to an answer graded right: `right`), was stopped (`stop`), or still runs (`running`). */
async function throughEngine(replies, { words = 'Go on.', stop = false, running = false, right = false } = {}) {
	let stored;
	const grade = JSON.stringify({ roomId: 'load', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	const script = [asked.reply, ...replies, 'Yes.'];
	await engineFixture({ script, judge: (prompt) => prompt.startsWith('You grade') ? grade : '{"skip": true}' }, async ({ options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store });
		const until = async (done) => { for (let tries = 0; tries < 500 && !await done(); tries += 1) await delay(20); };
		const ended = (id, sent) => until(async () => (await engine.snapshot(id)).submissions.find((entry) => entry.id === sent)?.outcome);
		const send = async (id, text) => { await ended(id, await engine.submit(id, text)); await delay(100); };
		try {
			await send(home, asked.text);
			await store.saveMap(home, map());
			// The room was answered weeks ago, so the fresh visit opens on its later check.
			await store.recordCheck(home, check('old', 'load', 0, { turn: 0 }));
			const sent = await engine.submit(home, words);
			if (stop || running) { await until(() => script.length === 1); await delay(500); }
			if (stop) await engine.abort(home, sent);
			if (!running) await ended(home, sent);
			if (right) await store.recordCheck(home, check(sent, 'load', 0));
			await store.linkMap(visit, home, 'load', new Date(), 'due');
			await send(visit, 'Four times the load.');
			await until(async () => { stored = (await store.checks(visit, [owner])).at(-1); return stored; });
			if (running) await engine.abort(home, sent);
		} finally { await engine.close(); await store.close(); }
	});
	assert.ok(stored);
	return stored.aided ? 'helped' : 'own';
}

const marksLate = { says: 'Count the first try too.', calls: 'mark_reveal', input: { kind: 'full_answer' } };
describe('the first chat of a map drawn from the learner\'s own question never ends', () => {
	// Failure case (fresh review of PR 771): each day the learner answered there first, the stored answer moved the check another day on, so it never came.
	it('practice there on a later day moves no check, and one passed check keeps its place', async () => {
		const store = createSqliteSkillMapStore(':memory:');
		try {
			await store.saveMap(home, map(), at(0));
			const practise = async (hour) => judgeSubmission({ store, complete: async () => JSON.stringify({ roomId: 'load', kind: 'recall', unprompted: true, aided: false, result: 'correct' }),
				conversationId: home, submissionId: `at-${hour}`, now: at(hour), snapshot: { revision: 1, submissions: [{ id: 'first', text: asked.text, outcome: 'completed' }, { id: `at-${hour}`, text: 'Four times the load.', outcome: 'completed' }],
					messages: [{ role: 'assistant', submissionId: 'first', text: asked.reply }] } });
			const due = async () => { const checks = await store.mapChecks(home, [owner]); return nextCheckAt(checks, helpInForce(checks)); };
			assert.deepEqual(await practise(0), { grade: 'recorded' });
			assert.equal(await due(), at(24).toISOString());
			assert.deepEqual(await practise(24.5), { grade: 'practice' });
			assert.equal(await due(), at(24).toISOString(), 'the check still waits');
			await store.recordCheck(home, check('9', 'load', 25)); await store.recordCheck(home, check('10', 'load', 49));
			const earned = await due();
			assert.deepEqual(await practise(80), { grade: 'practice' });
			assert.equal(await due(), earned, 'and what two checks earned stays');
		} finally { await store.close(); }
	});
});

describe('the engine gives the grader what the first chat showed', () => {
	it('a finished reply', async () => {
		assert.equal(await throughEngine([explained.reply], { words: 'Just tell me.' }), 'helped');
	});

	it('an answer that showed before its mark, in a reply that was stopped or still runs', async () => {
		assert.equal(await throughEngine([marksLate, { holds: ' ' }], { stop: true }), 'helped');
		assert.equal(await throughEngine([marksLate, { holds: ' ' }], { running: true }), 'helped');
	});

	it('an explanation that a later closing tag took off the page', async () => {
		assert.equal(await throughEngine([{ streams: [lesson, '</think>What load does it see?'] }]), 'helped');
	});

	it('an explanation a later closing tag took away, in the reply to a right answer', async () => {
		assert.equal(await throughEngine([{ streams: [lesson, '</think>Next?'] }], { right: true }), 'helped');
	});

});
