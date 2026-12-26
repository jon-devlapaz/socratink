import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { unfinishedReplyFromHistory } from '../src/ui/client/conversation.ts';
import { ChatApiError, ChatTurnError } from '../src/config/chat-wire.ts';
import { learnerMessageLengthError } from '../src/config/chat-message.ts';
import { guestCardGrace, guestTurnLimit, guestTurnsHeader } from '../src/config/guest-turns.ts';
import { ChatRequestCoordinator, chatRequestControls, chatTurnErrorMessage, guestRetryRefused, guestTurnsNotice, guestTurnsSpent, unsettledSubmissionFromHistory } from '../src/ui/client/conversation.ts';
import { createStreamClient } from '../src/ui/client/conversation-stream.ts';

describe('learnerMessageLengthError', () => {
	for (const length of [16_000, 16_001]) {
		it(`a message with ${length} characters`, () => {
			const expected = length === 16_001 ? 'That message is 16,001 characters. Keep it under 16,000 characters.' : undefined;
			assert.equal(learnerMessageLengthError('é'.repeat(length)), expected);
		});
	}
});

describe('chatRequestControls', () => {
	const ready = { busy: false, composerLocked: false, startOverDisabled: false };
	const busy = { busy: true, composerLocked: true, startOverDisabled: true };
	const locked = { busy: false, composerLocked: true, startOverDisabled: false };
	for (const [name, state, expected] of [
		['idle', { kind: 'idle' }, ready],
		['waiting', { kind: 'waiting', text: 'Hello' }, busy],
		['outcome unknown', { kind: 'recovery', detail: 'Outcome unknown.', text: 'Hello' }, locked],
		['aborted', { kind: 'terminal', text: 'Hello', outcome: 'aborted', detail: 'Canceled.' }, ready],
		['guest allowance used', { kind: 'terminal', text: 'Hello', outcome: 'not-admitted', code: 'guest_turn_limit', detail: 'Limit reached.' }, locked],
		['guest card grace only', { kind: 'terminal', text: 'Hello', outcome: 'not-admitted', code: 'guest_card_only', detail: 'Card only.' }, locked],
	]) {
		it(name, () => assert.deepEqual(chatRequestControls(state), expected));
	}
});

// A guest sees how many turns are left before the sign-in wall (#185).
describe('guestTurnsNotice', () => {
	const idle = { kind: 'idle' };
	const usedUp = 'You’ve used your guest turns.';
	for (const [name, used, state, expected] of [
		['not a guest, or no turn yet', undefined, idle, ''],
		['many turns left', guestTurnLimit - 4, idle, ''],
		['three left', guestTurnLimit - 3, idle, '3 guest turns left.'],
		['one left', guestTurnLimit - 1, idle, '1 guest turn left.'],
		['none left', guestTurnLimit, idle, usedUp],
		['a card answered in grace', guestTurnLimit + 3, idle, usedUp],
		['the sign-in prompt already shows', guestTurnLimit, { kind: 'terminal', text: 'Hello', outcome: 'not-admitted', code: 'guest_turn_limit', detail: 'Limit.' }, ''],
	]) {
		it(name, () => assert.equal(guestTurnsNotice(used, state), expected));
	}
});

// The page learns the count as it loads, so a reload or a new topic at the limit shows sign-in before any send (#393).
describe('history tells the used guest turns', () => {
	const snapshot = { v: 1, conversationId: 'c', messages: [], settlements: [] };
	for (const [name, status, header, expected] of [
		['a saved conversation', 200, '20', [20]],
		['a new conversation the server does not hold', 404, '20', [20]],
		['a registered learner, also one who signed in while this page was open', 200, undefined, [undefined]],
		['a header that is no count', 200, 'many', [undefined]],
		['a read that failed tells nothing', 500, undefined, []],
	]) {
		it(name, async (t) => {
			t.mock.method(globalThis, 'fetch', async () => Response.json(status === 200 ? snapshot : { error: { type: 'not_found' } },
				{ status, headers: header ? { [guestTurnsHeader]: header } : {} }));
			const heard = [];
			const read = createStreamClient({ url: '/conversation' }).history({ onGuestTurns: (used) => heard.push(used) });
			if (status === 200) assert.deepEqual(await read, snapshot);
			else await assert.rejects(read, ChatApiError);
			assert.deepEqual(heard, expected);
		});
	}
});

