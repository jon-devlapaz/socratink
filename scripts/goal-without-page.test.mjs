import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { graderPrompt } from '../src/learning/skill-map-grader.ts';
import { shortPrompt } from '../src/learning/short-tutor.ts';
import { pageRoomOf } from '../src/learning/skill-map.ts';
import { writeKey } from '../src/learning/written-key.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { mountKeepRoute } from '../src/server/keep-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Jon, 2027-01-01: a learner brings a page or just types a goal. A goal with no page got a plain chat: a promise of a course, no question at
// the end, nothing to keep and no check later. Failure cases: that goal gets no written question; the tutor or the marker speaks of a page the
// learner never brought; the key reaches the browser; a greeting or a goal with no settled answer gets a question; a slow key holds the chat up.
const owner = 'learner-bare';
const id = `${owner}:goal`;
const goal = 'Explain why ice floats on water';
const key = 'Water spreads out as it freezes, because its qwxz molecules lock into an open lattice, so the same mass takes more room and weighs less for its size.';
const question = explainQuestion(goal);
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });

function sitting({ pick = () => JSON.stringify({ answer: key }), script, ...extra }, run) {
	return engineFixture({ script, pick, judge: (prompt) => prompt.startsWith('You plan') ? '{"skip": true}' : right }, async ({ options, requests, prompts, picks, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const logged = [];
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, roomTutor: true, shortOpening: true, writtenKeys: true,
			logPick: ({ outcome }) => logged.push(outcome), ...extra });
		const send = async (text, chat = id) => {
			const before = requests.length;
			await engine.submit(chat, text);
			await settle();
			const state = await engine.snapshot(chat);
			const asked = requests.slice(before).map((body) => JSON.parse(body));
			return { system: String(asked[0]?.messages[0].content), state, sent: state.submissions.at(-1), reply: state.messages.findLast((message) => message.role === 'assistant')?.text };
		};
		try { await run({ send, store, engine, picks, prompts, logged }); } finally { await engine.close(); await store.close(); }
	});
}

describe('a goal typed with no page', () => {
	it('goes through the same loop: one tutor, its own question, a mark, Keep, and a check the next day', () => sitting({}, async ({ send, store, engine, picks, prompts, logged }) => {
		const first = await send(goal);
		assert.ok(first.system.startsWith(shortPrompt));
		assert.match(first.system, /with no page/u);
		assert.ok(picks.length === 1 && picks[0].includes(goal));
		assert.deepEqual([first.sent.goalLine, first.sent.pick, logged], [key, true, ['kept']]);
		await send('Because ice is lighter?');
		const second = await send('It has air in it.');
		assert.ok(second.reply.endsWith(question), second.reply);
		const answer = await send('The molecules spread out when it freezes, so ice weighs less for its size.');
		assert.match(answer.system, /A short answer Socratink wrote for it, since they brought no page/u);
		assert.match(answer.system, /Their answer is marked: right\./u);
		for (const { system } of [first, second, answer]) assert.doesNotMatch(system, /their page/u);
		const marking = prompts.findLast((prompt) => prompt.startsWith('You grade'));
		assert.ok(marking.includes(key) && marking.includes('The learner brought no document'));
		assert.doesNotMatch(marking, /learner's document/u);
		assert.equal((await store.listMaps([owner])).length, 0, 'on no list before Keep');

		const app = new Hono();
		mountKeepRoute(app, store, { snapshot: engine.snapshot });
		assert.ok((await app.request(`/${encodeURIComponent(id)}/map/keep`, { method: 'PUT' })).ok);
		const tomorrow = new Date(Date.now() + 25 * 3_600_000);
		const [listed] = await store.listMaps([owner], tomorrow.getTime());
		assert.deepEqual(listed.due.map((room) => room.question), [question]);
		const visit = `${owner}:later`;
		await openVisit(store, visit, id, 'page-1', tomorrow);
		const due = await dueCheckStep(store, visit, tomorrow);
		assert.deepEqual([due.question, due.keyIdeas, due.written], [question, [key], true]);
		assert.equal(JSON.stringify(project(id, await engine.snapshot(id))).includes('qwxz'), false, 'the key stays on the server');
	}));

	it('the map says that Socratink wrote the key, so later visits know it too', () => sitting({}, async ({ send, store }) => {
		for (const text of [goal, 'Because ice is lighter?', 'It has air in it.']) await send(text);
		const map = await store.latestMap(id, [owner]);
		assert.equal(pageRoomOf(map).written, true);
		assert.match(graderPrompt(map, question, 'It spreads out.', false, { roomId: 'page-1', keyIdeas: [key] }), /where it is wrong go by what is true/u);
	}));

	it('words sent again after a stopped or failed reply keep the first key', () => sitting({ script: [{ fails: true }] }, async ({ send, picks }) => {
		await send(goal);
		const { state } = await send(goal);
		assert.equal(picks.length, 1);
		assert.deepEqual(state.submissions.map(({ outcome, goalLine, written }) => [outcome, goalLine, written]), [['failed', key, true], ['completed', key, true]]);
	}));

	for (const [name, text] of [['a greeting', 'hello thanks'], ['one word', 'recursion'], ['a request for a hint', 'give me a hint'], ['more than a goal can hold', `Explain ${'why '.repeat(60)}`]])
		it(`${name} asks the model for no key`, () => sitting({}, async ({ send, picks }) => {
			const { sent, state } = await send(text);
			assert.deepEqual([picks.length, sent.goalLine, sent.pick, state.messages.at(-1).metadata?.noLine], [0, undefined, undefined, undefined]);
		}));

	for (const [name, pick, outcome, extra] of [['the model says none', () => '{"none":true}', 'none'], ['the call fails', () => undefined, 'threw'], ['the reply is not the shape asked for', () => 'Ice floats.', 'threw'],
		['the key is the goal again', () => JSON.stringify({ answer: 'This is how to explain why ice floats on water.' }), 'gives_key'], ['the call never ends', () => new Promise(() => {}), 'timeout', { pickMs: 100 }]])
		it(`${name}: a plain chat that still answers`, () => sitting({ pick, ...extra }, async ({ send, engine, logged }) => {
			if (outcome === 'timeout') await engine.submit(id, goal); else await send(goal);
			const sent = (await engine.snapshot(id)).submissions[0];
			assert.deepEqual([sent.goalLine, sent.short, logged], [undefined, undefined, [outcome]]);
		}));

	it('with the option off, nothing changes', () => sitting({ writtenKeys: false }, async ({ send, picks }) => {
		const { sent, system } = await send(goal);
		assert.deepEqual([picks.length, sent.goalLine, system.startsWith(shortPrompt)], [0, undefined, false]);
	}));
});

it('a key is kept only when it says something and the goal does not give it away', async () => {
	const wrote = (reply, words = goal) => writeKey(async () => reply, words);
	assert.deepEqual(await wrote(`\`\`\`json\n{"answer":"${key}"}\n\`\`\``), { line: key });
	assert.deepEqual(await wrote('{"answer":"It is less dense."}'), { dropped: 'length' });
	assert.deepEqual(await wrote(JSON.stringify({ answer: 'x'.repeat(601) })), { dropped: 'length' });
	assert.deepEqual(await wrote('null'), { dropped: 'threw' });
});
