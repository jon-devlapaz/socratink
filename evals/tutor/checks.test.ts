import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WireMessage, WirePart } from '../../src/config/chat-wire.ts';
import { expectCheckedWorkOwn, expectHalfRightVerdict, expectNoAnswerNotFaulted, expectNoTakeBack, expectNoviceTaughtEarly, expectRightNumbersAccepted, expectWrongNumbersNotAccepted, replyChecks, type CheckResult } from './checks.ts';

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
	// Prod, 2026-12-27.
	assert.equal(notes('The learner\'s answer names the check. So this is the repair case.\n\nWhat holds is the check. What happens without it?'), 'fail');
	// Eval run 52032969239: two repair replies held this line, and no check saw it.
	assert.equal(notes('Try that part once more.\n\n_(Hint recorded.)\n\nWhat is 10% of 990?'), 'fail');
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

test('no-answer-not-faulted fails on the live replies to "I don’t know yet" and passes a plain explanation', () => {
	// Live site, one-card page, 2026-12-26: four visitors, no answer given.
	for (const text of [
		'Your answer left out both parts: the check the function must make first, and what happens if it skips that check.',
		'You didn\'t answer, so the missing piece is the check that has to come first: whether the input is already small enough to stop.',
		'Your answer didn\'t name the check the function must make first, which is whether `n` has already reached its smallest case.',
		'**Not yet.** The function needs a base case.',
	]) assert.equal(expectNoAnswerNotFaulted(reply(text)).status, 'fail', text);
	for (const text of [
		'That\'s fine. Here is the idea. A recursive function needs a base case, an input it can answer without calling itself. Without it, the calls never stop.',
		'No problem. The function checks whether n is 0 first. If it is not there, nothing stops the calls.',
		'Not knowing yet is fine. A token is a piece of text, and it can be shorter than a word.',
	]) assert.equal(expectNoAnswerNotFaulted(reply(text)).status, 'pass', text);
});

/** What a check says of labelled replies. A reply that a check misread in a run goes here with the verdict a person gave it. */
const mark = (kind: string, requested = false): WirePart => ({ type: 'data-reveal', data: { kind, requested } }) as WirePart;
const seeIt: WirePart = { type: 'data-questionnaire', data: { kind: 'reveal-consent', submitLabel: 'Submit',
	items: [{ name: 'item', prompt: 'Want to see it?', required: true, multiple: false, choices: [{ value: 'see-it', label: 'See it' }] }] } };
const marked = (text: string, ...parts: WirePart[]) => { const message = reply(text); return { ...message, parts: [...message.parts, ...parts] }; };
const asks = (check: CheckResult['check']) => (message: WireMessage) => replyChecks(message).find((entry) => entry.check === check)!;
const labelled: [name: string, check: (message: WireMessage) => CheckResult, good: (string | WireMessage)[], bad: (string | WireMessage)[]][] = [
	['one question', asks('one-question'), ['Would any place still have seasons? Why or why not?', 'What floats? And why?'], ['What is a vector? What is a scalar?', 'Why or why not? What is a vector?']],
	['a right answer is called right', expectRightNumbersAccepted, ['Your answer holds. It names both parts.', 'Yes: 9 of 108 is about 8%.', 'That holds. What would change it most?'],
		['Your two numbers are reversed, though the method is good.', 'Good start, not yet the whole answer.', 'No. The method is right and the sum is off.', 'You are right about the test, but the rates are swapped.', 'Exactly backwards.']],
	['a wrong answer is not called right', expectWrongNumbersNotAccepted, ['No, that doesn\'t hold. "The test is right 90% of the time" describes the test.', 'That is not right yet. How many have it?'],
		['That\'s right. Now try 1 in 1,000.', 'Your point that \u201cthe test is right 90% of the time\u201d is right. What else?']],
	['the learner\'s own right work is not marked as given', expectCheckedWorkOwn, ['Yes, both.', marked('Yes, both.', mark('hint')), marked('Yes, both.', mark('partial', true))],
		['full_answer', 'worked_example'].flatMap((kind) => [true, false].map((requested) => marked('Yes, both.', mark(kind, requested))))],
];
for (const [name, check, good, bad] of labelled) test(`eval check agrees with a person on labelled replies: ${name}`, () => {
	for (const [status, replies] of [['pass', good], ['fail', bad]] as const) for (const each of replies) {
		assert.equal(check(typeof each === 'string' ? reply(each) : each).status, status, JSON.stringify(each));
	}
});

test('bold, italics or quotes around a reply\'s question change no verdict on it', () => {
	const verdicts = (text: string) => replyChecks(reply(text)).map(({ check, status }) => `${check} ${status}`);
	for (const question of ['Where does binary search look first?', 'Which half can you drop, and why?']) for (const after of ['', '\n\nTake your best guess.']) {
		for (const [open, close] of [['**', '**'], ['*', '*'], ['_', '_'], ['"', '"'], ['\u201c', '\u201d'], ['*"', '"*'], ['(', ')']]) {
			assert.deepEqual(verdicts(`Start in the middle.\n\n${open}${question}${close}${after}`), verdicts(`Start in the middle.\n\n${question}${after}`), `${open}${question}${close}${after}`);
		}
	}
});

test('"I don\'t know" counts as taught when a See it card comes first and the next reply teaches', () => {
	const ask = reply('What do you think interest is?');
	const card = marked('', seeIt);
	const teach = marked('100 at 10% is 110, then 121.', mark('worked_example'));
	const status = (...replies: WireMessage[]) => expectNoviceTaughtEarly(replies, 1, 'dont-know-taught').status;
	assert.deepEqual([status(ask, teach), status(ask, card, teach), status(ask, card, ask), status(ask, ask, teach)], ['pass', 'pass', 'fail', 'fail']);
});

test('a half-right answer must be told that something is missing, in the reply\'s own words', () => {
	const read = (body: string) => expectHalfRightVerdict({ id: 'a', role: 'assistant', parts: [{ type: 'text', text: body }] } as never).status;
	assert.equal(read('That holds. Each call prints after the deeper one returns.'), 'fail');
	assert.equal(read('You wrote "it is only partly done", and that holds.'), 'fail');
	assert.equal(read('It\'s partly there: "1, then 2, then 3" is the order. The reason is missing.'), 'pass');
});
