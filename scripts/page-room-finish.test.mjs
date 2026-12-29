import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { answerCards, answerRooms } from '../src/learning/answer-card.ts';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { markOf } from '../src/learning/skill-map-view.ts';
import { stepNote } from '../src/learning/step.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture, explainStep, fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, pageText, roomAsk, sentinel } from './page-room-fixture.mjs';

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
		const read = async (chat) => (await (await app.request(`/${encodeURIComponent(chat)}/map`)).json());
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
				assert.deepEqual((await checks()).map((check) => [check.result, check.dontKnow, check.aided, check.seenHelp, markOf(check, false)]), [['wrong', true, true, true, 'unknown']], text);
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

// Review of the branch, 2026-12-25. Failure cases: a first answer stored as the learner's own work, and a second first answer.
describe('the one first answer of a page room', () => {
	async function visited(t) {
		const store = createSqliteSkillMapStore(':memory:');
		t.after(() => store.close());
		await store.saveMap(home, pageMap());
		await openVisit(store, `${owner}:v`, home, 'page-1');
		return store;
	}
	const stored = { roomId: 'page-1', kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
		callId: 'grade-other', turn: 0, at: new Date().toISOString() };

	it('is helped after a failed reply and a message stored with no step', async (t) => {
		const store = await visited(t);
		const visit = `${owner}:v`;
		const turns = [{ text: answer, step: await roomOpeningStep(store, visit, { text: answer }), outcome: 'failed' }, { text: answer, reply: 'Close. Which way does it go, and why?' }];
		const step = await roomNextStep(store, visit, pageSnapshot(...turns), { text: answer });
		assert.equal(step.kind, 'room-next');
		const snapshot = pageSnapshot(...turns, { text: answer, step, reply: 'Yes.' });
		assert.deepEqual(await judgeSubmission({ store, complete: fakeModel().complete, conversationId: visit, snapshot, submissionId: '3' }), { grade: 'recorded' });
		assertHelped((await store.mapChecks(home, [owner]))[0]);
	});

	it('given in a visit, is not asked for again in the page\'s own chat', () => engineFixture({
		script: ['What do you think happens?', 'And then?', { fails: true }, 'Yes.', 'Good thought.', 'Sure.'], judge: () => right,
	}, async ({ options, settle, requests }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		try {
			const send = async (chat, text, shown, page, line) => { await engine.submit(chat, text, undefined, undefined, undefined, shown, undefined, page, line); await settle(); };
			await send(home, pageGoal, undefined, { id: 'p', name: 'n.txt', text: pageText }, pageLine);
			await send(home, 'maybe salt matters');
			await send(home, 'the salt pulls it');
			const visit = `${owner}:v`;
			await openVisit(store, visit, home, 'page-1');
			await send(visit, answer, question);
			assert.equal((await store.mapChecks(home, [owner])).length, 1);
			for (const text of ['the salt pulls it in', answer]) {
				await send(home, text);
				const { messages, submissions } = await engine.snapshot(home);
				assert.equal(messages.at(-1).text.includes(question), false, 'the question was answered');
				assert.equal(submissions.at(-1).step?.kind, 'room-over');
			}
			assert.ok(requests.at(-1).includes('are finished for today'), 'the tutor knows that the room is answered');
			assert.equal((await store.mapChecks(home, [owner])).length, 1);
		} finally { await engine.close(); await store.close(); }
	}));

	it('given in a visit while the page\'s own chat still showed the question, stays the only one', async (t) => {
		const store = await visited(t);
		await store.recordCheck(`${owner}:v`, { ...stored, submissionId: 'other' });
		const snapshot = pageSnapshot({ text: pageGoal, goalLine: pageLine }, { text: 'The water goes in.' }, { text: 'The salt.', step: roomAsk }, { text: answer, step: explainStep, reply: 'Yes.' });
		assert.deepEqual(await judgeSubmission({ store, complete: fakeModel().complete, conversationId: home, snapshot, submissionId: '4' }), { grade: 'skipped' });
		assert.equal((await store.mapChecks(home, [owner])).length, 1);
	});

	// Outside review, 2026-12-25: two chats submitted before either grade finished, both read an empty map, and both answers were stored.
	/** Answers a grade call with `reply` once `count` of them have started. */
	function together(count, reply) {
		let release;
		const all = new Promise((resolve) => { release = resolve; });
		let started = 0;
		return async () => { if (++started === count) release(); await all; return reply; };
	}
	const paths = [['graded', answer, right], ['given up', 'idk man', skips]];

	for (const [name, text, reply] of paths) {
		it(`is one when two visits are ${name} at the same time, and both get a reply`, () => engineFixture({ judge: together(2, reply) }, async ({ options, prompts, settle }) => {
			const store = createSqliteSkillMapStore(':memory:');
			await store.saveMap(home, pageMap());
			const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true, learnerIds: async () => [owner, 'guest-page'] });
			try {
				const visits = [`${owner}:v1`, `${owner}:v2`];
				for (const visit of visits) await openVisit(store, visit, home, 'page-1');
				for (const visit of visits) await engine.submit(visit, text, undefined, undefined, undefined, question);
				await settle();
				assert.equal(prompts.length, 2, 'both grades started before either was stored');
				for (const visit of visits) assert.ok((await engine.snapshot(visit)).messages.at(-1).text.endsWith(roomDoneLine));
				assert.equal((await store.mapChecks(home, [owner])).length, 1);
			} finally { await engine.close(); await store.close(); }
		}));

		it(`is one when a visit and the page's own chat are ${name} at the same time`, async (t) => {
			const store = await visited(t);
			const visit = `${owner}:v`;
			const complete = together(2, reply);
			const judged = await Promise.all([
				[visit, pageSnapshot({ text, step: await roomOpeningStep(store, visit, { text }), reply: 'Yes.' }), '1'],
				[home, pageSnapshot({ text: pageGoal, goalLine: pageLine }, { text: 'The water goes in.' }, { text: 'The salt.', step: roomAsk }, { text, step: explainStep, reply: 'Yes.' }), '4'],
			].map(([conversationId, snapshot, submissionId]) => judgeSubmission({ store, complete, conversationId, snapshot, submissionId })));
			assert.deepEqual(judged.map(({ grade }) => grade).sort(), ['recorded', 'skipped']);
			assert.equal((await store.mapChecks(home, [owner])).length, 1);
		});
	}
});
