import assert from 'node:assert/strict';
import test from 'node:test';
import {
	applyToolStreamEvent,
	formatToolOutput,
	toolsFromParts,
	visibleCardTools,
	visibleToolOutput,
} from '../src/ui/tool-state.ts';
import { ChatRequestCoordinator } from '../src/ui/client/conversation.ts';
import { visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';

test('projects dynamic-tool parts into name, state, and output', () => {
	assert.deepEqual(
		toolsFromParts([
			{ type: 'text', text: 'aside', state: 'done' },
			{
				type: 'dynamic-tool',
				toolName: 'present_question',
				toolCallId: 'call_1',
				state: 'input-available',
				input: { kind: 'question' },
			},
			{
				type: 'dynamic-tool',
				toolName: 'trace_code',
				toolCallId: 'call_2',
				state: 'output-available',
				input: { path: 'app.ts' },
				output: { ok: true },
			},
			{
				type: 'dynamic-tool',
				toolName: 'verify',
				toolCallId: 'call_3',
				state: 'output-error',
				input: {},
				errorText: 'timeout',
			},
		]),
		[
			{ id: 'call_1', name: 'present_question', state: 'running' },
			{
				id: 'call_2',
				name: 'trace_code',
				state: 'done',
				output: '{\n  "ok": true\n}',
			},
			{
				id: 'call_3',
				name: 'verify',
				state: 'failed',
				output: 'timeout',
			},
		],
	);
});

test('stream events advance one tool from running to done or failed', () => {
	const calls = [];
	assert.equal(
		applyToolStreamEvent(calls, {
			type: 'tool-input',
			conversationId: 'c',
			messageId: 'm',
			toolCallId: 'call_1',
			toolName: 'present_question',
			input: {},
		}),
		true,
	);
	assert.deepEqual(calls, [{ id: 'call_1', name: 'present_question', state: 'running' }]);
	assert.equal(
		applyToolStreamEvent(calls, {
			type: 'tool-output',
			conversationId: 'c',
			toolCallId: 'call_1',
			output: 'Question presented on the card.',
		}),
		true,
	);
	assert.deepEqual(calls, [
		{
			id: 'call_1',
			name: 'present_question',
			state: 'done',
			output: 'Question presented on the card.',
		},
	]);
	assert.equal(
		applyToolStreamEvent(calls, {
			type: 'message-delta',
			conversationId: 'c',
			messageId: 'm',
			kind: 'text',
			delta: 'hi',
		}),
		false,
	);
});

test('a late input event does not reopen a settled tool', () => {
	const calls = [
		{ id: 'call_1', name: 'present_question', state: 'done', output: 'shown' },
	];
	assert.equal(
		applyToolStreamEvent(calls, {
			type: 'tool-input',
			conversationId: 'c',
			messageId: 'm',
			toolCallId: 'call_1',
			toolName: 'present_question',
			input: {},
		}),
		false,
	);
	assert.equal(calls[0]?.state, 'done');
});

for (const [name, input, expected] of [
	['plain text', 'plain', 'plain'], ['object output', { a: 1 }, '{\n  "a": 1\n}'],
	['null', null, ''], ['undefined', undefined, ''], ['a bigint', 7n, '7'],
]) {
	test(`formatToolOutput with ${name}`, () => assert.equal(formatToolOutput(input), expected));
}

for (const size of [8_000, 8_001]) {
	test(`formatToolOutput with ${size} characters`, () => {
		const input = 'a'.repeat(size);
		assert.equal(formatToolOutput(input), size === 8_001 ? 'a'.repeat(8_000) + '\n…' : input);
	});
}

test('a failure received before its input shows the error under a generic tool name', () => {
	const calls = [];
	const event = { type: 'tool-output-error', toolCallId: 'lost-input', errorText: 'Try again.' };
	assert.equal(applyToolStreamEvent(calls, event), true);
	assert.deepEqual(calls, [{ id: 'lost-input', name: 'tool', state: 'failed', output: 'Try again.' }]);
	assert.equal(applyToolStreamEvent(calls, event), false);
});

// The error of a failed question card holds the call itself, with its choices: one of them can be the answer (Astra, 2026-12-27).
test('a failed question card never shows, while the tutor tries again or after', () => {
	const calls = [];
	applyToolStreamEvent(calls, { type: 'tool-input', messageId: 'm', toolCallId: 'q', toolName: 'present_question', input: {} });
	applyToolStreamEvent(calls, { type: 'tool-output-error', toolCallId: 'q', errorText: 'Received arguments: {"choices":["The empty list"]}' });
	assert.equal(calls[0].state, 'failed');
	assert.deepEqual(visibleCardTools(calls), []);
});

for (const outcome of ['completed', 'failed', 'aborted', undefined]) test(`a reply that is only a failed question card, ${outcome ?? 'pending'}, shows no error`, () => {
	const turns = visibleTurnsFromHistory({ v: 1, conversationId: 'c', settlements: outcome ? [{ submissionId: 's', outcome }] : [], messages: [
		{ id: 'u', role: 'user', display: 'visible', submissionId: 's', parts: [{ type: 'text', text: 'It stops.', state: 'done' }] },
		{ id: 'a', role: 'assistant', display: 'visible', submissionId: 's', parts: [{ type: 'dynamic-tool', toolName: 'present_question', toolCallId: 'q',
			state: 'output-error', input: {}, errorText: 'Received arguments: {"choices":["The empty list"]}' }] },
	] });
	assert.doesNotMatch(JSON.stringify(turns), /empty list|present_question/);
	// A finished reply with nothing in it would leave the learner's words unanswered, so it says what happened.
	assert.equal(turns[1]?.text, outcome === 'completed' ? 'Socratink could not show its question. Send your message again.' : undefined);
});

test('a reply that is only a failed question card says so live, in the words a reload shows', async () => {
	const conversation = {
		async send() { return { submissionId: 'sub-1' }; },
		async read(_admission, { onEvent }) {
			onEvent({ type: 'tool-input', toolCallId: 'q', toolName: 'present_question', input: {} });
			onEvent({ type: 'tool-output-error', toolCallId: 'q', errorText: 'Received arguments' });
			return { text: '', data: {}, submissionId: 'sub-1' };
		},
		async abort() { throw new Error('should not abort'); },
	};
	const coordinator = new ChatRequestCoordinator(conversation);
	const state = await coordinator.start('hello');
	assert.equal(state.detail, 'Socratink could not show its question. Send your message again.');
});

// Seen live in a library room, 2026-12-27: the reply's own words, the written question code adds, then the failed card's raw error.
for (const outcome of ['completed', undefined]) test(`a room reply with a failed question card beside it, ${outcome ?? 'pending'}, shows its words and nothing of the card`, () => {
	const text = 'Yes, more people are saved.\n\n**Your turn.** What makes the choice right?';
	const [turn] = visibleTurnsFromHistory({ v: 1, conversationId: 'c', settlements: outcome ? [{ submissionId: 's', outcome }] : [], messages: [
		{ id: 'a', role: 'assistant', display: 'visible', submissionId: 's', parts: [{ type: 'text', text, state: 'done' }, { type: 'dynamic-tool', toolName: 'present_question',
			toolCallId: 'q', state: 'output-error', input: {}, errorText: '<harness>[error] Received arguments: {"choices":["Placeholder"]}</harness>' }] },
	] });
	assert.equal(turn.text, text);
	assert.equal(turn.tools, undefined);
});

test('a tool with no output has nothing to show', () => {
	assert.equal(visibleToolOutput({ id: 't', name: 'trace', state: 'running' }), undefined);
});

test('keeps present_question output off the card once the form is up', () => {
	assert.equal(
		visibleToolOutput({
			id: 'call_1',
			name: 'present_question',
			state: 'done',
			output: 'Question presented on the card.',
		}),
		undefined,
	);
	assert.equal(
		visibleToolOutput({
			id: 'call_2',
			name: 'trace_code',
			state: 'done',
			output: '{\n  "ok": true\n}',
		}),
		'{\n  "ok": true\n}',
	);
	assert.equal(
		visibleToolOutput({
			id: 'call_3',
			name: 'verify',
			state: 'failed',
			output: 'timeout',
		}),
		'timeout',
	);
	assert.equal(
		visibleToolOutput({
			id: 'call_4',
			name: 'mark_reveal',
			state: 'done',
			output: 'Reveal recorded.',
		}),
		undefined,
	);
});

test('keeps mark_reveal off the card, and present_question once the form is up', () => {
	const reveal = {
		id: 'call_reveal',
		name: 'mark_reveal',
		state: 'done',
		output: 'Reveal recorded.',
	};
	const question = {
		id: 'call_q',
		name: 'present_question',
		state: 'done',
		output: 'Question presented on the card.',
	};
	const trace = {
		id: 'call_trace',
		name: 'trace_code',
		state: 'done',
		output: 'ok',
	};
	// trace_code is not a tool Socratink offers, so it never shows either.
	assert.deepEqual(visibleCardTools([reveal, question, trace]), [question]);
	assert.deepEqual(visibleCardTools([reveal, question, trace], { questionnaire: { kind: 'question' } }), []);
});

test('a call to a tool Socratink does not offer stays off the card, with its harness error', () => {
	const unavailable = {
		id: 'call_skill',
		name: 'skill',
		state: 'failed',
		output: '<harness>\n[error] Tool skill is not available\n</harness>',
	};
	const question = { id: 'call_q', name: 'present_question', state: 'done', output: 'Question presented on the card.' };
	assert.deepEqual(visibleCardTools([unavailable, question]), [question]);
});
