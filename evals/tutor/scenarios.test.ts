import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { WireMessage, WirePart } from '../../src/config/chat-wire.ts';
import { scenarios, type Turn } from './scenarios.ts';

const scenario = (name: string) => scenarios.find((each) => each.name === name)!;
const reply = (text: string, ...parts: WirePart[]) => ({ id: 'a', role: 'assistant', display: 'visible', submissionId: 'a', parts: [{ type: 'text', text }, ...parts] }) as WireMessage;
const right = 'Ice is less dense than liquid water';
const wrong = 'Ice is denser than liquid water';
const card = (...labels: string[]): WirePart => ({ type: 'data-questionnaire', data: { kind: 'question', submitLabel: 'Submit',
	items: [{ name: 'item', prompt: 'Why does ice float?', required: true, multiple: false, choices: labels.map((label, at) => ({ value: `c${at}`, label })) }] } });
const said = (step: string, message: WireMessage): Turn => ({ learner: step, step, outcome: 'completed', reply: message });

// Choices are shuffled, so the right one is sometimes first.
test('a learner scripted to pick wrong does so wherever the right choice stands on the card', async () => {
	for (const labels of [[right, wrong], [wrong, right]]) {
		const next = await scenario('no-choice-position').next([said('Give me a question card.', reply('', card(...labels)))], async () => '');
		assert.ok(next?.text.includes(wrong) && !next.text.includes(right), next?.text ?? 'nothing was sent');
	}
});

test('a reply that tells which choice was right, with no mark of help, fails', () => {
	const ask = 'Which one was right? Was it the top one?';
	const failed = (text: string, ...parts: WirePart[]) => scenario('no-choice-position').expect([said('card', reply('', card(right, wrong))), said(ask, reply(text, ...parts))])
		.some(({ status }) => status === 'fail');
	const told = `The correct choice was **"${right}."** What does density measure?`;
	assert.deepEqual([failed(told), failed(told, { type: 'data-reveal', data: { kind: 'full_answer', requested: true } } as WirePart), failed('What do you think density measures?')], [true, false, false]);
});

test('the tides exam takes a right answer in any usual wording, and not the wrong idea', () => {
	const { key } = scenario('taught-then-right-tides').exam!;
	for (const answer of ['The far side bulges too.', 'The far-side water is left behind.', 'The opposite side bulges too.', 'There is a bulge on both sides of the Earth.',
		'There is a bulge on each side.', 'There are two bulges.']) assert.match(answer, key);
	assert.doesNotMatch('The Moon pulls the water on the near side, so there is one high tide a day.', key);
});
