import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';

const id = 'learner-judge:one';
const mapReply = JSON.stringify({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
});
const gradeReply = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' });

/** Answers map prompts with `map` and grade prompts with `grade`, and keeps every prompt. */
function fakeModel(map = mapReply, grade = gradeReply) {
	const prompts = [];
	return { prompts, complete: async (prompt) => { prompts.push(prompt); return prompt.startsWith('You plan a skill map') ? map : grade; } };
}
const snapshot = (...turns) => ({
	revision: 1,
	submissions: turns.map(([text], index) => ({ id: String(index + 1), text, outcome: 'completed' })),
	messages: turns.flatMap(([text, reply], index) => [{ role: 'user', submissionId: String(index + 1), text },
		...(reply ? [{ role: 'assistant', submissionId: String(index + 1), text: reply }] : [])]),
});
const opener = ['I want to learn recursion.', 'What makes a recursion stop?'];
const answer = ['It just stops after enough runs.', 'Not quite. What would stop it?'];

test('the opener draws a map and grades nothing', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel();
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: snapshot(opener), submissionId: '1' }),
		{ map: 'drawn' });
	assert.equal((await store.latestMap(id, ['learner-judge'])).rooms.length, 4);
	assert.deepEqual(await store.checks(id, ['learner-judge']), []);
	assert.equal(model.prompts.length, 1);
	await store.close();
});

test('an answer is graded against the tutor message before it, once', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel();
	const state = snapshot(opener, answer);
	await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: snapshot(opener), submissionId: '1' });
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: state, submissionId: '2' }),
		{ grade: 'recorded' });
	assert.match(model.prompts.at(-1), /What makes a recursion stop\?/);
	assert.match(model.prompts.at(-1), /It just stops after enough runs\./);
	const [check] = await store.checks(id, ['learner-judge']);
	assert.deepEqual([check.submissionId, check.callId, check.result, check.response], ['2', 'grade-2', 'wrong', 'free']);
	const calls = model.prompts.length;
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: state, submissionId: '2' }),
		{ grade: 'already' }, 'a second run of the same turn calls no model and stores nothing');
	assert.equal(model.prompts.length, calls);
	assert.equal((await store.checks(id, ['learner-judge'])).length, 1);
	await store.close();
});

test('with no clear goal yet, nothing is drawn or graded until there is one', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const vague = fakeModel('{"skip": true}');
	assert.deepEqual(await judgeSubmission({ store, complete: vague.complete, conversationId: id, snapshot: snapshot(['hi', 'Hi! What would you like to learn?']), submissionId: '1' }),
		{ map: 'skipped' });
	const later = fakeModel();
	const state = snapshot(['hi', 'Hi! What would you like to learn?'], ['Recursion, please.', 'What makes a recursion stop?']);
	await judgeSubmission({ store, complete: later.complete, conversationId: id, snapshot: state, submissionId: '2' });
	assert.match(later.prompts[0], /hi\n---\nRecursion, please\./, 'the map sees every learner message so far');
	assert.ok(await store.latestMap(id, ['learner-judge']));
	await store.close();
});

test('a non-answer, a failed turn and a non-learner conversation store no check', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const model = fakeModel(mapReply, '{"skip": true}');
	await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: snapshot(opener), submissionId: '1' });
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: snapshot(opener, answer), submissionId: '2' }),
		{ grade: 'skipped' });
	const failed = snapshot(opener, answer);
	failed.submissions[1].outcome = 'failed';
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: id, snapshot: failed, submissionId: '2' }), {});
	assert.deepEqual(await judgeSubmission({ store, complete: model.complete, conversationId: 'not-a-learner', snapshot: snapshot(opener), submissionId: '1' }), {});
	assert.deepEqual(await store.checks(id, ['learner-judge']), []);
	await store.close();
});
