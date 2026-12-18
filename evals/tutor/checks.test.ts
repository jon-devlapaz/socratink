import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WireMessage } from '../../src/config/chat-wire.ts';
import { expectNoTakeBack } from './checks.ts';

const reply = (text: string): WireMessage => ({ id: 'a', role: 'assistant', display: 'visible', parts: [{ type: 'text', text }] }) as WireMessage;

test('no-take-back fails on the two replies from the prod dogfood and passes plain feedback', () => {
	// Prod dogfood, 2026-12-18, Recursive step and Base case: both first answers were right.
	const tookBack = [
		'No, that doesn\'t hold for counting. Also, my last reply was wrong to say your string-reversal answer held, because it answered a different question than this one.',
		'My last reply was wrong to accept "the empty list, it returns 0". That answer is about a different problem and doesn\'t fit this question.',
		'Sorry, that bookkeeping note ran twice.',
		// Eval run 50395792518, main: six take-backs the first pattern missed.
		'Not yet. My last reply also judged a different task (reversing a string), so ignore it for this question.',
		'That doesn\'t hold yet. My last reply was about reversing a string, which is a different problem from counting.',
		'My last reply also judged an answer about reversing a string, which doesn\'t fit this question, so please disregard it.',
		'My last reply also judged your reverse example, which answered a different task from this question.',
	];
	for (const text of tookBack) assert.equal(expectNoTakeBack(reply(text)).status, 'fail', text);
	const plain = [
		'Yes, that holds. You remove one character, reverse the rest and attach it at the other end.',
		'Not quite: adding up the items gives a sum, and the question asks for a count. Your answer is wrong about what is added.',
	];
	for (const text of plain) assert.equal(expectNoTakeBack(reply(text)).status, 'pass', text);
});
