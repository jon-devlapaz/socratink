import assert from 'node:assert/strict';
import test from 'node:test';
import { askAgain, assignArm, gauntletStep, listeners, startRun } from '../src/learning/gauntlet.ts';

// Failure cases: a run passes an answer with a missed point, a misconception or help seen; a miss ends the
// run instead of teaching and asking again; the ask-again answer counts; "heard wrong" fails an answer or
// loops forever; the run stores learner text; the coin lets a reload re-roll the arm.
const right = { kind: 'answer', points: [true, true], misconception: false, helpSeen: false };
const missSecond = { kind: 'answer', points: [true, false], misconception: false, helpSeen: false };

function runThrough(answers) {
	let { run, move } = startRun('typed');
	const moves = [move];
	for (const answer of answers) {
		({ run, move } = gauntletStep(run, answer));
		moves.push(move);
		if (move.kind === 'teach') {
			move = askAgain(run);
			moves.push(move);
		}
	}
	return { run, moves };
}

test('five right first tries end the run with every listener passed, in order', () => {
	const { run, moves } = runThrough(Array(5).fill(right));
	assert.equal(run.ended, true);
	assert.deepEqual(moves.filter((move) => move.kind === 'ask').map((move) => move.listener), listeners.map((l) => l.id));
	assert.deepEqual(moves.at(-1), { kind: 'end', firstTries: listeners.map((l) => ({ listener: l.id, passed: true })) });
});

test('a pass needs every point, no misconception and no help seen in the run', () => {
	for (const answer of [missSecond, { ...right, misconception: true }, { ...right, helpSeen: true }, { ...right, points: [] }]) {
		const { move } = gauntletStep(startRun('spoken').run, answer);
		assert.equal(move.kind, 'teach', JSON.stringify(answer));
	}
});

test('a miss teaches the missed points, asks the same listener again, then the run goes on', () => {
	const { run, moves } = runThrough([right, missSecond, right, right, right, right]);
	assert.deepEqual(moves.slice(1, 4), [
		{ kind: 'ask', listener: 'friend', retry: false },
		{ kind: 'teach', listener: 'friend', missed: [1] },
		{ kind: 'ask', listener: 'friend', retry: true },
	]);
	assert.equal(run.ended, true);
	assert.deepEqual(run.firstTries.map((t) => t.passed), [true, false, true, true, true]);
});

test('only the first try counts: a right ask-again does not turn a miss into a pass', () => {
	const { run } = runThrough([missSecond, right, right, right, right, right]);
	assert.equal(run.firstTries[0].passed, false);
	assert.equal(run.firstTries.length, 5);
});

test('"I don\'t know" teaches and asks again; it does not end the run', () => {
	const { run, moves } = runThrough([{ kind: 'dontKnow' }, right, right, right, right, right]);
	assert.deepEqual(moves[1], { kind: 'teach', listener: 'child', missed: [] });
	assert.equal(run.ended, true);
});

test('"heard wrong" asks once more ungraded; a second one is graded as heard', () => {
	let { run } = startRun('spoken');
	let move;
	({ run, move } = gauntletStep(run, { kind: 'heardWrong' }));
	assert.deepEqual(move, { kind: 'sayAgain', listener: 'child' });
	assert.equal(run.firstTries.length, 0);
	({ run, move } = gauntletStep(run, { kind: 'heardWrong' }));
	assert.equal(move.kind, 'teach');
	assert.deepEqual(run.firstTries, [{ listener: 'child', passed: false }]);
});

test('a run holds verdicts only, never learner text', () => {
	const { run } = runThrough([right, { ...missSecond, text: 'my words' }, right]);
	assert.doesNotMatch(JSON.stringify(run), /my words/u);
});

test('an ended run refuses another answer', () => {
	const { run } = runThrough(Array(5).fill(right));
	assert.throws(() => gauntletStep(run, right), /ended/u);
});

test('the coin is stable for a room and day and splits rooms near half and half', () => {
	assert.equal(assignArm('rights-objection', '2026-12-22'), assignArm('rights-objection', '2026-12-22'));
	const arms = Array.from({ length: 400 }, (_, i) => assignArm(`room-${i}`, '2026-12-22'));
	const spoken = arms.filter((arm) => arm === 'spoken').length;
	assert.ok(spoken > 160 && spoken < 240, `spoken ${spoken} of 400`);
});
