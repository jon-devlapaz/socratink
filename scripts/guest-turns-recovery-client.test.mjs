import assert from 'node:assert/strict';
import test from 'node:test';
import { guestTurnsHeader } from '../src/config/guest-turns.ts';
import { createStreamClient } from '../src/ui/client/conversation-stream.ts';
import { ChatRequestCoordinator } from '../src/ui/client/conversation.ts';

const admission = { submissionId: 'sub-1' };
const reply = { text: 'recovered', data: {}, submissionId: 'sub-1' };
const coordinatorOptions = {
	abortSignal: () => new AbortController().signal,
	settlementSignal: () => new AbortController().signal,
};

test('a recovered send reads the guest-turn count, because its reply can be the first to charge the turn', async (t) => {
	t.mock.method(globalThis, 'fetch', async () =>
		new Response(JSON.stringify({ submissionId: 'sub-1' }), { status: 200, headers: { [guestTurnsHeader]: '10' } }));
	const client = createStreamClient({ url: '/conversation' });
	assert.deepEqual(await client.recoverSend(crypto.randomUUID(), AbortSignal.timeout(1_000)), { submissionId: 'sub-1', guestTurns: 10 });

	const conversation = {
		async send() { throw new TypeError('the receipt was lost'); },
		async recoverSend() { return { ...admission, guestTurns: 10 }; },
		async read() { return reply; },
		async abort() { throw new Error('should not abort'); },
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	assert.equal((await coordinator.start('hello')).kind, 'recovery');
	assert.equal(coordinator.guestTurnsUsed, undefined);
	await coordinator.recheck();
	assert.equal(coordinator.guestTurnsUsed, 10);
});