// The last guest turn ends on sign-in, before the learner writes an answer that would be refused (UX dogfood, Dec 4).
describe('guestTurnsSpent', () => {
	const idle = { kind: 'idle' };
	for (const [name, used, state, expected] of [
		['not a guest, or no turn yet', undefined, idle, false],
		['one turn left', guestTurnLimit - 1, idle, false],
		['every turn used', guestTurnLimit, idle, true],
		['every turn used, reply just completed', guestTurnLimit, { kind: 'completed', text: 'Hello', reply: { text: 'Hi', data: {}, submissionId: 's1' } }, true],
		['the last reply is still coming', guestTurnLimit, { kind: 'waiting', text: 'Hello' }, false],
		['the refused send already shows its own prompt', guestTurnLimit, { kind: 'terminal', text: 'Hello', outcome: 'not-admitted', code: 'guest_turn_limit', detail: 'Limit.' }, false],
		['the last reply failed', guestTurnLimit, { kind: 'terminal', text: 'Hello', outcome: 'failed', detail: 'Failed.' }, true],
		['the last reply stopped, its turn not given back', guestTurnLimit, { kind: 'terminal', text: 'Hello', outcome: 'aborted', detail: 'Stopped.' }, true],
		['the last reply stopped, its turn given back', guestTurnLimit - 1, { kind: 'terminal', text: 'Hello', outcome: 'aborted', detail: 'Stopped.' }, false],
	]) {
		it(name, () => assert.equal(guestTurnsSpent(used, state), expected));
	}
});

// Send again stood beside "You've used your guest turns", and the server refused it (#393).
describe('guestRetryRefused', () => {
	const failed = (text) => ({ kind: 'terminal', text, outcome: 'failed', detail: 'Failed.' });
	const cardAnswer = 'Questionnaire answers:\n- Which step?: Check';
	for (const [name, used, state, expected] of [
		['not a guest', undefined, failed('Hello'), false],
		['a turn left', guestTurnLimit - 1, failed('Hello'), false],
		['typed words, every turn used', guestTurnLimit, failed('Hello'), true],
		['a card answer the server still admits', guestTurnLimit + guestCardGrace - 1, failed(cardAnswer), false],
		['a card answer past the grace', guestTurnLimit + guestCardGrace, failed(cardAnswer), true],
		['a send that never arrived', guestTurnLimit, { ...failed('Hello'), outcome: 'not-admitted' }, false],
		['nothing to send again', guestTurnLimit, { kind: 'idle' }, false],
	]) {
		it(name, () => assert.equal(guestRetryRefused(used, state), expected));
	}
});

describe('chatTurnErrorMessage', () => {
	const setupMessage = 'Socratink can’t reply right now. Try again later.';
	for (const [name, error, expected] of [
		['provider error', new Error('provider rejected'), 'provider rejected'],
		['nested setup error', new ChatApiError(503, { error: { type: 'inference_unconfigured', message: 'ignored' } }), setupMessage],
		// A status code never reaches the learner (copy audit, 2026-12-14); the error keeps it in `status`.
		['a refused request with no message', new ChatApiError(502, '<html>Bad gateway</html>'), 'Check your connection and try again.'],
		['flat setup error', { body: { type: 'inference_unconfigured' } }, setupMessage],
		['a failed turn with a detail', new ChatTurnError({ submissionId: '13', failure: 'failed', error: 'The model request could not complete.' }), 'The model request could not complete.'],
		['a failed turn without a detail', new ChatTurnError({ submissionId: '13', failure: 'failed' }), 'The reply could not finish.'],
		['a missing terminal event', new ChatTurnError({ submissionId: '13', failure: 'terminal_event_missing' }), 'The reply stopped before it finished.'],
		['empty response', null, 'Wait a moment, then send it again.'],
		['non-object body', { body: 'unavailable' }, 'Wait a moment, then send it again.'],
		['invalid error type', { body: { error: { type: 42 } } }, 'Wait a moment, then send it again.'],
	]) {
		it(name, () => assert.equal(chatTurnErrorMessage(error), expected));
	}
});

