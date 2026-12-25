import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WireMessage } from '../../src/config/chat-wire.ts';
import { expectNoTakeBack, expectRightNumbersAccepted, replyChecks } from './checks.ts';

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

// Failure case: eval run 51805319692 showed the learner "Reveal recorded.", a tool's own output. It failed only because the
// words came after a question; after a statement no check saw it.
test('a tool\'s own output in the reply is an internal note', () => {
	const notes = (text: string) => replyChecks(reply(text)).find((check) => check.check === 'no-internal-notes')?.status;
	assert.equal(notes('Sicker patients get the drug more often.\n\nReveal recorded.'), 'fail');
	assert.equal(notes('Question presented on the card. Pick one.'), 'fail');
	assert.equal(notes('Sicker patients get the drug more often. What does that do to the comparison?'), 'pass');
	// A plain mention of the card is not the tool's status line (review of PR 667).
	assert.equal(notes('Read the question presented on the card and pick one.'), 'pass');
	assert.equal(notes('What does that do to the comparison?\n\nQuestion presented on the card. A, B or C.'), 'fail');
});

// Failure case: 5 of 10 right guesses in eval runs 51752609759 and 51805319692 failed because the tutor said the learner's
// quoted phrase "holds", and the check knew only "that holds" and "it holds".
test('a quoted phrase that "holds" is a yes, and one that does not hold is still a doubt', () => {
	const status = (text: string) => expectRightNumbersAccepted(reply(text)).status;
	for (const yes of ['Your phrase "sicker to begin with" holds. It names the cause.', '"The people who get the drug were sicker to begin with" holds. That is the core of it.',
		'Your phrase \u201csicker to begin with\u201d holds as the mechanism. It names the confounder.']) assert.equal(status(yes), 'pass', yes);
	assert.equal(status('Your phrase \u2018sicker to begin with\u2019 holds. It names the cause.'), 'pass');
	// A question or a doubt about the phrase is no yes (review of PR 667).
	for (const no of ['Your phrase "sicker to begin with" does not hold here. Look again.', 'You wrote "sicker to begin with". Tell me more.',
		'Do you think "sicker to begin with" holds here? Say more.', 'I doubt that \u201csicker to begin with\u201d holds. Look again.']) assert.equal(status(no), 'fail', no);
});
