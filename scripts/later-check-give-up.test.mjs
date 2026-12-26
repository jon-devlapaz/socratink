import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { dueAnswerOrHelp } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure case: at a library room's later check from memory the learner says "just tell me". The chat shows the check as
// over, nothing is stored, and Home offers the same check again. A room from the learner's own page: page-room-later.test.mjs.
const owner = 'learner-told';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = 'base-case';
const written = curated.checks.get(roomId);
const now = new Date('2026-12-07T20:00:00Z');

/** A library room answered two days ago, so its first later check is due. */
async function dueRoom(t) {
	const store = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	t.after(async () => { await store.close(); await roomLab.close(); });
	const earlier = new Date('2026-12-05T20:00:00Z');
	await store.saveMap(home, curated.map, earlier);
	await store.linkMap(`${owner}:earlier`, home, roomId);
	await store.recordCheck(`${owner}:earlier`, { roomId, kind: 'recall', unprompted: true, aided: false, seenHelp: false, result: 'wrong', response: 'free',
		submissionId: 'answer-1', callId: 'grade-1', turn: 0, at: earlier.toISOString() });
	const check = async (chat, at = now) => { await store.linkMap(chat, home, roomId); return dueCheckStep(store, chat, at); };
	/** Sends one message in a fresh chat on the due check, to a grader that skips it. */
	const say = async (chat, text, at = now) => {
		let calls = 0;
		const step = dueAnswerOrHelp(await check(chat, at), { text });
		const snapshot = { submissions: [{ id: 'said', text, outcome: 'completed', step }], messages: [{ role: 'assistant', submissionId: 'said', text: 'Look at what each call does.' }] };
		const judged = await judgeSubmission({ store, roomLab, complete: async () => { calls += 1; return '{"skip": true}'; }, conversationId: chat, snapshot, submissionId: 'said', now: at });
		return { step, calls, ...judged };
	};
	return { store, check, say };
}
const facts = (check) => [check.roomId, check.later, check.item, check.result, check.dontKnow, check.aided, check.seenHelp, check.unprompted];

test('just tell me on a library room\'s later check is stored on its own question, and the next check asks the other one a day on', async (t) => {
	for (const text of ['just tell me', 'just tell me the answer', 'tell me the answer', 'give me the answer please', 'Tell me the answer, please.']) {
		const { store, check, say } = await dueRoom(t);
		const { step, grade } = await say(`${owner}:told`, text);
		assert.deepEqual([step.kind, step.later, step.question], ['due-check', 0, written.at(-1).prompt]);
		assert.equal(grade, 'recorded', text);
		assert.deepEqual((await store.checks(`${owner}:told`, [owner])).map(facts), [[roomId, 0, written.length - 1, 'wrong', true, true, true, false]], text);
		const room = mapView(curated.map, await store.mapChecks(home, [owner])).rooms.find((entry) => entry.id === roomId);
		assert.equal(room.nextCheckAt, '2026-12-08T20:00:00.000Z');
		const next = await check(`${owner}:told-again`, new Date('2026-12-08T21:00:00Z'));
		assert.deepEqual([next.later, next.question], [1, written[0].prompt], text);
	}
});

test('a skipped "idk man" on a library room\'s later check is stored with help only when another chat gave a hint before it', async (t) => {
	for (const hinted of [false, true]) {
		const { store, say } = await dueRoom(t);
		if (hinted) assert.equal((await say(`${owner}:hinted`, 'hint please', new Date(now.getTime() - 60_000))).grade, 'skipped');
		assert.equal((await say(`${owner}:idk`, 'idk man')).grade, 'recorded');
		assert.deepEqual((await store.checks(`${owner}:idk`, [owner])).map(facts), [[roomId, 0, written.length - 1, 'wrong', true, hinted, hinted, false]]);
	}
});

test('a message code skips that holds more than the request to be told stores nothing, and the check stays due', async (t) => {
	// The last two hold a try in another script, which the request's own pattern reads as punctuation.
	for (const text of ['Tell me the answer after mine: no, n moves away from zero.', 'Can you explain without having to tell me the answer?',
		'Tell me the answer: вода входит в клетку', 'Tell me the answer, 水进入细胞']) {
		const { store, check, say } = await dueRoom(t);
		const { step, grade, calls } = await say(`${owner}:more`, text);
		assert.deepEqual([step.kind, calls], ['due-check', 0], 'code skips it before the grader reads it');
		assert.equal(grade, 'skipped', text);
		assert.deepEqual(await store.checks(`${owner}:more`, [owner]), [], text);
		const next = await check(`${owner}:more-again`);
		assert.deepEqual([next.kind, next.later, next.question], ['due-check', 0, written.at(-1).prompt], text);
	}
});
