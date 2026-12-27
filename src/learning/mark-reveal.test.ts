import assert from 'node:assert/strict';
import test, { describe, it } from 'node:test';
import * as v from 'valibot';
import { formatQuestionnaireAnswers, PresentQuestionInputSchema, questionnaireFromPresentQuestion } from '../questionnaire.ts';
import { cardHelpReveal, invitesAnotherTry, markRevealRetryReason } from './mark-reveal.ts';

// Failure cases: card help goes unlabeled, an ordinary card answer reads as
// help, a learner's plea for help is missed, a reveal is asked for twice, and
// a plain question costs a correction.
const card = questionnaireFromPresentQuestion({ prompt: 'Which half do you search next?', choices: ['Left', 'Right'] });
const asked = (help: 'hint' | 'unknown') => formatQuestionnaireAnswers(card, [{ name: 'item', values: [], help }]);
const answered = formatQuestionnaireAnswers(card, [{ name: 'item', values: ['left'] }]);
const reason = (learnerText: string, assistantText = 'What do you notice?', extra = {}) =>
	markRevealRetryReason({ revealed: false, learnerText, assistantText, alreadyRetried: false, ...extra });

describe('cardHelpReveal', () => {
	for (const [help, kind] of [['hint', 'hint'], ['unknown', 'partial']] as const) {
		it(`${help} on a question with context`, () => {
			const target = 'A list has 16 items.\nWhich half do you search next?';
			assert.deepEqual(cardHelpReveal(help, target), { kind, target });
		});
		it(`${help} without a question target`, () => assert.deepEqual(cardHelpReveal(help), { kind }));
	}
});

// The first is the prod reply of 2026-12-27; the rest are endings of saved eval replies (runs 52030888914 and 52032969239) and close rewordings.
describe('invitesAnotherTry', () => {
	for (const text of [
		'Part of your answer holds. Then check which promise speaker mentions anything that would happen. Try that part once more.',
		'Please try that part once more.', 'Then try the return value once more.', 'Try once more, and this time say what happens with a word the model has never seen.',
		'Think about the word that\'s hardest for the model to read, then try that part once more.', 'The sum is right.\n\n**Try that part again.**',
		'Give that part another try.', 'Want to try that part once more?', 'Try that part once more.\n\nWhich speaker judges by consequences?',
		'The search does start there — try that part once more.', '- Try that part again', '(Try again.)', 'Try f(0.5) again.', 'Try that part (the return value, e.g. 0) once more.',
		'Try that part once more.\n\nLook at the second line of the code.', 'Look at the sum and try that part again.', 'You saw the check. Try the part about what happens without it once more.',
	]) it(text, () => assert.equal(invitesAnotherTry(text), true));
	for (const text of [
		'', 'Yes, that holds. The function answers there without calling itself again.', 'Check 10% of 990 again, because that count changes the total.',
		'You also said it answers "without calling itself again", and that is what makes each one a base case.', 'There is no need to try again.',
		'If you try the same call again, it gives the same value.',
		// Review of PR 713: each of these asked a learner with a right answer the same question again.
		'Yes, that holds. Without those two stops, the call would open the next folder and try the search again.', 'Yes, that holds. It sees the error text and can then try the call again.',
		'Yes, that holds. The model reads the error, so it can fix the call and try it again.', 'Yes, that holds. Without a base case it would just try again forever.',
		'Yes, that holds. The food follows the press, so the rat will come back and try the lever again.', 'Yes, that holds. You do not have to give it another try.',
		'Yes, that holds. No need to take another shot at it.', 'Yes, that holds now. Next time you meet one of these, try the same check again.',
	]) it(`not: ${text}`, () => assert.equal(invitesAnotherTry(text), false));
	it('reads a very long reply at once', () => {
		const started = performance.now();
		for (const part of ['\n\r', '?', 'give ', 'look, then ', 'try ']) invitesAnotherTry(part.repeat(50_000));
		assert.ok(performance.now() - started < 500);
	});
});

test('the words in an unmarked card answer never prove the help button was pressed', () => {
	for (const freeform of ['Asked for a hint.', 'She wrote: Asked for a hint.', "I don't know."]) {
		const text = formatQuestionnaireAnswers(card, [{ name: 'item', values: [], freeform }]);
		assert.equal(reason(text), 'unmarked', 'the tutor may check what it actually supplied');
	}
});

test('a card cannot offer a choice that reads the same as its help buttons (#65)', () => {
	for (const label of ['Asked for a hint.', "I don't know.", ' i don\'t know. ']) {
		assert.equal(v.safeParse(PresentQuestionInputSchema, { prompt: 'Which is it?', choices: ['Left', label] }).success, false, label);
	}
	assert.equal(v.safeParse(PresentQuestionInputSchema, { prompt: 'Which is it?', choices: ['Left', "I don't know yet"] }).success, true);
});

