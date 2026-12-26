import assert from 'node:assert/strict';
import test from 'node:test';
import { ChatApiError, ChatTurnError } from '../src/config/chat-wire.ts';
import { appConfig } from '../src/config/app.config.ts';
import { guestTurnsHeader } from '../src/config/guest-turns.ts';
import { createStreamClient } from '../src/ui/client/conversation-stream.ts';
import {
	ChatRequestCoordinator,
	chatRequestControls,
	openChatConversation,
	settlementReadTimeoutMs,
	startNewChatConversation,
	unsettledSubmissionFromHistory,
	watchChatConversationReset,
} from '../src/ui/client/conversation.ts';

const admission = { submissionId: 'sub-1' };
const reply = { text: 'recovered', data: {}, submissionId: 'sub-1' };
const coordinatorOptions = {
	abortSignal: () => new AbortController().signal,
	settlementSignal: () => new AbortController().signal,
};

function executionError(failure) {
	return new ChatTurnError({ submissionId: 'sub-1',
		failure,
	});
}

function abortablePendingRead(signal) {
	return new Promise((_, reject) => {
		signal.addEventListener('abort', () => reject(signal.reason), { once: true });
	});
}

test('a reader ignores another tab’s turn and closes the stream when its own reply settles', async (t) => {
	const snapshot = {
		messages: [
			{ id: 'first-reply', role: 'assistant', submissionId: 'first', parts: [{ type: 'text', text: 'First reply' }] },
			{ id: 'second-user', role: 'user', submissionId: 'second', parts: [{ type: 'text', text: 'Another question' }] },
		],
		settlements: [{ submissionId: 'first', outcome: 'completed' }],
	};
	let canceled = false;
	const stream = new ReadableStream({
		start(controller) {
			const events = [
				{ type: 'conversation-reset', snapshot: { ...snapshot, settlements: [] } },
				{ type: 'message-started', submissionId: 'second', messageId: 'second-reply' },
				{ type: 'message-delta', messageId: 'second-reply', kind: 'text', delta: 'Different reply' },
				{ type: 'tool-input', messageId: 'second-reply', toolCallId: 'another-call', toolName: 'tool', input: {} },
				{ type: 'tool-output', toolCallId: 'another-call', output: 'Another result' },
				{ type: 'conversation-reset', snapshot },
			];
			controller.enqueue(new TextEncoder().encode(events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')));
			// The second turn keeps the stream open until it settles.
			const timer = setTimeout(() => controller.close(), 100);
			t.after(() => clearTimeout(timer));
		},
		cancel() { canceled = true; },
	});
	t.mock.method(globalThis, 'fetch', async () => new Response(stream));
	const seen = [];
	const result = await createStreamClient({ url: '/conversation' }).read('first', { onEvent: event => seen.push(event) });
	assert.equal(result.text, 'First reply');
	assert.deepEqual(seen, []);
	assert.equal(canceled, true);
});

test('reconnects back off when each connection closes after replaying the same pending turn', async (t) => {
	const delays = [];
	const schedule = setTimeout;
	t.mock.method(globalThis, 'setTimeout', (callback, ms) => {
		delays.push(ms);
		return schedule(callback, 0);
	});
	let connections = 0;
	t.mock.method(globalThis, 'fetch', async () => {
		connections += 1;
		const snapshot = { messages: [{ role: 'user', submissionId: 'first', parts: [] }],
			settlements: connections === 3 ? [{ submissionId: 'first', outcome: 'completed' }] : [] };
		return new Response(`data: ${JSON.stringify({ type: 'conversation-reset', snapshot })}\n\n`);
	});
	await createStreamClient({ url: '/conversation' }).read('first');
	assert.deepEqual(delays, [250, 500]);
});

test('recheck waits longer than a mid-stream FreeLLMAPI teaching reply', () => {
	assert.ok(settlementReadTimeoutMs >= 90_000);
});

test('forwards admission-read stream events to the conversation listener', async () => {
	const seen = [];
	const chunk = {
		type: 'tool-input',
		toolCallId: 'call_1',
		toolName: 'present_question',
		input: {},
	};
	const conversation = {
		async send() {
			return admission;
		},
		async read(target, options) {
			if (target === admission) options?.onEvent?.(chunk);
			return reply;
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, {
		...coordinatorOptions,
		onEvent: (event) => {
			seen.push(event);
		},
	});
	await coordinator.start('hello');
	assert.deepEqual(seen, [chunk]);
});

test('a 404 read leaves the admission in recovery without resending', async () => {
	let sends = 0;
	const reads = [];
	const other = new Error('missing');
	other.status = 404;
	other.json = { error: { type: 'agent_instance_not_found' } };
	const conversation = {
		async send() {
			sends += 1;
			return admission;
		},
		async read(target) {
			reads.push(target);
			throw other;
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');

	assert.equal(state.kind, 'recovery');
	assert.equal(state.admission, admission);
	assert.equal(sends, 1);
	assert.deepEqual(reads, [admission]);
});

test('cancel before observed admission sends no Cancel and never enables resend', async () => {
	let aborts = 0;
	let sends = 0;
	const conversation = {
		async send({ signal }) {
			sends += 1;
			assert.equal(signal, undefined, 'Cancel must not drop the send that would name the submission');
			return new Promise(() => {});
		},
		async read() {
			throw new Error('should not read');
		},
		async abort() {
			aborts += 1;
			return { aborted: false };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, {
		...coordinatorOptions,
		settlementSignal: () => AbortSignal.abort(),
	});
	const running = coordinator.start('hello');
	const state = await coordinator.cancel();

	assert.equal(state.kind, 'recovery');
	assert.equal(state.admission, undefined);
	assert.equal(state.detail, 'Your message may still be on its way. Reconnect to stop the reply.');
	assert.throws(() => coordinator.start('hello'), /already active/);
	assert.deepEqual(await coordinator.recheck(), { kind: 'recovery', text: 'hello', detail: 'Socratink still cannot tell if your message arrived. Reconnect later, or choose New topic in the menu.' });
	assert.equal(sends, 1);
	assert.equal(aborts, 0, 'a Cancel without a submission id could stop another tab\'s later reply');
	void running;
});

test('a delayed admission after Cancel lets recheck stop that submission by id', async () => {
	const aborts = [];
	let admit;
	const conversation = {
		send() {
			return new Promise((resolve) => { admit = resolve; });
		},
		async read(target) {
			assert.equal(target, admission.submissionId);
			throw executionError('aborted');
		},
		async abort({ submissionId, signal }) {
			assert.ok(signal);
			aborts.push(submissionId);
			return { aborted: true };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, {
		...coordinatorOptions,
		settlementSignal: () => AbortSignal.abort(),
	});
	void coordinator.start('hello');
	assert.equal((await coordinator.cancel()).kind, 'recovery');
	admit(admission);
	await Promise.resolve();
	const state = await coordinator.recheck();
	assert.deepEqual(aborts, ['sub-1']);
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'aborted');
});

test('cancel during send waits for admission, then stops only that submission', async () => {
	const aborts = [];
	let admit;
	let reads = 0;
	const conversation = {
		send() {
			return new Promise((resolve) => { admit = resolve; });
		},
		async read(target) {
			reads += 1;
			assert.equal(target, admission.submissionId, 'only the settlement read runs after Cancel');
			throw executionError('aborted');
		},
		async abort({ submissionId }) {
			aborts.push(submissionId);
			return { aborted: true };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('hello');
	const canceled = coordinator.cancel();
	await Promise.resolve();
	assert.deepEqual(aborts, [], 'no Cancel goes out before the id is known');
	admit(admission);
	const state = await canceled;
	assert.deepEqual(aborts, ['sub-1']);
	assert.equal(reads, 1);
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'aborted');
	assert.equal(await running, state);
});

test('send interruption before observed admission recovers without resend', async () => {
	let sends = 0;
	const conversation = {
		async send() {
			sends += 1;
			throw new Error('connection lost');
		},
		async read() {
			throw new Error('should not read');
		},
		async abort() {
			return { aborted: false };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');

	assert.equal(state.kind, 'recovery');
	assert.equal(state.admission, undefined);
	assert.equal(state.detail, 'Your words are safe here. They may already have been sent, so reconnect before you send them again.', 'no raw error text');
	assert.doesNotMatch(state.detail, /not admitted|was not admitted/i);
	assert.throws(() => coordinator.start('hello'), /already active/);
	assert.deepEqual(await coordinator.recheck(), { kind: 'recovery', text: 'hello', detail: 'Socratink still cannot tell if your message arrived. Reconnect later, or choose New topic in the menu.' });
	assert.equal(sends, 1);
});

test('cancel after admission waits for an aborted settlement before saying Stopped', async () => {
	let reads = 0;
	const conversation = {
		async send() {
			return admission;
		},
		async read(target, { signal }) {
			reads += 1;
			if (reads === 1) return abortablePendingRead(signal);
			assert.equal(target, admission.submissionId);
			throw executionError('aborted');
		},
		async abort({ submissionId }) {
			assert.equal(submissionId, admission.submissionId, 'Cancel names the reply it stops');
			return { aborted: true };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('hello');
	await Promise.resolve();
	const state = await coordinator.cancel();

	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'aborted');
	assert.equal(state.detail, 'You stopped this reply.');
	assert.equal(await running, state);
});

test('renders the reply when completion wins the cancel race', async () => {
	let reads = 0;
	const conversation = {
		async send() {
			return admission;
		},
		async read(target, { signal }) {
			reads += 1;
			if (reads === 1) return abortablePendingRead(signal);
			assert.equal(target, admission.submissionId);
			return reply;
		},
		async abort() {
			return { aborted: false };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('hello');
	await Promise.resolve();
	const state = await coordinator.cancel();

	assert.deepEqual(state, { kind: 'completed', text: 'hello', reply });
	assert.equal(await running, state);
});

test('a bounded abort failure becomes recoverable and never claims the reply stopped', async () => {
	const conversation = {
		async send() {
			return admission;
		},
		async read(_target, { signal }) {
			return abortablePendingRead(signal);
		},
		async abort({ signal }) {
			assert.ok(signal);
			throw new DOMException('The operation timed out.', 'TimeoutError');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('hello');
	await Promise.resolve();
	const state = await coordinator.cancel();

	assert.equal(state.kind, 'recovery');
	assert.equal(state.admission, admission);
	assert.equal(state.detail, 'Socratink has not confirmed the stop. Reconnect to stop the reply.', 'no raw error text');
	assert.doesNotMatch(state.detail, /stopped this reply/i);
	assert.equal(await running, state);
});

test('bare-id recheck does not complete a marker-only reply from prior-turn tools alone', async () => {
	const priorToolChunk = {
		type: 'tool-input',
		toolCallId: 'call-old',
		toolName: 'lookup',
		input: {},
	};
	const conversation = {
		async send() {
			return admission;
		},
		async read(target, options) {
			if (target === admission) throw new Error('connection lost');
			assert.equal(options?.onEvent, undefined);
			options?.onEvent?.(priorToolChunk);
			return { text: '«STATION_IDENT»', data: {}, submissionId: 'sub-1' };
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	assert.equal((await coordinator.start('hello')).kind, 'recovery');

	const state = await coordinator.recheck();
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'failed');
	assert.match(state.detail, /without a reply/i);
});

test('an admitted observation failure reattaches to the same submission without sending again', async () => {
	let sends = 0;
	const reads = [];
	const conversation = {
		async send() {
			sends += 1;
			return admission;
		},
		async read(target) {
			reads.push(target);
			if (reads.length === 1) throw new Error('connection lost');
			return reply;
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');
	assert.deepEqual(state, { kind: 'recovery', text: 'hello', admission, detail: 'Socratink’s reply may still be on its way. Reconnect to see it.' }, 'no raw error text');
	assert.equal(state.admission, admission);

	assert.deepEqual(await coordinator.recheck(), { kind: 'completed', text: 'hello', reply });
	assert.equal(sends, 1);
	assert.deepEqual(reads, [admission, admission.submissionId]);
});

test('reload hydrates an unsettled admission and reads only its submissionId without overlap', async () => {
	let sends = 0;
	const reads = [];
	const conversation = {
		async send() {
			sends += 1;
			throw new Error('reload must not send');
		},
		async read(target) {
			reads.push(target);
			return reply;
		},
		async abort() {
			throw new Error('reload must not abort');
		},
	};
	const text = "Questionnaire answers:\n- Why?: I don't know.";
	const restored = unsettledSubmissionFromHistory({
		settlements: [{ submissionId: 'sub-old', outcome: 'completed' }],
		messages: [
			{
				display: 'visible',
				role: 'user',
				submissionId: 'sub-old',
				parts: [{ type: 'text', text: 'settled' }],
			},
			{
				display: 'visible',
				role: 'user',
				submissionId: admission.submissionId,
				metadata: { cardHelp: { kind: 'unknown', sourceId: 'card' } },
				parts: [{ type: 'text', text }],
			},
		],
	});
	assert.deepEqual(restored, { text, submissionId: admission.submissionId, cardHelp: { kind: 'unknown', sourceId: 'card' } });
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	coordinator.beginRestore();
	assert.deepEqual(chatRequestControls(coordinator.state), {
		busy: true,
		composerLocked: true,
		startOverDisabled: true,
	});
	assert.throws(() => coordinator.start('overlap'), /already active/);
	const hydrated = coordinator.hydrate(restored.text, restored.submissionId);
	assert.equal(hydrated.kind, 'recovery');
	assert.equal(chatRequestControls(hydrated).composerLocked, true);
	assert.throws(() => coordinator.start('overlap'), /already active/);
	assert.deepEqual(await coordinator.recheck(), { kind: 'completed', text, reply });
	assert.equal(sends, 0);
	assert.deepEqual(reads, [admission.submissionId]);
});

test('restore without an unsettled admission returns to idle without sending', () => {
	const coordinator = new ChatRequestCoordinator({
		async send() {
			throw new Error('empty restore must not send');
		},
		async read() {
			throw new Error('empty restore must not read');
		},
		async abort() {
			throw new Error('empty restore must not abort');
		},
	}, coordinatorOptions);
	coordinator.beginRestore();
	coordinator.finishRestore();
	assert.equal(coordinator.state.kind, 'idle');
	assert.deepEqual(chatRequestControls(coordinator.state), {
		busy: false,
		composerLocked: false,
		startOverDisabled: false,
	});
});

test('openChatConversation namespaces and reuses the stored conversation id', () => {
	const store = new Map();
	const originalStorage = globalThis.localStorage;
	const originalLocation = globalThis.location;
	globalThis.localStorage = {
		getItem(key) {
			return store.has(key) ? store.get(key) : null;
		},
		setItem(key, value) {
			store.set(key, String(value));
		},
		removeItem(key) {
			store.delete(key);
		},
	};
	globalThis.location = { origin: 'http://localhost' };
	try {
		openChatConversation('user-a');
		const stored = store.get(appConfig.chatConversationStorageKey);
		assert.match(stored, /^user-a:/);
		openChatConversation('user-a');
		assert.equal(store.get(appConfig.chatConversationStorageKey), stored);
		store.set(appConfig.chatConversationStorageKey, 'other-user:old');
		openChatConversation('user-a');
		const replaced = store.get(appConfig.chatConversationStorageKey);
		assert.match(replaced, /^user-a:/);
		assert.notEqual(replaced, 'other-user:old');
	} finally {
		if (originalStorage === undefined) delete globalThis.localStorage;
		else globalThis.localStorage = originalStorage;
		if (originalLocation === undefined) delete globalThis.location;
		else globalThis.location = originalLocation;
	}
});

test('openChatConversation keeps a stored conversation id owned by an alias', () => {
	const store = new Map([[appConfig.chatConversationStorageKey, 'guest-a:old']]);
	const originalStorage = globalThis.localStorage;
	const originalLocation = globalThis.location;
	globalThis.localStorage = {
		getItem(key) {
			return store.has(key) ? store.get(key) : null;
		},
		setItem(key, value) {
			store.set(key, String(value));
		},
		removeItem(key) {
			store.delete(key);
		},
	};
	globalThis.location = { origin: 'http://localhost' };
	try {
		openChatConversation('durable-b', ['guest-a']);
		assert.equal(store.get(appConfig.chatConversationStorageKey), 'guest-a:old');
	} finally {
		if (originalStorage === undefined) delete globalThis.localStorage;
		else globalThis.localStorage = originalStorage;
		if (originalLocation === undefined) delete globalThis.location;
		else globalThis.location = originalLocation;
	}
});

test('Retry resends exactly once only after an aborted settlement is confirmed', async () => {
	let sends = 0;
	let reads = 0;
	let activeAdmissions = 0;
	let maxActiveAdmissions = 0;
	const conversation = {
		async send() {
			sends += 1;
			activeAdmissions += 1;
			maxActiveAdmissions = Math.max(maxActiveAdmissions, activeAdmissions);
			return { ...admission, submissionId: `sub-${sends}` };
		},
		async read(target, { signal }) {
			reads += 1;
			if (reads === 1) return abortablePendingRead(signal);
			if (reads === 2) {
				activeAdmissions -= 1;
				throw executionError('aborted');
			}
			activeAdmissions -= 1;
			return { ...reply, submissionId: target.submissionId };
		},
		async abort() {
			return { aborted: true };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('hello');
	await Promise.resolve();
	await coordinator.cancel();
	await running;
	const retried = await coordinator.start('hello');

	assert.equal(retried.kind, 'completed');
	assert.equal(sends, 2);
	assert.equal(maxActiveAdmissions, 1);
});

test('a confirmed failed settlement can retry once', async () => {
	let sends = 0;
	const conversation = {
		async send() {
			sends += 1;
			return { ...admission, submissionId: `sub-${sends}` };
		},
		async read(target) {
			const submissionId = typeof target === 'string' ? target : target.submissionId;
			if (submissionId === 'sub-1') throw executionError('failed');
			return { ...reply, submissionId };
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'failed');
	const retried = await coordinator.start('hello');
	assert.equal(retried.kind, 'completed');
	assert.equal(sends, 2);
});

test('not-admitted terminal state carries the envelope error code', async () => {
	const conversation = {
		async send() {
			throw new ChatApiError(403, {
				error: { type: 'guest_turn_limit', message: 'Sign in to continue this conversation.' },
			});
		},
		async read() {
			throw new Error('not-admitted sends must not read');
		},
		async abort() {
			return { aborted: false };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'not-admitted');
	assert.equal(state.code, 'guest_turn_limit');
	assert.deepEqual(chatRequestControls(state), {
		busy: false, composerLocked: true, startOverDisabled: false,
	});
});

test('a confirmed not-admitted send can retry once', async () => {
	let sends = 0;
	const conversation = {
		async send() {
			sends += 1;
			if (sends === 1) {
				throw new ChatApiError(400, { error: { type: 'bad_request', message: 'rejected' } });
			}
			return admission;
		},
		async read() {
			return reply;
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');
	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'not-admitted');
	const retried = await coordinator.start('hello');
	assert.deepEqual(retried, { kind: 'completed', text: 'hello', reply });
	assert.equal(sends, 2);
});

test('a confirmed stop can send a different message without retrying the old one', async () => {
	const sent = [];
	const conversation = {
		async send({ message }) {
			sent.push(message.body);
			if (sent.length === 1) {
				throw new ChatApiError(400, { error: { type: 'bad_request', message: 'rejected' } });
			}
			return { ...admission, submissionId: `sub-${sent.length}` };
		},
		async read() {
			return reply;
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const stopped = await coordinator.start('hello');
	assert.equal(stopped.kind, 'terminal');
	assert.equal(stopped.outcome, 'not-admitted');
	assert.equal(chatRequestControls(stopped).composerLocked, false);
	const next = await coordinator.start('a new turn');
	assert.equal(next.kind, 'completed');
	assert.deepEqual(sent, ['hello', 'a new turn']);
});

test('rejects every overlapping admission attempt', async () => {
	const conversation = {
		async send({ signal }) {
			return abortablePendingRead(signal);
		},
		async read() {
			throw new Error('should not read');
		},
		async abort() {
			return { aborted: false };
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const running = coordinator.start('first');
	assert.throws(() => coordinator.start('second'), /already active/);
	await coordinator.cancel();
	await running;
});

test('rejects oversized learner messages before admission', async () => {
	const conversation = {
		async send() {
			throw new Error('oversized messages must not be sent');
		},
		async read() {
			throw new Error('oversized messages must not be read');
		},
		async abort() {
			throw new Error('oversized messages must not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const text = 'x'.repeat(16_001);
	const state = await coordinator.start(text);

	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'not-admitted');
	assert.match(state.detail, /16,000 characters/);
	assert.match(state.detail, /16,001 characters/);
});

test('treats an empty assistant reply as a confirmed failure', async () => {
	const conversation = {
		async send() {
			return admission;
		},
		async read() {
			return { text: '   ', data: {}, submissionId: 'sub-1' };
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');

	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'failed');
	assert.match(state.detail, /without a reply/i);
});

test('treats a marker-only assistant reply as a confirmed failure', async () => {
	const conversation = {
		async send() {
			return admission;
		},
		async read() {
			return { text: '«STATION_IDENT»', data: {}, submissionId: 'sub-1' };
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');

	assert.equal(state.kind, 'terminal');
	assert.equal(state.outcome, 'failed');
	assert.match(state.detail, /without a reply/i);
});

test('completes marker-only text when the reply includes a questionnaire', async () => {
	const questionnaire = {
		kind: 'question',
		submitLabel: 'Continue',
		items: [
			{
				name: 'path',
				prompt: 'How should we begin?',
				required: true,
				multiple: false,
				choices: [
					{ value: 'example', label: 'Worked example' },
					{ value: 'attempt', label: 'Try unaided' },
				],
			},
		],
	};
	const conversation = {
		async send() {
			return admission;
		},
		async read() {
			return {
				text: '«STATION_IDENT»',
				data: { questionnaire: [questionnaire] },
				submissionId: 'sub-1',
			};
		},
		async abort() {
			throw new Error('should not abort');
		},
	};
	const coordinator = new ChatRequestCoordinator(conversation, coordinatorOptions);
	const state = await coordinator.start('hello');

	assert.equal(state.kind, 'completed');
	assert.deepEqual(state.reply.data.questionnaire, [questionnaire]);
});

test('startNewChatConversation stores a shared reset token before reload', () => {
	const store = new Map();
	const originalStorage = globalThis.localStorage;
	const originalLocation = globalThis.location;
	let reloaded = false;
	globalThis.localStorage = {
		getItem(key) {
			return store.has(key) ? store.get(key) : null;
		},
		setItem(key, value) {
			store.set(key, String(value));
		},
		removeItem(key) {
			store.delete(key);
		},
	};
	globalThis.location = {
		reload() {
			reloaded = true;
		},
	};
	try {
		assert.equal(startNewChatConversation('user-a', () => {
			assert.equal(reloaded, false);
			assert.ok(store.get(appConfig.chatConversationStorageKey));
		}), true);
		const conversationId = store.get(appConfig.chatConversationStorageKey);
		assert.match(conversationId, /^user-a:/);
		assert.equal(store.get(appConfig.chatConversationResetKey), conversationId);
		assert.equal(reloaded, true);
	} finally {
		if (originalStorage === undefined) delete globalThis.localStorage;
		else globalThis.localStorage = originalStorage;
		if (originalLocation === undefined) delete globalThis.location;
		else globalThis.location = originalLocation;
	}
});

test('watchChatConversationReset syncs other tabs to the new conversation id', () => {
	const store = new Map([
		[appConfig.chatConversationStorageKey, 'user-a:old'],
	]);
	const originalWindow = globalThis.window;
	const originalStorage = globalThis.localStorage;
	let reset = 0;
	globalThis.localStorage = {
		getItem(key) {
			return store.has(key) ? store.get(key) : null;
		},
		setItem(key, value) {
			store.set(key, String(value));
		},
		removeItem(key) {
			store.delete(key);
		},
	};
	globalThis.window = {
		addEventListener(type, listener) {
			this[`on-${type}`] = listener;
		},
		removeEventListener(type) {
			delete this[`on-${type}`];
		},
	};
	try {
		watchChatConversationReset(() => {
			reset += 1;
		}, () => assert.fail('reset should succeed'));
		window[`on-storage`]({
			key: appConfig.chatConversationResetKey,
			newValue: 'user-a:new',
		});
		assert.equal(store.get(appConfig.chatConversationStorageKey), 'user-a:new');
		assert.equal(reset, 1);
	} finally {
		if (originalWindow === undefined) delete globalThis.window;
		else globalThis.window = originalWindow;
		if (originalStorage === undefined) delete globalThis.localStorage;
		else globalThis.localStorage = originalStorage;
	}
});

test('watchChatConversationReset reloads when both keys already hold the same id', () => {
	const store = new Map([
		[appConfig.chatConversationStorageKey, 'user-a:new'],
	]);
	const originalWindow = globalThis.window;
	const originalStorage = globalThis.localStorage;
	let reset = 0;
	globalThis.localStorage = {
		getItem(key) {
			return store.has(key) ? store.get(key) : null;
		},
		setItem(key, value) {
			store.set(key, String(value));
		},
		removeItem(key) {
			store.delete(key);
		},
	};
	globalThis.window = {
		addEventListener(type, listener) {
			this[`on-${type}`] = listener;
		},
		removeEventListener(type) {
			delete this[`on-${type}`];
		},
	};
	try {
		watchChatConversationReset(() => {
			reset += 1;
		}, () => assert.fail('reset should succeed'));
		window[`on-storage`]({
			key: appConfig.chatConversationResetKey,
			newValue: 'user-a:new',
		});
		assert.equal(store.get(appConfig.chatConversationStorageKey), 'user-a:new');
		assert.equal(reset, 1);
	} finally {
		if (originalWindow === undefined) delete globalThis.window;
		else globalThis.window = originalWindow;
		if (originalStorage === undefined) delete globalThis.localStorage;
		else globalThis.localStorage = originalStorage;
	}
});

const inactiveTransport = {
	send() { assert.fail('unexpected send'); },
	read() { assert.fail('unexpected read'); },
	abort() { assert.fail('unexpected abort'); },
};

for (const command of ['cancel', 'recheck']) {
	test(`${command} without an active request leaves the conversation idle`, async () => {
		const coordinator = new ChatRequestCoordinator(inactiveTransport);
		assert.deepEqual(await coordinator[command](), { kind: 'idle' });
	});
}

test('acknowledging a completed reply permits the next message', async () => {
	const messages = [];
	const coordinator = new ChatRequestCoordinator({
		...inactiveTransport,
		async send({ message }) { messages.push(message.body); return admission; },
		async read() { return reply; },
	});
	await coordinator.start('First');
	coordinator.acknowledgeCompleted();
	assert.deepEqual(coordinator.state, { kind: 'idle' });
	assert.deepEqual(await coordinator.start('Second'), { kind: 'completed', text: 'Second', reply });
	assert.deepEqual(messages, ['First', 'Second']);
});

test('finishing a restore or acknowledging a reply leaves a recovered admission pending', () => {
	const coordinator = new ChatRequestCoordinator(inactiveTransport);
	const recovered = coordinator.hydrate('Hello', 'sub-1');
	coordinator.finishRestore();
	coordinator.acknowledgeCompleted();
	assert.deepEqual(coordinator.state, {
		kind: 'recovery', text: 'Hello', admission: { submissionId: 'sub-1' },
		detail: 'Socratink’s reply may still be on its way. Reconnect to see it.', restored: true,
	});
	assert.throws(() => coordinator.beginRestore(), /already active/);
	assert.throws(() => coordinator.hydrate('Another', 'sub-2'), /already active/);
	assert.deepEqual(coordinator.state, recovered);
});

test('send reads the guest-turn count that the server sets on an admitted guest turn', async (t) => {
	const responses = [
		new Response(JSON.stringify({ submissionId: 'sub-1' }), { status: 202, headers: { [guestTurnsHeader]: '8' } }),
		new Response(JSON.stringify({ submissionId: 'sub-2' }), { status: 202 }),
		new Response(JSON.stringify({ submissionId: 'sub-3' }), { status: 202, headers: { [guestTurnsHeader]: 'many' } }),
		new Response(JSON.stringify({ aborted: true }), { status: 200, headers: { [guestTurnsHeader]: '7' } }),
	];
	t.mock.method(globalThis, 'fetch', async () => responses.shift());
	const client = createStreamClient({ url: '/conversation' });
	const message = { kind: 'user', body: 'Hello' };
	assert.deepEqual(await client.send({ message }), { submissionId: 'sub-1', guestTurns: 8 });
	assert.deepEqual(await client.send({ message }), { submissionId: 'sub-2' });
	assert.deepEqual(await client.send({ message }), { submissionId: 'sub-3' });
	assert.deepEqual(await client.abort({ submissionId: 'sub-3' }), { aborted: true, guestTurns: 7 }, 'a refunded Cancel (#124)');
});

test('the coordinator keeps the latest guest-turn count, lowered by a refunded Cancel (#124)', async () => {
	let read = async () => reply;
	const coordinator = new ChatRequestCoordinator({ send: async () => ({ ...admission, guestTurns: 9 }), read: () => read(),
		abort: async () => ({ aborted: true, guestTurns: 8 }) }, coordinatorOptions);
	assert.equal(coordinator.guestTurnsUsed, undefined);
	await coordinator.start('hello');
	assert.equal(coordinator.guestTurnsUsed, 9);
	coordinator.acknowledgeCompleted();
	read = async () => { throw executionError('aborted'); };
	const started = coordinator.start('again');
	assert.equal((await coordinator.cancel()).outcome, 'aborted');
	assert.equal((await started, coordinator.guestTurnsUsed), 8);
});
