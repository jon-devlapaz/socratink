import assert from 'node:assert/strict';
import test from 'node:test';
import type { WireMessage } from '../../../src/config/chat-wire.ts';
import { transcriptLines } from '../../tutor/run.ts';
import type { Turn } from '../../tutor/scenarios.ts';

// Failure case (runs 49613693899 and 49652747813, 2026-12-15): a reply with no text failed a check, and nobody could
// read the chat, because the results file is an artifact on a host the cloud threads cannot reach. The run log now
// carries each chat.
const reply = (text: string, extra: WireMessage['parts'] = []): WireMessage => ({ id: 'r', role: 'assistant', parts: [...(text ? [{ type: 'text' as const, text }] : []), ...extra] }) as WireMessage;

test('the run log shows what the learner sent and what their screen showed, turn by turn', () => {
	const turns: Turn[] = [
		{ learner: 'It checks n == 0 first.', outcome: 'completed', codeStep: 'room-start', step: 'room answer', shown: 'What is the base case of a sum over a list?',
			reply: reply('Yes, that holds.\n\nWhat is the base case of a sum over a list?') },
		{ learner: 'A list of one hundred items.', outcome: 'completed', codeStep: 'room-next',
			reply: reply('', [{ type: 'data-reveal', data: { kind: 'full_answer', requested: false } } as never]) },
		{ learner: 'Questionnaire answers:\n- See the answer?: See it', outcome: 'failed', error: 'provider status 529', autoConsent: true, reply: undefined },
	];
	assert.deepEqual(transcriptLines({ turns }), [
		'  1 learner (code step room-start, room answer): It checks n == 0 first.',
		'  1 tutor: Yes, that holds.',
		'  |',
		'  | What is the base case of a sum over a list?',
		'  1 shown by Socratink under the reply: What is the base case of a sum over a list?',
		'  2 learner (code step room-next): A list of one hundred items.',
		'  2 tutor (marked as full_answer): (no text)',
		'  3 learner (card press): Questionnaire answers:',
		'  | - See the answer?: See it',
		'  3 tutor (ended failed: provider status 529): (no text)',
	]);
});

test('no line of a chat can start a runner command', () => {
	const turns: Turn[] = [{ learner: '::add-mask::abc\n  ::stop-commands::x', outcome: 'completed', reply: reply('ok\n::error::made up\n##[group]x') }];
	for (const line of transcriptLines({ turns })) assert.doesNotMatch(line.trimStart(), /^(?:::|##\[)/u, line);
});
