import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curatedById } from '../src/learning/curated-maps.ts';
import { nextCheckAt } from '../src/learning/check-schedule.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { deriveMap, helpInForce } from '../src/learning/skill-map.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure case: the tutor slips an idea into its reply, asks about it, the learner says it back, and the app calls that their own work.
// Only a later check earns credit (Jon, 2026-12-28), so it no longer matters whether anyone noticed the help.
const owner = 'learner-counts';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedById('recursion');
const roomId = curated.map.rooms[0].id;
const [first, second, , last] = curated.checks.get(roomId);
const day = (n) => new Date(Date.UTC(2026, 11, 1, 9) + n * 86_400_000);
// The grader says the learner had no help, which is the mistake that used to become credit.
const complete = async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' });

async function answer(store, chat, at, turns) {
	const id = `${owner}:${chat}`;
	const snapshot = { revision: 1,
		submissions: turns.map(({ text, step }, index) => ({ id: String(index + 1), text, step, outcome: 'completed', at: at.getTime() })),
		messages: turns.flatMap(({ text, reply = 'Yes, that holds.' }, index) => [{ role: 'user', submissionId: String(index + 1), text }, { role: 'assistant', submissionId: String(index + 1), text: reply }]) };
	return judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: String(turns.length), now: at });
}
const start = { kind: 'room-start', roomTitle: 'Room', move: 'ask', question: first.prompt, keyIdeas: first.keyIdeas };
const next = { kind: 'room-next', roomTitle: 'Room', open: { question: second.prompt, keyIdeas: second.keyIdeas } };
const due = (check, later) => ({ kind: 'due-check', roomId, roomTitle: 'Room', question: check.prompt, keyIdeas: check.keyIdeas, later });

test('right answers with the tutor are practice; two later checks from memory clear the room', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, curated.map, day(0));
		for (const [chat, at] of [['study', 0], ['check-1', 1], ['check-2', 8]]) await store.linkMap(`${owner}:${chat}`, home, roomId, day(at), chat === 'study' ? 'study' : 'due');
		const room = async () => {
			const checks = await store.mapChecks(home, [owner]);
			return { ...deriveMap(curated.map, checks, []).rooms[0], checks, helped: checks.map(helpInForce(checks)) };
		};
		const opened = { text: 'It stops at zero.', step: start, reply: `Yes. One thing to add: it must also get smaller.\n\n${second.prompt}` };
		assert.deepEqual(await answer(store, 'study', day(0), [opened]), { grade: 'recorded' });
		assert.deepEqual(await answer(store, 'study', day(0), [opened, { text: 'It must get smaller.', step: next }]), { grade: 'recorded' });
		let now = await room();
		assert.deepEqual(now.helped, [true, true], 'both answers were given while working with the tutor');
		assert.equal(now.cleared, false);
		assert.equal(nextCheckAt(now.checks, helpInForce(now.checks)), day(1).toISOString(), 'the first check comes a day later');

		await answer(store, 'check-1', day(1), [{ text: 'My own words.', step: due(last, 0) }]);
		now = await room();
		assert.deepEqual([now.helped.at(-1), now.cleared], [false, false], 'one check from memory counts, and is not enough');
		await answer(store, 'check-2', day(8), [{ text: 'My own words again.', step: due(first, 1) }]);
		now = await room();
		assert.deepEqual([now.helped.at(-1), now.cleared], [false, true]);
	} finally { await store.close(); }
});
