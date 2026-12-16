import assert from 'node:assert/strict';
import test from 'node:test';
import type { WireMessage } from '../../src/config/chat-wire.ts';
import { transcriptLines } from './run.ts';
import type { Turn } from './scenarios.ts';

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

// Grade-first run 2 (2026-12-16): 2 replies disagreed with the stored grade, and the log could not say if the grade had
// reached the tutor in time. Each tutor line now says how the grade made before the reply ended.
test('the run log says for each graded reply if the grade came in time', () => {
	const said = (id: string): WireMessage => ({ ...reply('Yes.'), submissionId: id }) as WireMessage;
	const turns: Turn[] = [
		{ learner: 'One.', outcome: 'completed', reply: said('s1') },
		{ learner: 'Two.', outcome: 'completed', reply: said('s2') },
		{ learner: 'Can I get a hint?', outcome: 'completed', reply: said('s3') },
	];
	const waits = [{ submissionId: 's1', ms: 937, status: 'graded' }, { submissionId: 's2', ms: 4000, status: 'late' }];
	assert.deepEqual(transcriptLines({ turns }, waits).filter((line) => /tutor/u.test(line)), [
		'  1 tutor (grade before reply: graded, 937 ms): Yes.',
		'  2 tutor (grade before reply: late, 4000 ms): Yes.',
		'  3 tutor: Yes.',
	]);
});
