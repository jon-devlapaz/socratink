import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { listenerNames, listenerPrompt, parseListener, writeListener } from '../src/learning/gauntlet-writer.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { recordCheck } from '../src/learning/skill-map.ts';
import { answeredOnLaterDay } from '../src/learning/skill-map-view.ts';
import { gauntletConversation, mountGauntletRoute } from '../src/server/gauntlet-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure cases: a room's gauntlet opens before its 1-day check (practice inside the dogfood measure);
// the writer ignores the library lesson; a malformed or overlong listener reaches the page; the model names
// the listener; another learner's map or a room not on the map is written for; a map room's answer is graded
// against a hand-written topic instead of the question the page asked.
const owner = 'learner-writer';
const home = curatedHomeId(owner, 'recursion');
const recursion = curatedFor('recursion');
const room = recursion.map.rooms[1];
const day = 24 * 3600e3;
const good = { ask: { text: 'What does the recursive step do?', points: ['Uses the answer to a smaller copy of the problem'] },
	misconception: 'The function calls itself with the same input', teach: 'It solves a smaller copy and builds on its answer.',
	again: { text: 'How would you sum a list recursively?', points: ['Add the first item to the sum of the rest'] } };

test('the writer keeps a valid listener, names it by code, and rejects a bad shape or length', () => {
	assert.deepEqual(parseListener(`Here: ${JSON.stringify({ ...good, who: 'A pirate' })}`, 1), { who: 'A friend', ...good });
	for (const bad of [{ ...good, ask: { text: 'Q', points: [] } }, { ...good, teach: '' }, { ...good, again: undefined },
		{ ...good, ask: { text: 'Q', points: ['a', 'b', 'c', 'd'] } }, { ...good, misconception: 'x'.repeat(161) }]) {
		assert.equal(parseListener(JSON.stringify(bad), 0), undefined, JSON.stringify(bad).slice(0, 80));
	}
	assert.equal(parseListener('no json', 0), undefined);
	assert.equal(listenerNames.length, 5);
});

test('the prompt is grounded in the library lesson and key ideas, and asks as this listener', async () => {
	const brief = { topic: 'Recursion', title: room.title, canDo: room.canDo, lesson: recursion.lessons.get(room.id),
		keyIdeas: recursion.checks.get(room.id).flatMap((check) => check.keyIdeas) };
	const prompt = listenerPrompt(brief, 3);
	assert.ok(prompt.includes(brief.lesson) && prompt.includes(brief.keyIdeas[0]));
	assert.match(prompt, /A colleague disagrees/u);
	// Run 1 (experiments/2026-12-08-gauntlet-questions.md): points that asked past the lesson failed answers from it.
	assert.match(prompt, /Each must be stated in the lesson or key ideas above/u);
	assert.equal(parseListener(JSON.stringify({ ...good, ask: { text: 'Q', points: ['a', 'b', 'c'] } }), 0), undefined, 'at most 2 key points');
	const replies = ['garbled', JSON.stringify(good)];
	assert.equal((await writeListener(async () => replies.shift(), brief, 3)).who, 'A colleague', 'a second try after a bad shape');
});

test('a later day means an answer at least 12 hours after the room\'s first', () => {
	const at = (ms) => ({ at: new Date(ms).toISOString() });
	assert.equal(answeredOnLaterDay([at(0)]), false);
	assert.equal(answeredOnLaterDay([at(0), at(11 * 3600e3)]), false);
	assert.equal(answeredOnLaterDay([at(0), at(day)]), true);
});

async function open(t, complete) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	await store.saveMap(home, recursion.map);
	const prompts = [];
	const app = new Hono();
	mountGauntletRoute(app, { store, modelFor: async () => ({ complete: async (prompt) => { prompts.push(prompt); return complete(prompt); } }) });
	const post = (id, body, path = 'gauntlet/listener') => app.request(`/${encodeURIComponent(id)}/${path}`,
		{ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const answer = async (at, n) => {
		const made = recordCheck({ roomId: room.id, kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
			{ map: recursion.map, checks: [], reveals: [], submissionId: `s-${n}`, callId: `c-${n}`, turn: n, at: new Date(at).toISOString() });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		await store.recordCheck(home, made.value);
	};
	return { post, answer, prompts };
}

test('a room\'s listener is written only after its 1-day check, from the library lesson', async (t) => {
	const { post, answer, prompts } = await open(t, async () => JSON.stringify(good));
	assert.equal((await post(home, { room: room.id, listener: 0 })).status, 403, 'no answers yet');
	await answer(Date.now() - 2 * day, 1);
	assert.equal((await post(home, { room: room.id, listener: 0 })).status, 403, 'one sitting only');
	await answer(Date.now() - day, 2);
	const reply = await (await post(home, { room: room.id, listener: 4 })).json();
	assert.equal(reply.listener.who, 'An expert');
	assert.equal(reply.version, recursion.map.version);
	assert.ok(prompts.at(-1).includes(recursion.lessons.get(room.id)));
});

test('only a room on the learner\'s own map, and a failed write comes back unwritten', async (t) => {
	const { post, answer } = await open(t, async () => 'no json');
	await answer(Date.now() - 2 * day, 1);
	await answer(Date.now() - day, 2);
	assert.equal((await post(home, { room: 'nope', listener: 0 })).status, 404);
	assert.equal((await post(curatedHomeId('someone-else', 'recursion'), { room: room.id, listener: 0 })).status, 404);
	assert.equal((await post(home, { room: room.id, listener: 7 })).status, 400);
	assert.deepEqual(await (await post(home, { room: room.id, listener: 0 })).json(), { unwritten: true });
});

test('a map room\'s answer is graded against the question the page asked', async (t) => {
	const { post, prompts } = await open(t, async () => '{"points":[true],"misconception":false}');
	const id = gauntletConversation(owner);
	const graded = await post(id, { listener: 1, answer: 'smaller copy', question: { ...good.ask, misconception: good.misconception } }, 'gauntlet');
	assert.deepEqual(await graded.json(), { grade: { points: [true], misconception: false } });
	assert.ok(prompts[0].includes(good.ask.points[0]) && prompts[0].includes(good.misconception));
	assert.equal((await post(id, { listener: 1, answer: 'x', question: { text: 'Q', points: [] , misconception: 'm' } }, 'gauntlet')).status, 400);
});
