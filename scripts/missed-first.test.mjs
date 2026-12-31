import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome, laterQuestion } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { conversationOpening, roomStartStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';

// Failure case (loose ends, 2026-12-31): a library room's later check asked the unseen last question, then the first, in
// turn, whatever the learner had missed, so a missed second or third question never came back.
const owner = 'learner-missed';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = 'base-case';
const written = curated.checks.get(roomId);
const day = (n, hour = 10) => new Date(Date.UTC(2026, 0, n, hour));

/** Answers in the order given. Each is [place, result, extra fields]; a `later` answer comes on its own day. */
function answers(...list) {
	let turn = 0;
	return list.map(([item, result, fields = {}]) => {
		turn += 100;
		const { on = 1, ...rest } = fields;
		return { roomId, kind: 'recall', unprompted: true, aided: false, seenHelp: false, result, response: 'free', early: false,
			submissionId: `s${turn}`, callId: `c${turn}`, turn, at: day(on, 9 + (on === 1 ? turn / 100 : 0)).toISOString(), item, ...rest };
	});
}
const asks = (...list) => written.findIndex((check) => check.prompt === laterQuestion(curated, roomId, answers(...list)).prompt);

test('a missed second or third question is what the next later check asks', () => {
	assert.equal(asks([0, 'correct'], [1, 'wrong'], [2, 'correct']), 1);
	assert.equal(asks([0, 'correct'], [1, 'correct'], [2, 'partial']), 2, 'half right is a miss');
	assert.equal(asks([0, 'correct'], [1, 'correct'], [2, 'wrong', { dontKnow: true }]), 2, '"I don’t know yet" is a miss');
	assert.equal(asks([undefined, 'wrong', { kind: 'placement' }], [1, 'correct'], [2, 'correct']), 0, 'a missed starting question is the room’s first');
});

test('every miss comes back, the longest waiting first, then the question never seen', () => {
	const sitting = [[0, 'correct'], [1, 'wrong'], [2, 'wrong']];
	assert.equal(asks(...sitting), 1);
	assert.equal(asks(...sitting, [1, 'correct', { on: 2, later: 0 }]), 2);
	assert.equal(asks(...sitting, [1, 'wrong', { on: 2, later: 0 }]), 2, 'missed again, it waits behind the other');
	assert.equal(asks(...sitting, [1, 'wrong', { on: 2, later: 0 }], [2, 'correct', { on: 3, later: 1 }]), 1, 'and comes back');
	assert.equal(asks(...sitting, [1, 'correct', { on: 2, later: 0 }], [2, 'correct', { on: 9, later: 1 }]), 3);
	assert.equal(asks([0, 'correct'], [3, 'wrong', { on: 2, later: 0 }]), 3, 'a missed last question comes back too');
});

test('only a right answer alone on a later day ends the wait', () => {
	assert.equal(asks([1, 'wrong'], [1, 'correct']), 1, 'right again the same day');
	assert.equal(asks([1, 'wrong'], [1, 'correct', { on: 2, later: 0, aided: true }]), 1, 'right with help');
	assert.equal(asks([1, 'wrong'], [1, 'correct', { on: 2, later: 0, seenHelp: true }]), 1, 'right after help code saw');
	assert.equal(asks([1, 'wrong'], [1, 'correct', { on: 2, later: 0 }]), 3);
});

test('a corrected grade decides, and another room’s miss does not', () => {
	const [first, second] = answers([1, 'wrong'], [2, 'correct']);
	const place = (checks) => written.findIndex((check) => check.prompt === laterQuestion(curated, roomId, checks).prompt);
	assert.equal(place([first, second, { ...first, callId: 'again', result: 'correct', at: day(1, 20).toISOString() }]), 3, 'the miss was a wrong grade');
	assert.equal(place([{ ...first, roomId: 'call-stack' }, second]), 3);
});

test('with nothing missed the order stays: the question never seen, then the first and the last in turn', () => {
	const sitting = [[0, 'correct'], [1, 'correct'], [2, 'correct', { aided: true }]];
	assert.equal(asks(...sitting), 3);
	assert.equal(asks(...sitting, [3, 'correct', { on: 2, later: 0 }]), 0);
	assert.equal(asks(...sitting, [3, 'correct', { on: 2, later: 0 }], [0, 'correct', { on: 9, later: 1 }]), 3);
});

test('Home, the screen and the tutor’s key all hold the missed question, and practice before it still opens on the miss', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, curated.map, day(1, 8));
		for (const check of answers([0, 'correct'], [1, 'correct'], [2, 'wrong'])) await store.recordCheck(home, check);
		const practice = `${owner}:practice`;
		assert.equal((await openVisit(store, practice, home, roomId, day(1, 15))).mode, 'practice');
		assert.equal((await roomStartStep(store, practice)).question, written[2].prompt);

		const listed = (await store.listMaps([owner], day(3).getTime()))[0].due.find((room) => room.id === roomId);
		assert.equal(listed.question, written[2].prompt);
		const due = `${owner}:due`;
		assert.equal((await openVisit(store, due, home, roomId, day(3))).mode, 'due');
		assert.equal((await conversationOpening(store, due, { now: () => day(3) })).question, written[2].prompt);
		const step = await dueCheckStep(store, due, day(3));
		assert.deepEqual([step.question, step.keyIdeas, step.later], [written[2].prompt, written[2].keyIdeas, 0]);
	} finally { await store.close(); }
});
