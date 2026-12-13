import assert from 'node:assert/strict';
import test from 'node:test';
import { auditRows } from '../experiments/2026-12-12-help-marking.mjs';
import { helpOf, helpedFor, unsureCounts } from '../src/learning/help.ts';

test('the stored grade takes precedence, including on legacy checks without seenHelp', () => {
	for (const aided of [false, true]) {
		assert.equal(helpOf({ aided }), aided ? 'helped' : 'own');
		assert.equal(helpOf({ aided, seenHelp: false }), aided ? 'helped' : 'own');
		assert.equal(helpOf({ aided, seenHelp: true }), aided ? 'helped' : 'unsure');
	}
});

test('each reader has an explicit policy for uncertain evidence', () => {
	assert.deepEqual(unsureCounts, {
		roomCredit: 'own', schedule: 'helped', mark: 'own', journalEvidence: 'helped', northStarGraded: 'own',
	});
	for (const [reader, decision] of Object.entries(unsureCounts)) {
		assert.equal(helpedFor(reader, { aided: false, seenHelp: true }), decision === 'helped');
		assert.equal(helpedFor(reader, { aided: true, seenHelp: false }), true);
		assert.equal(helpedFor(reader, { aided: false }), false);
	}
});

test('Experiment 1: all 16 cases in each grader mode preserve the six reader decisions', async () => {
	// Pin today's behavior, not the labels. Step 2 will change the policy and these expectations.
	// Columns: map, schedule, journal label, journal growth, graded, seen. H helped, I independent, X excluded.
	const expected = {
		'G-miss': [
			'IIIIII', 'IIIIII', 'IHIHIH', 'IHIHIH', 'HHHHHH', 'IIIIII', 'HHHHHH', 'HHHHHH',
			'IIIIII', 'IHIHIH', 'IIIIII', 'XXXXXX', 'XXXXXX', 'HHHHHH', 'IIIIII', 'HHHHHH',
		],
		'G-catch': [
			'HHHHHI', 'HHHHHI', 'HHHHHH', 'HHHHHH', 'HHHHHH', 'HHHHHI', 'HHHHHH', 'HHHHHH',
			'IIIIII', 'IHIHIH', 'IIIIII', 'XXXXXX', 'XXXXXX', 'HHHHHH', 'HHHHHI', 'HHHHHH',
		],
	};
	const rows = await auditRows();
	for (const [mode, outcomes] of Object.entries(expected)) {
		assert.deepEqual(rows.filter((row) => row.mode === mode).map((row) => [row.n, row.values.join('')]),
			outcomes.map((value, index) => [index + 1, value]), mode);
	}
});
