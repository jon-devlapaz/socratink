import assert from 'node:assert/strict';
import test from 'node:test';
import { assignArm, gauntletStep, isGold, listeners, nextClimb, proceed, startRun } from '../src/learning/gauntlet.ts';

// Failure cases: a pass with a missed point or a misconception; the returner is not the oldest pass; the
// climb skips an open listener; a miss ends the run without Teach and a new question; the answer after
// Teach beats a listener; a missed returner keeps its pass or ends the day; a miss in the climb lets the
// run go on; the run stores learner text.
const right = { points: [true, true], misconception: false };
const missSecond = { points: [true, false], misconception: false };
const day = 24 * 3600e3;

/** Plays answers through a run, following every move. Returns the run and every move. */
function play(carry, answers, now = 10 * day) {
	let { run, move } = startRun(carry);
	const moves = [move];
	for (const answer of answers) {
		({ run, move } = gauntletStep(run, answer, now));
		moves.push(move);
		while (['passed', 'teach', 'helped'].includes(move.kind)) {
			({ run, move } = proceed(run));
			moves.push(move);
		}
	}
	return { run, moves, asked: moves.filter((m) => m.kind === 'ask').map((m) => [m.listener, m.returning, m.retry]) };
}

test('a first run climbs all five in order and beats each at the time of its answer', () => {
	const { run, moves, asked } = play({}, Array(5).fill(right), 7);
	assert.deepEqual(asked, [0, 1, 2, 3, 4].map((i) => [i, false, false]));
	assert.equal(run.ended, true);
	assert.deepEqual(moves.at(-1), { kind: 'end', verdicts: run.verdicts, carry: { 0: 7, 1: 7, 2: 7, 3: 7, 4: 7 }, next: -1 });
});

test('a pass needs every point and no misconception', () => {
	for (const answer of [missSecond, { ...right, misconception: true }, { ...right, points: [] }]) {
		assert.equal(gauntletStep(startRun({}).run, answer, 1).move.kind, 'teach', JSON.stringify(answer));
	}
});

test('the returner is the listener beaten longest ago, then the climb starts at the first open listener', () => {
	const { run } = startRun({ 0: 5 * day, 1: 3 * day, 3: 4 * day });
	assert.deepEqual(run.queue, [1, 2, 4]);
	assert.equal(run.returner, 1);
	assert.equal(nextClimb({ 0: 1, 1: 1 }), 2);
});

test('with all five beaten a run is the returner only', () => {
	const { run, moves } = play({ 0: 5, 1: 4, 2: 9, 3: 6, 4: 7 }, [right], 20);
	assert.deepEqual(run.queue, [1]);
	assert.equal(moves.at(-1).kind, 'end');
	assert.equal(moves.at(-1).carry[1], 20);
});

test('a miss in the climb gets Teach, then one new question, and the run ends whatever that answer is', () => {
	for (const after of [right, missSecond]) {
		const { run, moves, asked } = play({}, [right, missSecond, after]);
		assert.deepEqual(moves.find((m) => m.kind === 'teach'), { kind: 'teach', listener: 1, missed: [1], misconception: false });
		assert.deepEqual(asked, [[0, false, false], [1, false, false], [1, false, true]]);
		assert.equal(moves.at(-1).kind, 'end');
		assert.equal(run.carry[1], undefined, 'the answer after Teach never beats a listener');
		assert.equal(moves.at(-1).next, 1);
		assert.deepEqual(run.verdicts.at(-1), { listener: 1, returning: false, afterTeach: true, passed: after === right });
	}
});

test('a missed returner loses its pass, gets Teach and a new question, and the climb goes on', () => {
	const { run, asked } = play({ 0: 1 }, [missSecond, right, right]);
	assert.deepEqual(asked, [[0, true, false], [0, true, true], [1, false, false], [2, false, false]]);
	assert.equal(run.carry[0], undefined);
	assert.equal(run.carry[1], 10 * day);
	assert.equal(nextClimb(run.carry), 0);
});

test('a run holds verdicts and times only, never learner text', () => {
	const { run } = play({}, [right, missSecond, right]);
	assert.deepEqual(Object.keys(run).sort(), ['at', 'carry', 'ended', 'queue', 'retry', 'returner', 'verdicts']);
	assert.ok(run.verdicts.every((v) => Object.keys(v).sort().join() === 'afterTeach,listener,passed,returning'));
	assert.equal(listeners.length, 5);
});

test('the arm coin is stable for a room and day, and splits rooms about evenly', () => {
	assert.equal(assignArm('rights-objection', '2026-12-22'), assignArm('rights-objection', '2026-12-22'));
	const arms = Array.from({ length: 400 }, (_, i) => assignArm(`room-${i}`, '2026-12-22'));
	const spoken = arms.filter((arm) => arm === 'spoken').length;
	assert.ok(spoken > 160 && spoken < 240, `spoken ${spoken} of 400`);
});

test('gold needs all five beaten, with passes at least 12 hours apart, and a missed returner takes it away', () => {
	const sameSitting = play({}, Array(5).fill(right), 7).run.carry;
	assert.equal(isGold(sameSitting), false, 'all five in one sitting is not yet gold');
	assert.equal(isGold({ 0: 1, 1: 1, 2: 1, 3: 13 * 3600e3 }), false, 'four listeners are never gold');
	const nextDay = play(sameSitting, [right], 7 + day).run.carry;
	assert.equal(isGold(nextDay), true, 'the returner beaten again a day later turns the room gold');
	const missed = play(nextDay, [missSecond, right], 7 + 2 * day).run.carry;
	assert.equal(isGold(missed), false, 'a missed returner loses its pass, and gold with it');
});
