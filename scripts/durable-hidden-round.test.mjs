import assert from 'node:assert/strict';
import test from 'node:test';
import { finish, finishTool, chunk, fixture, until } from './durable-engine-fixture.mjs';
import { openEngine } from '../src/server/durable/engine.ts';

const reply = 'The base case stops the calls. Suppose we delete it and call `sum_to(3)`. What happens after the call to `sum_to(0)`?';
const texts = (messages) => messages.map((message) => typeof message.content === 'string' ? message.content
	: (message.content ?? []).map((part) => part.text ?? '').join('')).join('\n');

// PR 530 hid a second question from the learner and left it in the tutor's history, so the learner could answer the
// first question while the tutor read its second one as the question asked (audit, 2026-12-15).
for (const [name, second] of [
	['the same question in other words', 'What happens after the call to `sum_to(0)` once the base case is gone?'],
	['a new question', 'Now a harder one: how deep can the stack grow before it overflows?'],
]) {
	test(`a question round hidden from the learner (${name}) is left out of the tutor's next request`, async () => fixture(async ({ responses, requests, options }) => {
		const reports = [];
		const engine = await openEngine({ ...options, keepAlive: () => {}, report: (category, detail) => reports.push([category, detail.submissionId]) });
		const id = 'learner:hidden-round';
		try {
			await engine.submit(id, 'I am not sure, maybe it just stops?');
			await until(async () => responses.length, (count) => count === 1);
			chunk(responses[0], { content: reply });
			finishTool(responses[0], 'mark_reveal', { kind: 'partial', target: 'Base case' });
			await until(async () => responses.length, (count) => count === 2);
			finish(responses[1], second);
			const settled = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			assert.equal(settled.messages.find((entry) => entry.role === 'assistant').text, reply, 'the learner sees the first question only');
			await engine.submit(id, 'It keeps calling itself with negative numbers.');
			await until(async () => responses.length, (count) => count === 3);
			finish(responses[2], 'Right. What stops that in a correct version?');
			await until(() => engine.snapshot(id), (value) => value.submissions[1]?.outcome === 'completed');
			const sent = texts(requests[2]);
			assert.ok(sent.includes(reply), 'the tutor still reads the question the learner saw');
			assert.ok(!sent.includes(second), 'the tutor does not read a question the learner never saw');
			assert.ok(requests[2].some((message) => message.role === 'tool'), 'the mark and its result stay in the history');
			assert.deepEqual(reports, [['question_round_hidden', settled.submissions[0].id]], 'the second question is counted');
		} finally { await engine.close(); }
	}));
}
