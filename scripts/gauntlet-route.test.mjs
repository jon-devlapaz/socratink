import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { gauntletTopics } from '../src/learning/gauntlet-content.ts';

const gauntletContent = gauntletTopics['opportunity-cost'].listeners;
import { gauntletConversation, mountGauntletRoute } from '../src/server/gauntlet-route.ts';

// Failure cases: an answer is graded by a model other than this learner's tutor; another learner's or a
// chat conversation's id is accepted; the new question after Teach is graded against the first question's
// points; a failed, garbled or slow grade fails the request or reads as a miss.
const id = gauntletConversation('learner-gauntlet');

function open(complete, options = {}) {
	const asked = [];
	const app = new Hono();
	mountGauntletRoute(app, { ...options, modelFor: async (conversation, tutor) => { asked.push({ conversation, tutor }); return { complete }; } });
	const post = (body, to = id) => app.request(`/${encodeURIComponent(to)}/gauntlet`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	return { asked, post };
}

test('an answer is graded per key point by the model of the learner\'s own tutor', async () => {
	const prompts = [];
	const { asked, post } = open(async (prompt) => { prompts.push(prompt); return 'Sure: {"points":[true,false],"misconception":false}'; });
	const response = await post({ listener: 2, answer: 'the 80 dollars', tutor: 'b' });
	assert.equal(response.status, 200);
	assert.deepEqual(await response.json(), { grade: { points: [true, false], misconception: false } });
	assert.deepEqual(asked, [{ conversation: id, tutor: 'b' }]);
	assert.ok(prompts[0].includes(gauntletContent[2].ask.points[0]));
});

test('the new question after Teach is graded against its own points', async () => {
	const prompts = [];
	const { post } = open(async (prompt) => { prompts.push(prompt); return '{"points":[true],"misconception":false}'; });
	assert.deepEqual(await (await post({ listener: 0, again: true, answer: 'the studying' })).json(), { grade: { points: [true], misconception: false } });
	assert.ok(prompts[0].includes(gauntletContent[0].again.text));
	assert.ok(!prompts[0].includes(gauntletContent[0].ask.points[1]));
});

test('a topic is graded against its own questions', async () => {
	const prompts = [];
	const { post } = open(async (prompt) => { prompts.push(prompt); return '{"points":[true,true],"misconception":false}'; });
	assert.deepEqual(await (await post({ topic: 'agent-loop', listener: 2, answer: 'a step limit and a done test' })).json(), { grade: { points: [true, true], misconception: false } });
	assert.ok(prompts[0].includes(gauntletTopics['agent-loop'].listeners[2].ask.text));
	assert.equal((await post({ topic: 'nope', listener: 0, answer: 'x' })).status, 400);
});

test('only the learner\'s own gauntlet id and a real listener answer are accepted', async () => {
	const { asked, post } = open(async () => '{"points":[true,true],"misconception":false}');
	for (const [body, to] of [[{ listener: 0, answer: 'x' }, 'learner-gauntlet:chat-1'], [{ listener: 9, answer: 'x' }, id], [{ listener: 0, answer: ' ' }, id], [{ listener: 0, answer: 'x', tutor: 'z' }, id]]) {
		assert.equal((await post(body, to)).status, 400, JSON.stringify({ body, to }));
	}
	assert.equal(asked.length, 0);
});

test('a failed, garbled or slow grade comes back unchecked', async () => {
	for (const complete of [async () => { throw new Error('down'); }, async () => 'no json', async () => '{"points":[true],"misconception":false}',
		() => new Promise(() => {})]) {
		const { post } = open(complete, { gradeWithinMs: 30 });
		assert.deepEqual(await (await post({ listener: 1, answer: 'time' })).json(), { unchecked: true });
	}
});
