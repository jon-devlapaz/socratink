import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Message } from '@earendil-works/pi-ai';
import type { Step } from '../../learning/step.ts';
import { createCardHelpContext } from './card-help-context.ts';
import { inputKind } from './contract.ts';

// Prod dogfood, 2026-12-18 (Recursive step): the tutor said "Yes, that holds" to a right first answer, then on the
// second question wrote "my last reply was wrong to say your string-reversal answer held". Its request for the second
// question held the first answer and that reply, and no word of the question they belonged to.
const first = { question: 'How would you reverse a string recursively?', keyIdeas: ['reverse the rest'] };
const second = { question: 'How would you count the items in a list recursively?', keyIdeas: ['count the rest'] };
const user = (content: string, timestamp: number): Message => ({ role: 'user', content, timestamp });
const entry = (id: number, message: Message, step: Step) => ({ id, kind: inputKind, model: [message], data: { step } });

/** The tutor's request for the current learner message. */
async function requestFor(earlier: { message: Message; step: Step }[], current: { message: Message; step: Step }): Promise<readonly Message[]> {
	const entries = [...earlier, current].map(({ message, step }, at) => entry(at + 1, message, step));
	const api = { entries: async () => ({ items: entries.toReversed(), next: undefined }) };
	const messages = [...earlier.flatMap(({ message }): Message[] => [message, { role: 'assistant', content: [{ type: 'text', text: 'Yes, that holds.' }], timestamp: message.timestamp + 1 } as never]), current.message];
	return (await createCardHelpContext()(messages, entries.at(-1) as never, api as never, {} as never))?.messages ?? messages;
}

/** The system note in that request. */
async function noteFor(earlier: { message: Message; step: Step }[], current: { message: Message; step: Step }): Promise<string> {
	const note = (await requestFor(earlier, current)).find((message) => message.role === 'system');
	return typeof note?.content === 'string' ? note.content : '';
}

describe('the request for a later written question', () => {
	const a1 = user('reverse "bc" to get "cb" then put the "a" at the end', 1000);
	const a2 = user('you just add up the items in the list?', 2000);
	const start: Step = { kind: 'room-start', roomTitle: 'Recursive step', canDo: 'write the recursive step', move: 'teach', ...first, placed: [], next: second };
	const next: Step = { kind: 'room-next', roomTitle: 'Recursive step', open: second };

	it('pairs the earlier answer with the written question it answered', async () => {
		const note = await noteFor([{ message: a1, step: start }], { message: a2, step: next });
		assert.ok(note.includes(`Earlier user message 1 was the learner's answer to this written question, which Socratink showed outside your messages: "${first.question}"`), note);
		assert.ok(note.includes(second.question), 'the current question is still named');
	});

	it('says when an earlier message was not an answer to the question then open', async () => {
		const hint = user('Can I get a hint?', 1500);
		const note = await noteFor([{ message: a1, step: start }, { message: hint, step: { kind: 'room-help', roomTitle: 'Recursive step', open: second } }], { message: a2, step: next });
		assert.ok(note.includes(`Earlier user message 2 came while this written question was open, and was not an answer to it: "${second.question}"`), note);
	});

	it('names no pairing when two earlier messages cannot be told apart', async () => {
		const note = await noteFor([{ message: a1, step: start }, { message: a1, step: next }], { message: a2, step: next });
		assert.ok(!note.includes('Earlier user message'), note);
	});
});
