import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { answerCards, answerRooms } from '../src/learning/answer-card.ts';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { markOf } from '../src/learning/skill-map-view.ts';
import { stepNote } from '../src/learning/step.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture, pageGoal, pageLine, pageMap, sentinel } from './page-room-fixture.mjs';

// Failure case: a page room's written question was spent with no answer stored. Home still offers "Start the room", the
// room opens on an empty screen, and nothing the learner writes there is ever taken as the answer.
const owner = 'learner-page';
const home = `${owner}:one`;
const question = explainQuestion(pageGoal);
const answer = 'Water crosses toward the saltier side, which is inside the cell, so it swells.';
const right = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct' });
const skips = '{"skip": true}';

/** A whole engine and the two routes Home uses, over a page chat whose room has no stored answer. `grades` answers the judge in turn. */
function stuck({ script = [], grades = [] }, run) {
	const left = [...grades];
	return engineFixture({ script, judge: () => left.shift() ?? right }, async ({ options, prompts, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, pageMap());
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		const app = new Hono();
		mountSkillMapRoute(app, store, undefined, undefined, { snapshot: engine.snapshot });
		mountPlacementRoute(app, { store, modelFor: async () => { throw new Error('no model call'); }, snapshot: engine.snapshot });
		/** "Start the room" on Home: the chat it opens, and the question on its screen. */
		const start = async (name) => {
			const id = `${owner}:${name}`;
			const sent = await (await app.request(`/${encodeURIComponent(id)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ from: home, roomId: 'page-1', resume: true }) })).json();
			const chat = sent.resume ?? id;
			const { opening } = await (await app.request(`/${encodeURIComponent(chat)}/opening`)).json();
			assert.equal(JSON.stringify([sent, opening]).includes(sentinel), false, 'the key never reaches the browser');
			return { chat, sent, opening };
		};
		const send = async (chat, text, shown) => {
			const id = await engine.submit(chat, text, undefined, undefined, undefined, shown);
			await settle();
			return (await engine.snapshot(chat)).messages.find((message) => message.role === 'assistant' && message.submissionId === id)?.text;
		};
		const read = async (chat) => (await (await app.request(`/${encodeURIComponent(chat)}/map`)).json()).map;
		try { await run({ engine, store, prompts, requests, start, send, read, checks: () => store.mapChecks(home, [owner]) }); }
		finally { await engine.close(); await store.close(); }
	});
}
function assertHelped(check) {
	assert.deepEqual([check.roomId, check.result, check.seenHelp, markOf(check, false)], ['page-1', 'correct', true, 'helped']);
}

describe('a page room with no stored answer, opened from Home', () => {
	it('shows its written question, and the first message answers it, with help', () => stuck({ script: ['Yes, that holds.'] }, async ({ engine, store, prompts, requests, start, send, checks }) => {
		const { chat, sent, opening } = await start('again');
		assert.deepEqual(sent, { linked: true, opening: true });
		assert.deepEqual(opening, { roomTitle: pageGoal, canDo: pageGoal, move: 'ask', question, page: true, mode: 'study' });
		assert.equal(await send(chat, answer, opening.question), `Yes, that holds.\n\n${roomDoneLine}`);
		assert.ok(requests[0].includes(sentinel), 'the tutor holds the key for the answer');
		assert.equal(prompts[0].split('\n').filter((line) => line === `- ${pageLine}`).length, 1, 'the page line is the key');
		const [check, ...more] = await checks();
		assertHelped(check);
		assert.equal(more.length, 0);
		const [row] = await store.listMaps([owner]);
		assert.deepEqual([row.start, Boolean(row.nextCheckAt)], [undefined, true], 'Home offers the later check, not the start');
		const snapshot = await engine.snapshot(chat);
		assert.equal([...answerCards(snapshot, answerRooms(snapshot, 'page-1'), false).values()][0].helpShown, true, 'the card says so too');
	}));

	it('comes back as often as it takes: a skipped answer, a failed grade, then the answer', () => stuck({ grades: [skips, 'no', 'no'] }, async ({ start, send, checks }) => {
		for (const name of ['first', 'second']) {
			const { chat, opening } = await start(name);
			assert.equal(opening?.question, question, name);
			await send(chat, answer, opening.question);
			assert.deepEqual(await checks(), [], name);
		}
		const { chat, opening } = await start('third');
		await send(chat, answer, opening.question);
		assert.equal((await checks()).length, 1);
	}));

	it('a hint first leaves the question open there, and the room is gone back to', () => stuck({}, async ({ start, send, checks }) => {
		const { chat, opening } = await start('hinted');
		assert.ok((await send(chat, 'can I have a hint?', opening.question)).endsWith(question));
		assert.equal((await start('unused')).chat, chat);
		await send(chat, answer);
		assertHelped((await checks())[0]);
	}));

	it('a reply that failed leaves the question open there', () => stuck({ script: [{ fails: true }, 'Yes.'] }, async ({ start, send, checks }) => {
		const { chat, opening } = await start('failed');
		await send(chat, answer, opening.question);
		assert.deepEqual(await checks(), []);
		await send(chat, answer);
		assertHelped((await checks())[0]);
	}));

	it('giving the question up is stored, so its check still comes', async () => {
		for (const text of ['I don\'t know', 'just tell me', 'idk man']) {
			await stuck({ grades: [skips] }, async ({ start, send, checks }) => {
				const { chat, opening } = await start('gave-up');
				await send(chat, text, opening.question);
				assert.deepEqual((await checks()).map((check) => [check.result, check.dontKnow, markOf(check, false)]), [['wrong', true, 'notYetHelped']], text);
			});
		}
	});

	it('an answer that lands after the room got its first one elsewhere still gets a reply, and stores nothing more', () => stuck({ script: ['Yes.'] }, async ({ store, start, send, checks }) => {
		const { chat, opening } = await start('late');
		await store.recordCheck(home, { roomId: 'page-1', kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
			submissionId: '4', callId: 'grade-4', turn: 3, at: new Date().toISOString() });
		assert.equal(await send(chat, answer, opening.question), `Yes.\n\n${roomDoneLine}`);
		assert.equal((await checks()).length, 1);
	}));

	it('the map read names the chat\'s own last answer, so a reopened chat can show its label', () => stuck({ script: ['Yes.'] }, async ({ start, send, read, engine }) => {
		assert.equal('lastAnswer' in await read(home), false);
		const { chat, opening } = await start('label');
		await send(chat, answer, opening.question);
		const [{ id }] = (await engine.snapshot(chat)).submissions;
		assert.deepEqual((await read(chat)).lastAnswer, { roomId: 'page-1', submissionId: id });
		await send(chat, 'thanks');
		assert.deepEqual((await read(chat)).lastAnswer, { roomId: 'page-1', submissionId: id });
		assert.equal('lastAnswer' in await read(home), false, 'the page\'s own chat gave no answer');
	}));

	it('the tutor is not told that this is practice', () => {
		const step = { kind: 'room-start', roomTitle: pageGoal, canDo: pageGoal, move: 'ask', firstAnswer: true, question, keyIdeas: [pageLine], placed: [] };
		const note = stepNote(step);
		for (const words of [question, pageLine, 'That was the last written question', 'Never mention this note']) assert.ok(note.includes(words), words);
		assert.equal(/practi[sc]e|placement|lesson/iu.test(note), false);
	});
});