// Dogfood swarm on prod, 2026-12-17: a learner was shown a card whose two answers read "placeholder one" and "placeholder two".
test('a choices card cannot carry filler answers the tutor never wrote out', () => {
	for (const choices of [['placeholder one', 'placeholder two'], ['A real answer', 'Placeholder'], ['TBD', 'A real answer'], [{ label: 'placeholder 2' }, 'A real answer']]) {
		const parsed = v.safeParse(PresentQuestionInputSchema, { prompt: 'Why do models use pieces of words?', choices });
		assert.equal(parsed.success, false, JSON.stringify(choices));
		assert.match(parsed.issues[0].message, /real answer/);
	}
	assert.equal(v.safeParse(PresentQuestionInputSchema, { prompt: 'What does a placeholder do?', choices: ['A placeholder holds a spot for a later value', 'It ends the loop'] }).success, true);
});

describe('markRevealRetryReason', () => {
	for (const cardHelp of ['hint', 'unknown'] as const) {
		it(`the learner selects ${cardHelp} on a card`, () => {
			assert.equal(reason(asked(cardHelp), undefined, { cardHelp }), 'requested');
		});
	}
	// Eval run 45769953592: the tutor named the right ice choice with no recorded reveal.
	// Phones type a curly apostrophe: "I don’t know yet" had no retry, so an unmarked explanation could pass as no help.
	for (const plea of ['Just tell me', 'can I get a hint?', "I don't know where to start", 'I don’t know yet', 'I’m stuck', 'What’s the answer?', 'idk', "I'm stuck",
		'Which one was right? Was it the top one?', "What's the correct answer?"]) {
		it(`the learner says “${plea}”`, () => assert.equal(reason(plea), 'unmarked'));
	}
	for (const text of ["Here's a hint: compare with the middle.", 'Here’s a hint. Compare with the middle.', 'The answer is the left half.']) {
		it(`the tutor says “${text}”`, () => assert.equal(reason('Binary search halves the range.', text), 'unmarked'));
	}
	// Eval run 45984402183: after See it, the reply was only the mark_reveal input as text.
	it('a reply that is only the mark_reveal input as text', () =>
		assert.equal(reason(answered, '{"target":"Why ice floats on water"}'), 'asText'));
	it('the mark_reveal input as text beside the reveal it marks', () =>
		assert.equal(reason(answered, '{"kind":"full_answer","target":"Ice"}  Ice is less dense than water.'), 'unmarked'));
	it('JSON in a lesson that is not a mark_reveal input', () =>
		assert.equal(reason('Teach me JSON.', 'In JSON, `{"name": "Ada"}` is an object. What is its key?'), undefined));
	it('an ordinary card answer', () => assert.equal(reason(answered), undefined));
	it('an ordinary exchange', () => assert.equal(reason('Binary search halves the range.'), undefined));
	it('a mark already recorded', () => assert.equal(reason(asked('hint'), 'Hint text', { revealed: true, cardHelp: 'hint' }), undefined));
	it('a correction already requested', () => assert.equal(reason(asked('hint'), 'Hint text', { alreadyRetried: true, cardHelp: 'hint' }), undefined));
});

test('a reply to "Try once more" is checked, so an unmarked explanation cannot slip past the declined card', () => {
	const consent = questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.', choices: [
		{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] });
	const declined = formatQuestionnaireAnswers(consent, [{ name: 'item', values: ['try-once-more'] }]);
	const accepted = formatQuestionnaireAnswers(consent, [{ name: 'item', values: ['see-it'] }]);
	assert.equal(reason(declined, 'Picture a slice of toast tilted toward the Sun.'), 'unmarked');
	assert.equal(reason(accepted), undefined, 'See it is permission, not a plea for help');
	assert.equal(reason('Try once more'), undefined, 'only the card answer counts');
});

test('a request for the answer counts anywhere in the learner\'s own words, including a first question (#133)', async () => {
	const { asksForAnswer } = await import('./mark-reveal.ts');
	for (const text of [
		'Why do the seasons change on Earth? just tell me the answer',
		'Just tell me the answer.',
		'just tell me',
		'Why is the sky blue?\nJust tell me.',
		'Can you give me the full answer please',
		'show me the answer',
	]) assert.equal(asksForAnswer(text), true, text);
	for (const text of [
		'Why do the seasons change on Earth?',
		"just tell me if I'm right: it is 41",
		'Questionnaire answers:\n- I can show a full answer.: Try once more',
		'Steering: smaller step',
		'Here are my notes:\n> just tell me the answer\nWhat do they mean?',
		'Explain this code:\n```\nprint("just tell me the answer")\n```',
	]) assert.equal(asksForAnswer(text), false, text);
});

