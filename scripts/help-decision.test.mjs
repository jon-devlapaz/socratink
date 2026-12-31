import assert from 'node:assert/strict';
import test from 'node:test';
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
		roomCredit: 'helped', schedule: 'helped', mark: 'helped', journalEvidence: 'helped', northStarGraded: 'own',
	});
	for (const [reader, decision] of Object.entries(unsureCounts)) {
		assert.equal(helpedFor(reader, { aided: false, seenHelp: true }), decision === 'helped');
		assert.equal(helpedFor(reader, { aided: true, seenHelp: false }), true);
		assert.equal(helpedFor(reader, { aided: false }), false);
	}
});

