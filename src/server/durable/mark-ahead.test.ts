import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Check } from '../../learning/skill-map.ts';
import type { Step } from '../../learning/step.ts';
import type { Snapshot } from './contract.ts';
import { storedMark, waitForMark } from './mark-ahead.ts';

const due = { kind: 'due-check', roomId: 'base-case', title: 'Base case', later: 1, question: 'When does it stop?', keyIdeas: ['At n = 0'] } as unknown as Step;
const state = (...texts: string[]) => ({ revision: 1, messages: [], submissions: texts.map((text, index) =>
	({ id: `s${index}`, text, step: due, ...(index < texts.length - 1 ? { outcome: 'failed' } : {}) })) }) as unknown as Snapshot;
const check = { submissionId: 's0', roomId: 'base-case', later: 1, kind: 'recall', result: 'partial', misconception: 'Stops at 1' } as unknown as Check;

test('the stored mark goes to the answer it was given for, and to the same words sent again', () => {
	const mark = { result: 'partial', misconception: 'Stops at 1' };
	assert.deepEqual(storedMark(state('At one'), [check]), mark);
	assert.deepEqual(storedMark(state('At one', ' At  one\n'), [check]), mark);
	assert.equal(storedMark(state('At one', 'At zero'), [check]), undefined, 'other words were never marked');
	assert.equal(storedMark(state('At one'), [{ ...check, later: 0 }]), undefined, 'an earlier check of this room is not this one');
});

test('a mark that is late, missing or unreadable is never told', async () => {
	const read = async () => ({ result: 'correct' }) as const;
	assert.equal((await waitForMark(Promise.resolve(), read)).ahead.status, 'marked');
	const late = await waitForMark(new Promise(() => {}), read, 5);
	assert.deepEqual([late.mark, late.ahead.status], [undefined, 'late']);
	assert.equal((await waitForMark(Promise.resolve(), async () => undefined)).ahead.status, 'none');
	const failed = await waitForMark(Promise.resolve(), async () => { throw new Error('the database is away'); });
	assert.deepEqual([failed.mark, failed.ahead.status], [undefined, 'failed']);
});