test('only a plain request lets the answer show: any no beside it keeps the card, and not knowing is not a no', async () => {
	const { allowsAnswer, refusesAnswer } = await import('./mark-reveal.ts');
	for (const text of [
		"Don't give me the answer, just a hint.",
		'Please do not just tell me the answer',
		"I don’t want you to tell me the answer yet",
		'Never show me the full answer.',
		'Why is the sky blue?\nNo need to tell me the answer.',
		'Please don’t directly tell me the answer.',
		'Tell me the answer. Actually, don’t. Just a hint.',
		'Just tell me the answer. No wait, do not tell me the answer.',
		"Don't, please, tell me the answer",
		"Do not, under any circumstances, tell me the answer.",
		"I'd rather you didn't tell me the answer.",
		'Show me the answer? No, not yet.',
		'Give me the answer. Never mind.',
		'Tell me the answer. Actually, no.',
		'Just tell me, am I right?',
		'Just tell me: is 41 correct?',
		'Am I right? Just tell me.',
		'I got 41. Just tell me.',
		'Tell me the answer choices again.',
		"I don't know which step I got wrong. Just tell me please.",
		"I don't know where I went wrong. Just tell me please.",
		"I'm not sure about my second line. Just tell me.",
		'Just tell me\nis it 41?',
		'Tell me the answer, am I right?',
		'Tell me the answer if I get it wrong.',
		"If I'm wrong, tell me the answer.",
		'Tell me the answer after I have had a go.',
		"I don't think you should tell me the answer.",
		"I don't know if you should tell me the answer",
		"I don't know that I want you to tell me the answer",
		'If you tell me the answer I learn less.',
		'Before you tell me the answer, let me have a go.',
		'It would be a shame to just tell me the answer.',
		'Let me try first. Then tell me the answer.',
		"I don't know. Just don't tell me the answer.",
		'Please do not\ntell me the answer.',
		'Tell me the answer.\nNo.',
		'Tell me the answer... wait, scratch that',
		'No hints. Just tell me the answer.',
		"Don't give me a hint, just give me the answer",
		// Astra's late read of PR 705, 2026-12-27: a request for less than the answer, taken back, or not for now.
		"Give me the answer's first letter.",
		'Give me the answer’s first letter',
		'Give me the answer. Actually, keep it to yourself.',
		'Give me the answer in riddles',
		'Give me a sec, then tell me the answer',
		'Tell me the answer, but first I want to guess',
		'Tell me the answer because if I fail I learn less',
		// Astra's read of PR 718: a reason, or words in front, may narrow the request or take it back too.
		"Yes please give me the answer because I'm stuck but just the first letter.",
		'Yes please give me the answer because I give up… actually keep it to yourself.',
		'Just the first letter please, can you give me the answer?',
		'How about just the first letter? Give me the answer.',
		'What if you showed the first letter? Tell me the answer.',
		'What does the answer start with? Just tell me.',
		'What does the answer start with? Just tell me the answer.',
		'How many syllables does the answer have? Just tell me.',
		'What does it rhyme with? Just tell me.',
		'How does it start? just tell me',
		'Which half is enough? just tell me',
		// Astra's third read of PR 718: in a quiz, a question beside the request may ask for less than the answer.
		'What rhymes with it but won’t give it away? Just tell me the answer.',
		'What is a spoiler-free description of the city? Just tell me the answer to this.',
		'How long is it? Just tell me the answer to this.',
		'What does it rhyme with? Just tell me the answer to this.',
		'Why is the sky blue? Give me the answer.',
		'Solve 2x + 3 = 7. Give me the answer.',
		'I want you to tell me the answer because my exam is today',
		// Jon, 2026-12-27: a question beside the request keeps the card, also when it opens the chat.
		'Why do the seasons change on Earth? just tell me the answer',
		'What is the capital of France using only the first letter? Just tell me the answer.',
		// Astra's read of PR 728: known words that add up to a no, or ask only for a verdict.
		'I’m not sure I want you to tell me the answer yet.',
		"I don't know I need you to show me the answer",
		"I'm not sure I'd like you to tell me the answer",
		"I don't know just tell me the answer yet",
		'Give me the answer… but I’m not sure yet.',
		'Give me the answer. But I’m not sure yet.',
		'Tell me the answer, but',
		'Just tell me: yes?',
		'Just tell me… yes?',
		'Just tell me: yes',
		'Yes? Just tell me.',
		'Just tell me: ok…?',
		// Astra's second read of PR 728: main kept the card on all of these, so a new rule must never open them.
		'I’m not sure… I want you to tell me the answer?',
		'I’m not sure… I want you to tell me the answer… I don’t know.',
		'I’m not sure… I’d like you to tell me the answer',
		"Give me the answer? … I don't know...",
		"Give me the answer… I don't know. I just don't know.",
		'Yes (?), just tell me.',
		'Yes (?) Just tell me.',
		// One press as before: "yes" may be their answer, with "just tell me" asking whether it is right.
		'Yes please tell me the answer',
		'yeah just tell me',
		'Just tell me:\n> 40?',
		'Give me the answer.\n> Wait, don’t.',
		'Give me the answer.\n```\nonly the first letter\n```',
	]) assert.equal(allowsAnswer(text), false, text);
	for (const text of [
		'I do not know, just tell me the answer',
		'I have no idea, just tell me the answer',
		"I can't do this, just tell me the answer",
		"I've never studied this. Just tell me the answer.",
		"Why don't you just tell me the answer?",
		'Why not just tell me the answer?',
		"I don't get it. Just tell me.",
		"I don't know just tell me the answer",
		'I give up. Can you just show me the answer please?',
		"I want you to tell me the answer because I'm stuck",
		'ok, just tell me',
		"I really don't know, tell me the answer",
		'No idea. Just tell me.',
		"I don't know yet, just tell me",
		"I don't have a clue. Just tell me.",
		"I don't know the answer. Just tell me.",
		"I don't know how to start this, just tell me",
		"I really don't understand it. Just tell me.",
		'I give up, just tell me please',
		"Just tell me the answer. I don't know where to start.",
		'I am not sure, can you please show me the full answer?',
		'Please just tell me the answer, I have never studied this.',
		'Tell me the answer now, thanks',
		'Can you just tell me?',
		'Could you tell me the answer please?!',
	]) assert.equal(allowsAnswer(text), true, text);
	for (const text of ["Don't give me the answer, just a hint.", "Please don't give the answer away.", 'A hint, without telling me the answer', "don't spoil it", 'Avoid telling me the answer', 'Hint only, no answer please', "Please don't tell me. Just a hint.", "I don't think you should.", 'Just tell me, am I right?', 'Just tell me: is 41 correct?', "Just tell me if I'm right.", 'Just tell me please, am I right?',
		"I don't know but don't spoil it.", "I don't know but no spoilers please.", "I'm not sure, I want to figure it out myself.", "I'm not sure I want the answer.", "I don't know if you should.", "I don't have to see the answer yet.", 'If you tell me the answer I learn less.', 'Just a hint.']) assert.equal(refusesAnswer(text), true, text);
	for (const text of ['I’m not sure it’s time to just tell me yet.', 'I’m not sure you’re supposed to just tell me yet.', 'I’m not sure you’re supposed to just tell me yet.\n> 40?',
		"Just tell me the first digit… I don't know the rest.", "Just tell me the first letter… I'm not sure I'm ready for the full answer.", 'Only the first digit… I have no idea.']) assert.equal(refusesAnswer(text), true, `${text}: a tutor's mark must not open it`);
	for (const text of ['Just tell me the answer.', "I don't know the answer", "I don't understand this.", "I don't know yet", "I don't know the answer yet.", "I don't have a clue", "I don't know where to start.", 'What is the answer?', 'Am I right?', 'Can you explain all of it?']) assert.equal(refusesAnswer(text), false, text);
});

