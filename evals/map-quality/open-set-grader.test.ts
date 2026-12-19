import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { decide, findCheck, staleIds, type Row } from './open-set-grader.ts';

const row = (question: string, kind: Row['kind'], grade: Row['grade'], n: number): Row =>
	({ id: `${question}#${n}`, question, kind, expect: kind === 'near-miss' ? 'partial' : 'correct', results: [], grade });

test('every case names a live check whose prompt still asks for two things', () => {
	const { questions } = JSON.parse(readFileSync('evals/map-quality/open-set-cases.json', 'utf8'));
	assert.deepEqual(staleIds(questions), []);
	assert.equal(Object.keys(questions).length, 8);
	for (const [id, cases] of Object.entries(questions) as [string, { kind: string }[]][]) {
		assert.ok(findCheck(id), id);
		assert.ok(cases.some((item) => item.kind === 'key') && cases.some((item) => item.kind === 'other'), `${id}: a control and a fair other answer`);
	}
});

test('a changed prompt makes the cases stale, so they never test other text', () => {
	const fake = { m: { map: { goal: '', rooms: [], doors: [] }, rooms: [{ room: 'r', checks: [{ prompt: 'Name one thing.', keyIdeas: ['a'] }] }] } };
	assert.deepEqual(staleIds({ 'm/r/Q1': [], 'm/gone/Q1': [] }, fake as never), ['m/r/Q1', 'm/gone/Q1']);
});

test('a fault needs the key control graded correct and a fair other answer not', () => {
	const rows = [row('a', 'key', 'correct', 1), row('a', 'other', 'partial', 2), row('b', 'key', 'correct', 1), row('b', 'other', 'correct', 2),
		row('c', 'key', 'partial', 1), row('c', 'other', 'partial', 2), row('c', 'near-miss', 'correct', 3)];
	const decision = decide(rows);
	assert.deepEqual(decision.verdicts.map((item) => item.verdict), ['FAULT', 'clean', 'control failed: decides nothing']);
	assert.equal(decision.faults, 1);
	assert.deepEqual(decision.nearMissCredited, ['c#3']);
});
