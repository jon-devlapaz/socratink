import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Check } from './skill-map.ts';
import { taughtThenRight } from './taught-then-right.ts';

// Failure cases: a helped answer counted as the learner's own, a diagnostic or bare card pick
// counted, a same-day answer counted as a later one, a corrected judgment counted twice, and a
// later lucky retry hiding a first later miss.
const day1 = Date.parse('2026-12-03T15:00:00Z');
const hour = 60 * 60 * 1000;
let calls = 0;

function check(roomId: string, hoursIn: number, fields: Partial<Check> = {}): Check {
	calls += 1;
	return { roomId, kind: 'explain', unprompted: false, aided: false, result: 'correct', response: 'free', early: false,
		submissionId: `s${calls}`, callId: `c${calls}`, turn: calls, at: new Date(day1 + hoursIn * hour).toISOString(), ...fields };
}

describe('taughtThenRight', () => {
	it('counts a helped room the learner got right unhelped the next day', () => {
		const checks = [check('moon', 0, { aided: true }), check('moon', 0.1), check('moon', 24)];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 1, triedLater: 1, rightLater: 1 });
	});

	it('leaves out rooms that never got help, and answers given before the help', () => {
		const checks = [check('shore', 0), check('moon', 1), check('moon', 2, { aided: true })];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 0, triedLater: 0, rightLater: 0 });
	});

	it('does not count helped answers, diagnostics or bare card picks as the learner\'s own', () => {
		const checks = [check('moon', 0, { aided: true }), check('moon', 24, { aided: true }),
			check('moon', 25, { kind: 'placement' }), check('moon', 26, { response: 'card' })];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 0, triedLater: 0, rightLater: 0 });
		assert.equal(taughtThenRight([...checks, check('moon', 27, { response: 'card', reasoned: true })]).rightLater, 1);
	});

	it('scores the first later try, so a second attempt cannot hide a miss', () => {
		const checks = [check('moon', 0, { aided: true }), check('moon', 24, { result: 'wrong' }), check('moon', 24.1)];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 0, triedLater: 1, rightLater: 0 });
	});

	it('keeps a same-day answer out of the later count', () => {
		const checks = [check('moon', 0, { aided: true }), check('moon', 11)];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 1, triedLater: 0, rightLater: 0 });
		assert.equal(taughtThenRight(checks, 10 * hour).rightLater, 1);
	});

	it('reads a corrected judgment once, as corrected', () => {
		const first = check('moon', 24);
		const checks = [check('moon', 0, { aided: true }), first, { ...first, callId: 'fix', result: 'wrong' as const }];
		assert.deepEqual(taughtThenRight(checks), { helped: 1, rightSameSitting: 0, triedLater: 1, rightLater: 0 });
	});
	it('in the seen view, code\'s own help counts, and a check without it falls back to aided', () => {
		const taught = check('tide', 0, { seenHelp: true });
		const later = check('tide', 20, { seenHelp: false });
		assert.deepEqual(taughtThenRight([taught, later]), { helped: 0, rightSameSitting: 0, triedLater: 0, rightLater: 0 });
		assert.deepEqual(taughtThenRight([taught, later], undefined, 'seen'), { helped: 1, rightSameSitting: 0, triedLater: 1, rightLater: 1 });
		assert.deepEqual(taughtThenRight([check('moon', 0, { aided: true }), check('moon', 20)], undefined, 'seen'),
			{ helped: 1, rightSameSitting: 0, triedLater: 1, rightLater: 1 });
	});
});