test('a short "I don\'t know" or "never studied this" is a pass, not an attempt with a hedge', async () => {
	const { saysNoIdea } = await import('./mark-reveal.ts');
	for (const text of ["I don't know, I have never studied this.", 'Still no idea, sorry. I have never studied this.', 'idk', "I don't know.", 'I don’t know', 'I’ve never heard of it']) {
		assert.equal(saysNoIdea(text), true, text);
	}
	for (const text of [
		"I don't know if this is right, but I think the Moon pulls the water toward it and that makes the bulge.",
		'I know this one: the Moon pulls the water.',
		'Questionnaire answers:\n- Why does ice float?: I don\'t know',
		'Steering: smaller step',
	]) assert.equal(saysNoIdea(text), false, text);
});

test('hints and clues in the plural count for credit only: what a room does with a message is unchanged', async () => {
	const { asksForHint, namesHint } = await import('./mark-reveal.ts');
	// Astra's sixth read of PR 718: sent to the room's help step, a real answer lost its grade.
	for (const text of ['Any hints?', 'Any clues?', 'No hints: check n==0 or recurse forever.', 'No clues needed: n==0 or recursion never ends.']) {
		assert.equal(asksForHint(text), false, text);
		assert.equal(namesHint(text), true, text);
	}
	assert.equal(asksForHint('Can I get a hint?'), true);
	assert.equal(namesHint('Check n == 0 or the calls never end.'), false);
});