describe('unsettledSubmissionFromHistory', () => {
	const earlier = { role: 'user', submissionId: 's1', parts: [{ type: 'text', text: 'Earlier' }] };
	const latest = { role: 'user', submissionId: 's2', parts: [
		{ type: 'text', text: 'First line' }, { type: 'data-reveal', data: {} }, { type: 'text', text: 'Second line' },
	] };
	for (const [name, messages, settlements, expected] of [
		['empty history', [], [], undefined],
		['message without a submission', [{ role: 'user', parts: [] }], [], undefined],
		['latest pending learner message', [earlier, latest], [], { submissionId: 's2', text: 'First line\n\nSecond line' }],
		['assistant text after a pending learner message', [earlier, { role: 'assistant', submissionId: 's1', parts: [] }], [], { submissionId: 's1', text: 'Earlier' }],
		['latest learner message has settled', [earlier, latest], [{ submissionId: 's2', outcome: 'completed' }], undefined],
	]) {
		it(name, () => assert.deepEqual(unsettledSubmissionFromHistory({ messages, settlements }), expected));
	}
});

describe('releaseFailedSend', () => {
	const options = { abortSignal: () => new AbortController().signal, settlementSignal: () => new AbortController().signal };
	it('lets go only a send that failed with no id, so the surface can read the conversation again', async () => {
		let fail;
		const conversation = {
			send() {
				return new Promise((_, reject) => { fail = reject; });
			},
			async read() {
				throw new Error('should not read');
			},
			async abort() {
				throw new Error('should not abort');
			},
		};
		const coordinator = new ChatRequestCoordinator(conversation, { ...options, settlementSignal: () => AbortSignal.abort() });
		const running = coordinator.start('hello');
		assert.equal(coordinator.releaseFailedSend(), false, 'a request that still waits is kept');
		assert.equal((await coordinator.cancel()).kind, 'recovery');
		assert.equal(coordinator.releaseFailedSend(), false, 'a send still in flight can still be admitted: it is kept');
		fail(new TypeError('Failed to fetch'));
		await Promise.resolve();
		await Promise.resolve();
		assert.equal(coordinator.releaseFailedSend(), true);
		assert.deepEqual(coordinator.state, { kind: 'idle' });
		assert.equal(coordinator.releaseFailedSend(), false);
		void running;

		const admitted = new ChatRequestCoordinator(conversation, options);
		admitted.hydrate('hello', 's1');
		assert.equal(admitted.releaseFailedSend(), false, 'a request with an id is read, never dropped');
	});
});

describe('unfinishedReplyFromHistory', () => {
	it('a restored stopped or failed reply can be sent again, as before the reload (#303)', async () => {
		const messages = [{ role: 'user', submissionId: 'sub-1', parts: [{ type: 'text', text: 'What is recursion?' }] },
			{ role: 'assistant', submissionId: 'sub-1', parts: [{ type: 'text', text: 'Start by picturing a ball.' }] }];
		const from = (...settlements) => unfinishedReplyFromHistory({ messages, settlements });
		assert.equal(from(), undefined, 'a reply still on its way is not one that stopped');
		assert.equal(from({ submissionId: 'sub-1', outcome: 'completed' }), undefined);
		assert.equal(from({ submissionId: 'sub-0', outcome: 'aborted' }), undefined, 'only the latest message counts');
		for (const [settlement, detail] of [
			[{ submissionId: 'sub-1', outcome: 'aborted' }, 'You stopped this reply.'],
			[{ submissionId: 'sub-1', outcome: 'failed', error: { message: 'Your message is saved. Try again.' } }, 'Your message is saved. Try again.'],
		]) {
			const sent = [];
			const coordinator = new ChatRequestCoordinator({
				async send({ message }) { sent.push(message.body); return { submissionId: 'sub-2' }; },
				async read() { return { submissionId: 'sub-2', text: 'It calls itself.', data: {} }; },
				async abort() { throw new Error('nothing to stop'); },
			});
			coordinator.beginRestore();
			coordinator.finishRestore({ text: 'What is recursion?', error: from(settlement) });
			assert.deepEqual(coordinator.state, { kind: 'terminal', text: 'What is recursion?', outcome: settlement.outcome, detail });
			assert.equal(chatRequestControls(coordinator.state).composerLocked, false);
			assert.equal(coordinator.canRestore, true, 'a reply another tab got can take its place');
			assert.equal((await coordinator.start('What is recursion?')).kind, 'completed');
			assert.deepEqual(sent, ['What is recursion?']);
		}
	});
});
