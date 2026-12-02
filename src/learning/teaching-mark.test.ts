import assert from 'node:assert/strict';
import test from 'node:test';
import { formatQuestionnaireAnswers, questionnaireAnswerPrefix, type QuestionnaireDefinition } from '../questionnaire.ts';
import { withRevealConsent } from '../server/durable/reveal-consent.ts';
import type { ProductMessage, Snapshot } from '../server/durable/contract.ts';
import { saysNoIdea, statementWords, teachingMark } from './teaching-mark.ts';

// Paid eval transcripts, hand read 2026-12-02: the tutor taught in 52 of 140 replies and marked 13 of them.
// 44 of 103 replies to a See it click showed the answer with no reveal recorded.
const tides = 'The Moon pulls on the whole Earth, but it pulls hardest on the side facing it. '
	+ 'The ocean on that side is pulled toward the Moon a little more than the solid Earth is, so the water piles up into a bulge. '
	+ 'On the far side the solid Earth is pulled away from the water, so a second bulge forms there. '
	+ 'As the Earth turns, a beach passes through both bulges each day, which is why most places get two high tides. '
	+ 'What would you expect to happen to a beach halfway between the two bulges?';
const noIdea = "I don't know, I have never studied this.";
const mark = (learnerText: string, replyText: string, extra = {}) => teachingMark({ learnerText, replyText, marked: false, ...extra });

test('an explanation after "I don\'t know" is recorded as teaching without the tutor', () => {
	assert.deepEqual(mark(noIdea, tides), { kind: 'partial' });
	assert.deepEqual(mark('no idea', tides), { kind: 'partial' });
});

test('a question, short feedback or a skill map after "I don\'t know" is not teaching', () => {
	assert.equal(mark(noIdea, 'That is fine. Guessing is welcome here. What do you think pulls on the ocean?'), undefined);
	const questions = Array.from({ length: 12 }, (_, i) => `Question ${i + 1}: what happens to the water at the beach next?`).join(' ');
	assert.equal(mark(noIdea, questions), undefined);
	const map = '```text\n' + Array.from({ length: 30 }, (_, i) => `Room ${i + 1} gravity pull [##--] 2`).join('\n') + '\n```\nWhich room first?';
	assert.equal(mark(noIdea, map), undefined);
});

test('an attempt is not "no idea", so a long reply to it is left to the tutor', () => {
	assert.equal(mark('So the water moves toward the Moon?', tides), undefined);
	assert.equal(saysNoIdea("I don't know exactly, but I think the Moon pulls the water toward it and the Sun does a bit as well."), false);
	assert.equal(saysNoIdea(`${questionnaireAnswerPrefix} I don't know`), false);
});

test('the reply to See it carries the reveal the learner agreed to', () => {
	assert.deepEqual(mark('See it', tides, { sawIt: { kind: 'full_answer', target: 'two bulges' } }),
		{ kind: 'full_answer', target: 'two bulges', requested: true });
	assert.equal(mark('See it', 'Before I show it, what is your best guess?', { sawIt: { kind: 'full_answer' } }), undefined);
});

test('a reply the tutor marked, even as a hint, keeps its own mark', () => {
	assert.equal(teachingMark({ learnerText: noIdea, replyText: tides, marked: true }), undefined);
});

test('statement words leave out questions, fences and quotes', () => {
	assert.equal(statementWords('Good. Why does halving help?\n> quoted line here\n```\ncode words here\n```'), 1);
});

const user = (submissionId: string, text: string): ProductMessage => ({ role: 'user', submissionId, text });
const reply = (submissionId: string, text: string, data?: ProductMessage['data']): ProductMessage =>
	({ role: 'assistant', submissionId, text, ...(data ? { data } : {}) });
const snapshot = (messages: ProductMessage[]): Snapshot => ({ revision: 1, messages,
	submissions: [...new Set(messages.map((message) => message.submissionId))].map((id) => ({ id, text: '', outcome: 'completed' as const })) });

test('the learner-visible conversation records unmarked teaching after "I don\'t know"', () => {
	const shown = withRevealConsent(snapshot([user('1', 'Help me understand tides.'), reply('1', 'What do you think causes them?'),
		user('2', noIdea), reply('2', tides)]), new Set());
	assert.deepEqual(shown.messages.map((message) => message.data?.reveal), [undefined, undefined, undefined, [{ kind: 'partial' }]]);
});

test('the learner-visible conversation records the answer shown after See it', () => {
	const hidden = reply('2', 'The answer is two bulges.', { reveal: [{ kind: 'full_answer', target: 'two bulges' }] });
	const first = withRevealConsent(snapshot([user('1', 'Tides?'), reply('1', 'What causes them?'), user('2', 'The wind.'), hidden]), new Set(['2']));
	const card = first.messages.at(-1)?.data?.questionnaire?.[0] as QuestionnaireDefinition;
	assert.equal(card.kind, 'reveal-consent');
	const seeIt = formatQuestionnaireAnswers(card, [{ name: 'item', values: ['see-it'] }]);
	const shown = withRevealConsent(snapshot([user('1', 'Tides?'), reply('1', 'What causes them?'), user('2', 'The wind.'), hidden,
		user('3', seeIt), reply('3', tides)]), new Set(['2', '3']));
	assert.deepEqual(shown.messages.at(-1)?.data?.reveal, [{ kind: 'full_answer', target: 'two bulges', requested: true }]);
	assert.equal(shown.messages.at(-1)?.text, tides, 'the answer shows with no second card');
});
