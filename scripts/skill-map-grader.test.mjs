import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { draftMap, gradeAnswer, graderPrompt, parseGrade } from '../src/learning/skill-map-grader.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { questionnaireAnswerPrefix } from '../src/questionnaire.ts';

const drawn = drawMap({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [
		{ from: 'base-case', to: 'recursive-step' },
		{ from: 'call-stack', to: 'recursive-step' },
		{ from: 'recursive-step', to: 'write-recursion' },
	],
});
assert.ok(drawn.ok, drawn.ok ? '' : drawn.problems.join(' '));
const map = drawn.value;
const context = (answer = 'It stops at the base case.') => ({ map, checks: [], reveals: [], question: 'What makes a recursion stop?',
	answer, submissionId: 's1', callId: 'g1', turn: 1, at: '2026-11-29T00:00:00.000Z' });
const valid = { roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' };

describe('skill map grader', () => {
	it('reads a JSON object inside a fenced reply', () => {
		assert.deepEqual(parseGrade('```json\n{"result":"wrong"}\n```'), { result: 'wrong' });
		assert.equal(parseGrade('no json here'), undefined);
		assert.equal(parseGrade('{broken'), undefined);
	});

	it('records a valid grade with response set by code, not the model', async () => {
		const grade = await gradeAnswer(async () => JSON.stringify({ ...valid, response: 'card' }), context());
		assert.ok(grade.ok);
		assert.equal(grade.check.response, 'free');
		assert.equal(grade.check.result, 'correct');
		assert.equal(grade.attempts, 1);
	});

	it('asks once more with the problems named, then gives up', async () => {
		const prompts = [];
		const replies = ['not json', JSON.stringify({ ...valid, roomId: 'nowhere' })];
		const grade = await gradeAnswer(async (prompt) => { prompts.push(prompt); return replies.shift(); }, context());
		assert.equal(grade.ok, false);
		assert.equal(grade.attempts, 2);
		assert.match(prompts[1], /rejected: The reply was not a JSON object\./);
		assert.ok(grade.problems.length > 0);
	});

	it('accepts a corrected second reply', async () => {
		const replies = [JSON.stringify({ ...valid, covers: 'base-case' }), JSON.stringify(valid)];
		const grade = await gradeAnswer(async () => replies.shift(), context());
		assert.ok(grade.ok);
		assert.equal(grade.attempts, 2);
	});

	it('asks for reasoning only on a card answer', () => {
		assert.doesNotMatch(graderPrompt(map, 'Q', 'free answer'), /reasoned/);
		assert.match(graderPrompt(map, 'Q', `${questionnaireAnswerPrefix} b`), /reasoned/);
	});

	it('skips a message that is not an answer', async () => {
		const grade = await gradeAnswer(async () => '{"skip": true}', context('Can we do loops instead?'));
		assert.deepEqual(grade, { ok: true, skipped: true, attempts: 1 });
	});

	it('drafts a first map, retrying once on a map the rules reject', async () => {
		const input = { goal: map.goal, rooms: map.rooms, doors: map.doors };
		const replies = [JSON.stringify({ ...input, doors: [...input.doors, { from: 'write-recursion', to: 'base-case' }] }), JSON.stringify(input)];
		const prompts = [];
		const drafted = await draftMap(async (prompt) => { prompts.push(prompt); return replies.shift(); }, ['I want to learn recursion.']);
		assert.ok(drafted.ok && 'map' in drafted);
		assert.equal(drafted.map.version, 1);
		assert.equal(drafted.attempts, 2);
		assert.match(prompts[1], /cycle/);
		assert.deepEqual(await draftMap(async () => '{"skip": true}', ['hi']), { ok: true, skipped: true, attempts: 1 });
	});
});
