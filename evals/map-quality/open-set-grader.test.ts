import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decide, findCheck, staleIds, type Row } from './open-set-grader.ts';

const row = (question: string, kind: Row['kind'], grade: Row['grade'], n: number, results: Row['results'] = ['correct']): Row =>
	({ id: `${question}#${n}`, question, kind, expect: kind === 'near-miss' ? 'partial' : 'correct', results, grade });

test('every case names a live check, frozen at the text it was written for, with a control and a fair other answer', () => {
	const { questions, frozen } = JSON.parse(readFileSync('evals/map-quality/open-set-cases.json', 'utf8'));
	assert.deepEqual(staleIds(frozen), []);
	assert.deepEqual(Object.keys(frozen).sort(), Object.keys(questions).sort());
	assert.equal(Object.keys(questions).length, 8);
	for (const [id, cases] of Object.entries(questions) as [string, { kind: string }[]][]) {
		assert.ok(findCheck(id), id);
		assert.ok(cases.some((item) => item.kind === 'key') && cases.some((item) => item.kind === 'other'), `${id}: a control and a fair other answer`);
	}
});

// Astra's review (2026-12-19): the stale check only looked for "two", missing controls passed, and skipped grades or
// tied repeats still produced verdicts.
test('a changed prompt or key makes the cases stale, so they never test other text', () => {
	const fake = { m: { map: { goal: '', rooms: [], doors: [] }, rooms: [{ room: 'r', checks: [{ prompt: 'Name two things.', keyIdeas: ['a', 'b'] }] }] } };
	assert.deepEqual(staleIds({ 'm/r/Q1': { prompt: 'Name two things.', keyIdeas: ['a', 'b'] } }, fake as never), []);
	assert.deepEqual(staleIds({ 'm/r/Q1': { prompt: 'Name two things.', keyIdeas: ['a', 'c'] }, 'm/gone/Q1': { prompt: '', keyIdeas: [] } }, fake as never), ['m/r/Q1', 'm/gone/Q1']);
});

test('a fault needs every control graded correct and a fair other answer not; anything less is inconclusive', () => {
	const rows = [row('a', 'key', 'correct', 1), row('a', 'other', 'partial', 2), row('b', 'key', 'correct', 1), row('b', 'other', 'correct', 2),
		row('c', 'key', 'partial', 1), row('c', 'other', 'partial', 2), row('c', 'near-miss', 'correct', 3),
		row('d', 'other', 'partial', 1), row('e', 'key', 'correct', 1), row('e', 'other', null, 2, ['correct', 'partial', 'wrong'])];
	const decision = decide(rows);
	assert.deepEqual(decision.verdicts.map((item) => item.verdict), ['FAULT', 'no fault observed', 'inconclusive: a key control was not graded correct',
		'inconclusive: no control or no other answer', 'inconclusive: a grade had no majority']);
	assert.equal(decision.faults, 1);
	assert.deepEqual(decision.nearMissCredited, ['c#3']);
	assert.deepEqual(decision.flips, ['e#2']);
	assert.equal(decision.decides, true);
});

test('a skipped or failed grade means the run decides nothing', () => {
	assert.equal(decide([row('a', 'key', 'correct', 1, ['correct', 'skipped', 'correct'])]).decides, false);
	assert.deepEqual(decide([row('a', 'other', 'correct', 1, ['failed', 'correct', 'correct'])]).broken, ['a#1']);
});
