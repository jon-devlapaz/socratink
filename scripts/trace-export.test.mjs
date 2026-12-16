import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownersFor, readRows, traceOf } from './trace-export.mjs';

test('an invite code finds every learner who opened it, and the guest ids they signed in from', () => {
	const rows = { invites: [{ code: 'pilot-a1b2c3', user_id: 'guest-1' }, { code: 'other-xyz123', user_id: 'guest-9' }],
		aliases: [{ guest_user_id: 'guest-1', durable_user_id: 'user-1' }] };
	assert.deepEqual(ownersFor('pilot-a1b2c3', rows), ['guest-1', 'user-1']);
	assert.throws(() => ownersFor('nobody-000000', rows), /No learner opened invite/u);
});

// Jon 2026-12-16: "i dont want invite links anymore". A signed-in learner has no invite code, so the export could not find them.
test('an email finds the signed-in learner and the guest ids they signed in from, with no invite link', async () => {
	const rows = { invites: [{ code: 'pilot-a1b2c3', user_id: 'guest-9' }], accounts: [{ id: 'user-1', email: 'Learner@Example.com' }],
		aliases: [{ guest_user_id: 'guest-1', durable_user_id: 'user-1' }] };
	assert.deepEqual(ownersFor('learner@example.com', rows), ['user-1', 'guest-1']);
	assert.throws(() => ownersFor('nobody@example.com', rows), /No account has the email/u);

	// The reader is asked for the account by email, never for an invite, and then only for that learner's rows.
	const asked = [];
	const reader = { list: (count) => `(${Array.from({ length: count }, () => '?').join(', ') || 'NULL'})`,
		query: async (store, text, values = []) => {
			asked.push({ store, text, values });
			if (/FROM socratink_users/u.test(text)) return [{ id: 'user-1', email: 'learner@example.com' }];
			if (/FROM socratink_user_aliases/u.test(text)) return [{ guest_user_id: 'guest-1', durable_user_id: 'user-1' }];
			if (/FROM socratink_conversations/u.test(text)) return [{ id: 'c1', owner_user_id: 'user-1', created_at: '2026-12-16T16:00:00.000Z' }];
			return [];
		} };
	const { rows: read, ids } = await readRows(reader, ' Learner@Example.com ');
	assert.deepEqual(ids, ['c1']);
	assert.deepEqual(read.accounts, [{ id: 'user-1', email: 'learner@example.com' }]);
	assert.equal(asked.some((query) => /socratink_invites/u.test(query.text)), false, 'no invite is read for an email');
	const account = asked.find((query) => /FROM socratink_users/u.test(query.text));
	assert.deepEqual([account.store, account.values], ['auth', ['learner@example.com']]);
	const events = asked.find((query) => /FROM socratink_events/u.test(query.text));
	assert.deepEqual(events.values, ['user-1', 'guest-1']);
});

const snapshot = {
	revision: 4,
	submissions: [],
	messages: [
		{ role: 'user', submissionId: '1', text: 'Base rates' },
		{ role: 'assistant', submissionId: '1', text: 'What does a base rate tell you?', metadata: { socratink: { routedModel: 'gpt-6.2-sol' } } },
		{ role: 'user', submissionId: '2', text: 'How common it is before any test.' },
		{ role: 'assistant', submissionId: '2', text: 'Right. Now a harder one.', data: { card: [{ kind: 'question' }] } },
	],
};
const check = { roomId: 'base-rate', kind: 'recall', result: 'correct', aided: false, unprompted: true, response: 'free',
	submissionId: '2', callId: 'grade-2', turn: 1, at: '2026-12-13T18:00:00.000Z', early: false, seenHelp: false,
	by: { grader: 'grade-2026-12-11', model: 'gpt-6.2-sol' } };

test('a trace pairs each learner turn with the reply and its stored grade, and keeps versions', () => {
	const [conversation] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot, checks: [check] }]);
	assert.equal(conversation.turns.length, 2);
	const graded = conversation.turns[1];
	assert.equal(graded.learner, 'How common it is before any test.');
	assert.equal(graded.reply, 'Right. Now a harder one.');
	assert.deepEqual(graded.cards, [{ kind: 'question' }]);
	assert.deepEqual(graded.checks, [check]);
	assert.equal(conversation.turns[0].model, 'gpt-6.2-sol');
});

test('a learner turn with no stored grade says unknown, never no help or wrong', () => {
	const [conversation] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot, checks: [check] }]);
	assert.deepEqual(conversation.turns[0].checks, []);
	assert.match(conversation.turns[0].noCheck, /unknown/u);
	assert.equal(conversation.turns[1].noCheck, undefined);
});

test('a practice conversation names the map it works on', () => {
	const [, practice] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot, checks: [] }, { id: 'c2', mapHome: 'c1', snapshot, checks: [] }]);
	assert.equal(practice.mapHome, 'c1');
});

test('a model call with a start and no end is listed as unfinished, so lost trace writes show', () => {
	const events = [
		{ name: 'gen_ai.start', spanId: 'a', submissionId: '1', attributes: {} },
		{ name: 'gen_ai.end', spanId: 'a', submissionId: '1', attributes: {} },
		{ name: 'gen_ai.start', spanId: 'b', submissionId: '2', attributes: {} },
	];
	const [conversation] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot, checks: [], events }]);
	assert.deepEqual(conversation.unfinished, ['b']);
	assert.equal(conversation.events.length, 3);
});

// Failure cases (engine audit, 2026-12-14): the export showed a due check's answer with no sign of the question
// the screen asked, and dropped every placement grade, because neither belongs to a chat message.
test('a turn keeps what Socratink showed or decided before it, and how the turn ended', () => {
	const step = { kind: 'due-check', roomId: 'base-rate', title: 'Base rate', question: 'Can you say what a base rate is?' };
	const due = { ...snapshot, submissions: [{ id: '1', text: 'Base rates', outcome: 'completed', step }, { id: '2', text: 'How common it is before any test.', outcome: 'failed' }] };
	const [conversation] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot: due, checks: [] }]);
	assert.deepEqual(conversation.turns.map((turn) => [turn.outcome, turn.step]), [['completed', step], ['failed', undefined]]);
});

test('grades that belong to no chat turn, such as placement answers, are kept beside the turns', () => {
	const placement = { ...check, kind: 'placement', submissionId: 'placement:base-rate', callId: 'placement-1-2026', turn: 0 };
	const [conversation] = traceOf([{ id: 'c1', mapHome: 'c1', snapshot, checks: [placement, check] }]);
	assert.deepEqual(conversation.otherChecks, [placement]);
	assert.deepEqual(conversation.turns[1].checks, [check]);
});
