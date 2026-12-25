import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { answerCards, answerRooms } from '../src/learning/answer-card.ts';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { helpedFor } from '../src/learning/help.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { mapView, markOf } from '../src/learning/skill-map-view.ts';
import { curatedStartStep } from '../src/server/curated-start.ts';
import { roomNextStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { explainStep, fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, roomAsk } from './page-room-fixture.mjs';

// Failure case: in a chat that works toward a goal from the learner's own page, an answer nobody wrote a question for is
// graded, the tutor's text map replaces the one room, or the answer the learner gives after talking the idea through
// reads "on your own".
const owner = 'learner-page';
const chat = `${owner}:one`;
const question = explainQuestion(pageGoal);

const goal = { text: pageGoal, goalLine: pageLine, reply: 'What do you think happens first?' };
const firstTry = { text: 'The water goes in, I think.', reply: 'What makes you say that?' };
const askTurn = { text: 'Because the salt pulls it.', step: roomAsk, reply: 'Close.' };
const explained = { text: 'Water crosses toward the saltier side, which is inside the cell, so it swells.', step: explainStep, reply: 'Yes, that is it.' };
const textMap = '```text\nTopic: osmosis\nmembranes    [####......]  2/5\nsalt         [##........]  1/5\n```';
const drafted = JSON.stringify({
	goal: 'Explain osmosis',
	rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
		{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
	doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }],
	placements: [{ turn: 2, roomId: 'membranes', result: 'partial' }],
});

/** A store, with the goal's one-room map unless `map` is false. */
async function storeOf({ map = true } = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	if (map) await store.saveMap(chat, pageMap());
	return store;
}
const judge = (store, model, snapshot, submissionId, more = {}) =>
	judgeSubmission({ store, complete: model.complete, conversationId: chat, snapshot, submissionId, ...more });
const checksOf = (store) => store.mapChecks(chat, [owner]);
const facts = ({ submissionId, roomId, kind, result, aided, seenHelp }) => [submissionId, roomId, kind, result, aided, seenHelp];
const helpReaders = ['roomCredit', 'schedule', 'mark'];
function assertHelped(check, mark = 'helped') {
	assert.equal(check.seenHelp, true);
	assert.deepEqual(helpReaders.filter((reader) => !helpedFor(reader, check)), []);
	assert.equal(markOf(check, false), mark);
}

describe('a chat with no page goal', () => {
	it('drafted and library maps are judged as before', async () => {
		const typed = { text: pageGoal, reply: goal.reply, page: { id: 'p1', name: 'Osmosis', lead: 'The page.' } };
		const placed = [['2', 'membranes', 'placement', 'partial', false, undefined]];
		const shown = fakeModel({ map: drafted });
		const first = await storeOf({ map: false });
		assert.deepEqual(await judge(first, shown, pageSnapshot(typed), '1'), { map: 'waiting' });
		assert.deepEqual(await judge(first, shown, pageSnapshot(typed, { ...firstTry, reply: textMap }), '2'), { map: 'drawn' });
		assert.deepEqual((await checksOf(first)).map(facts), placed);

		const fourth = await storeOf({ map: false });
		const turns = [typed, firstTry, firstTry, firstTry, firstTry];
		assert.deepEqual(await judge(fourth, shown, pageSnapshot(...turns.slice(0, 4)), '4'), { map: 'waiting' });
		assert.deepEqual(await judge(fourth, shown, pageSnapshot(...turns), '5'), { map: 'drawn' });
		assert.deepEqual((await checksOf(fourth)).map(facts), placed);

		const topic = await storeOf({ map: false });
		const start = await curatedStartStep(topic, chat, 'I want to learn recursion.');
		const open = { question: start.question, keyIdeas: start.keyIdeas };
		const library = pageSnapshot({ text: 'I want to learn recursion.', step: start },
			{ text: 'It checks for zero, or it never stops.', step: { kind: 'room-next', roomTitle: start.roomTitle, open }, reply: 'Yes.' });
		assert.deepEqual(await judge(topic, fakeModel({ grade: { roomId: 'base-case' } }), library, '2'), { grade: 'recorded' });
		assert.deepEqual((await checksOf(topic)).map(facts), [['2', 'base-case', 'explain', 'correct', false, false]]);
		assert.deepEqual([...answerCards(library, answerRooms(library), false)].map(([id, card]) => [id, card.room.id, card.helpShown]), [['2', 'base-case', undefined]]);

		const visits = await storeOf({ map: false });
		const home = curatedHomeId(owner, 'recursion');
		await visits.saveMap(home, curatedAtHome(home).map);
		await visits.linkMap(chat, home, 'call-stack', undefined, 'study');
		const visit = pageSnapshot({ text: 'The last call returns first.', reply: 'Yes. What comes next?' }, { text: 'The one before it.', reply: 'Good.' });
		assert.deepEqual(await judge(visits, fakeModel({ grade: { roomId: 'call-stack' } }), visit, '2'), { grade: 'recorded' });
		assert.deepEqual((await visits.checks(chat, [owner])).map(facts), [['2', 'call-stack', 'explain', 'correct', false, false]]);
	});
});

describe('a chat that works toward a goal from the learner\'s page', () => {
	it('a text map in the tutor\'s reply draws nothing in a sitting', async () => {
		const mapped = pageSnapshot(goal, { ...firstTry, reply: textMap });
		for (const map of [false, true]) {
			const store = await storeOf({ map });
			const model = fakeModel({ map: drafted });
			assert.deepEqual(await judge(store, model, mapped, '2'), { grade: 'skipped' }, `map saved: ${map}`);
			assert.deepEqual(model.prompts, []);
			assert.deepEqual(await store.latestMap(chat, [owner]), map ? pageMap() : undefined);
		}
	});

	it('the explain answer is graded on the one room, whatever map the reply to it shows', async () => {
		const store = await storeOf();
		const model = fakeModel({ map: drafted });
		assert.deepEqual(await judge(store, model, pageSnapshot(goal, firstTry, askTurn, { ...explained, reply: `Yes.\n\n${textMap}` }), '4'), { grade: 'recorded' });
		assert.equal(model.prompts.some((prompt) => prompt.startsWith('You plan a skill map')), false);
		assert.deepEqual(await store.latestMap(chat, [owner]), pageMap());
	});

	it('first tries and the ask turn store nothing', async () => {
		const store = await storeOf();
		const model = fakeModel({ map: drafted });
		const state = pageSnapshot(goal, firstTry, askTurn);
		for (const id of ['1', '2', '3']) assert.deepEqual(await judge(store, model, state, id), { grade: 'skipped' }, id);
		// A chat whose goal got no room is past the reply where any other chat draws its map.
		const bare = await storeOf({ map: false });
		assert.deepEqual(await judge(bare, model, pageSnapshot(goal, firstTry, firstTry, firstTry, firstTry), '5'), { grade: 'skipped' });
		assert.equal(await bare.latestMap(chat, [owner]), undefined);
		assert.deepEqual(await checksOf(store), []);
		assert.deepEqual(model.prompts, []);
	});

	it('the explain answer is graded on the question code showed, against the page line', async () => {
		const store = await storeOf({ map: false });
		const asks = { ...askTurn, step: await roomNextStep(store, chat, pageSnapshot(goal, firstTry), { text: askTurn.text }) };
		const answer = { ...explained, step: await roomNextStep(store, chat, pageSnapshot(goal, firstTry, asks), { text: explained.text }) };
		const model = fakeModel();
		assert.deepEqual(await judge(store, model, pageSnapshot(goal, firstTry, asks, answer), '4'), { grade: 'recorded' });
		assert.equal(model.prompts.length, 1);
		const [prompt] = model.prompts;
		assert.equal(prompt.split(question).length, 2, 'the written question shows once');
		assert.ok(prompt.includes(`Tutor's message:\n"""\nClose.\n\n${question}\n"""\n`), 'the question ends the tutor\'s message');
		assert.equal(prompt.split('\n').filter((line) => line === `- ${pageLine}`).length, 1, 'the key is one line');
		assert.ok(prompt.includes('must be "page-1"'));
		for (const { reply } of [goal, firstTry]) assert.equal(prompt.includes(reply), false, reply);
		const [check, ...more] = await checksOf(store);
		assert.deepEqual([check.roomId, check.submissionId, more.length], ['page-1', '4', 0]);
		assertHelped(check);
	});

	it('a day-one explain answer never reads on your own', async () => {
		const words = (count) => `${Array.from({ length: count }, () => 'water').join(' ')}.`;
		const talks = {
			'three short replies that only ask': [goal, firstTry, { ...askTurn, reply: 'Which side is saltier?' }],
			'the answer given on request, unmarked': [goal, { text: 'just tell me', reply: words(25) }, { ...askTurn, reply: 'Does that fit?' }],
			'teaching spread over the replies': [{ ...goal, reply: words(45) }, { ...firstTry, reply: words(45) }, { ...askTurn, reply: words(45) }],
		};
		for (const [name, turns] of Object.entries(talks)) {
			const store = await storeOf();
			const why = {};
			assert.deepEqual(await judge(store, fakeModel(), pageSnapshot(...turns, explained), '4', { why: (found) => Object.assign(why, found) }), { grade: 'recorded' }, name);
			const [check] = await checksOf(store);
			assert.equal(check.result, 'correct');
			assertHelped(check);
			assert.equal(why['socratink.help.page_sitting'], true, 'the trace says that the rule, not the reply, made it help');
		}
	});

	it('card and check agree', async () => {
		const store = await storeOf();
		const state = pageSnapshot(goal, firstTry, askTurn, explained);
		assert.deepEqual(await judge(store, fakeModel(), state, '4'), { grade: 'recorded' });
		const rooms = answerRooms(state);
		assert.deepEqual([...rooms], [['4', 'page-1']]);
		assert.deepEqual([...answerCards(state, rooms, false)], [['4', { question, room: { id: 'page-1', title: pageGoal }, feedback: explained.reply, helpShown: true }]]);
		const [check] = await checksOf(store);
		assert.equal(check.submissionId, '4');
		assertHelped(check);
	});

	it('a guess, and the reply that asked for it, are not in the room and are not graded', async () => {
		const guessed = [{ text: 'idk', step: { kind: 'room-guess', move: 'ask' }, reply: 'That is fine. What would you guess?' },
			{ text: 'The salt pulls the water in.', step: { kind: 'room-guess', move: 'teach', wrote: true }, reply: 'Water moves toward the salt.' }];
		const state = pageSnapshot(goal, ...guessed, askTurn, explained);
		assert.deepEqual([...answerRooms(state)], [['5', 'page-1']]);
		for (const at of ['2', '3']) {
			const model = fakeModel();
			assert.deepEqual(await judge(await storeOf(), model, state, at), { grade: 'skipped' });
			assert.deepEqual(model.prompts, []);
		}
	});

	it('a reveal the tutor marked on the ask reply keeps the grade', async () => {
		const store = await storeOf();
		const model = fakeModel();
		const state = pageSnapshot(goal, firstTry, { ...askTurn, data: { reveal: [{ kind: 'partial', target: 'which side is saltier' }] } }, explained);
		assert.deepEqual(await judge(store, model, state, '4'), { grade: 'recorded' });
		assert.equal(model.prompts.length, 1);
		const [check] = await checksOf(store);
		assert.equal(check.helpRoomId, 'page-1');
		assertHelped(check);
	});

	it('no grade waits on a first try that is never graded', async () => {
		const confirm = `Yes. ${'You named the input where the function answers without calling itself again. '.repeat(5)}`;
		const why = {};
		const store = await storeOf();
		const state = pageSnapshot(goal, firstTry, { ...askTurn, reply: confirm }, explained);
		assert.deepEqual(await judge(store, fakeModel(), state, '4', { gradeWaitMs: 300, why: (found) => Object.assign(why, found) }), { grade: 'recorded' });
		assert.equal('socratink.help.waited_ms' in why, false);
		assertHelped((await checksOf(store))[0]);
	});

	it('I don\'t know on the explain question', async () => {
		const store = await storeOf();
		const state = pageSnapshot(goal, firstTry, askTurn, { text: 'I don\'t know', step: { ...explainStep, noAttempt: true }, reply: 'Water moves toward the salt.' });
		assert.deepEqual(await judge(store, fakeModel(), state, '4'), { grade: 'recorded' });
		const checks = await checksOf(store);
		assert.deepEqual([checks.length, checks[0].result, checks[0].dontKnow], [1, 'wrong', true]);
		assertHelped(checks[0], 'notYetHelped');
		assert.ok(mapView(pageMap(), checks).rooms[0].nextCheckAt);
		assert.equal(answerCards(state, answerRooms(state), false).size, 0);
	});

	// Failure case: "just tell me" ends the room with nothing stored, so no check from memory ever comes.
	const skips = '{"skip": true}';
	const answerTurn = async (text, more = {}) => {
		const step = await roomNextStep(createSqliteSkillMapStore(':memory:'), chat, pageSnapshot(goal, firstTry, askTurn), { text });
		assert.equal(step.kind, 'room-next', text);
		return pageSnapshot(goal, firstTry, askTurn, { text, step, reply: 'Water moves toward the salt.', ...more });
	};
	async function assertGaveUp(store, name) {
		const checks = await checksOf(store);
		assert.deepEqual(checks.map((check) => [...facts(check), check.dontKnow, check.unprompted]), [['4', 'page-1', 'explain', 'wrong', true, true, true, false]], name);
		assertHelped(checks[0], 'notYetHelped');
		assert.ok(mapView(pageMap(), checks).rooms[0].nextCheckAt, name);
	}

	it('just tell me on the explain question stores not there yet, with help', async () => {
		const store = await storeOf();
		const model = fakeModel();
		const why = {};
		const state = await answerTurn('just tell me');
		assert.deepEqual(await judge(store, model, state, '4', { why: (found) => Object.assign(why, found) }), { grade: 'recorded' });
		assert.deepEqual(model.prompts, []);
		assert.equal(why['socratink.grade.gave_up'], true);
		await assertGaveUp(store);
		assert.equal(answerCards(state, answerRooms(state), false).size, 0);
		assert.ok((await store.listMaps([owner]))[0].nextCheckAt, 'Home shows when the check comes');
	});

	it('a give-up the grader skips is stored the same', async () => {
		for (const text of ['give me the answer', 'I give up', 'not sure', 'idk man', 'I have no idea about any of this, please just tell me the answer',
			'just tell me please', 'tell me', 'pls just tell me what it is']) {
			const store = await storeOf();
			assert.deepEqual(await judge(store, fakeModel({ grade: skips }), await answerTurn(text), '4'), { grade: 'recorded' }, text);
			await assertGaveUp(store, text);
		}
	});

	it('live and catch-up store a give-up once', async () => {
		for (const [first, second] of [[{}, { catchUp: true }], [{ catchUp: true }, {}]]) {
			const store = await storeOf();
			const state = await answerTurn('just tell me');
			assert.deepEqual(await judge(store, fakeModel(), state, '4', first), { grade: 'recorded' });
			assert.deepEqual(await judge(store, fakeModel(), state, '4', second), { grade: 'already' });
			await assertGaveUp(store);
		}
	});

	it('an attempt the grader skips, or a give-up whose reply did not finish, stores nothing', async () => {
		for (const text of ['I don\'t know the year but wages rose because workers were scarce', 'I don\'t know, maybe salt pulls water?',
			'idk, I think the salt pulls it', 'It goes in because of salt. Now give me the answer', 'Salt pulls it, tell me if I\'m right', 'don\'t tell me yet',
			// Review, 2026-12-24: a short message with "tell me" in it was read as a give-up. Failure case: "give me a second" ends the room.
			'give me a second', 'tell me more', 'show me a simpler one', 'you didn\'t tell me that part', 'Water goes in. Tell me more']) {
			const store = await storeOf();
			assert.deepEqual(await judge(store, fakeModel({ grade: skips }), await answerTurn(text), '4'), { grade: 'skipped' }, text);
			assert.deepEqual(await checksOf(store), [], text);
		}
		for (const outcome of ['failed', 'aborted']) {
			const store = await storeOf();
			assert.deepEqual(await judge(store, fakeModel(), await answerTurn('just tell me', { outcome }), '4'), {}, outcome);
			assert.deepEqual(await checksOf(store), [], outcome);
		}
	});

	it('a hint, or a stopped reply, between the question and the answer', async () => {
		const between = {
			hint: { text: 'can I have a hint?', step: { kind: 'room-help', roomTitle: pageGoal, open: explainStep.open }, reply: 'Think about the salt.' },
			stopped: { ...explained, outcome: 'aborted', reply: 'Yes, the salt' },
			'stopped before any words': { ...explained, outcome: 'aborted', reply: '' },
		};
		for (const [name, turn] of Object.entries(between)) {
			const store = await storeOf();
			const model = fakeModel();
			const state = pageSnapshot(goal, firstTry, askTurn, turn, explained);
			assert.deepEqual(await judge(store, model, state, '5'), { grade: 'recorded' }, name);
			assert.ok(model.prompts[0].includes(`Tutor's message:\n"""\n${question}\n"""\n`), name);
			assertHelped((await checksOf(store))[0]);
			assert.equal(answerCards(state, answerRooms(state), false).get('5').helpShown, true, name);
		}
	});

	it('catch-up and live agree', async () => {
		const store = await storeOf();
		const model = fakeModel();
		const state = pageSnapshot(goal, firstTry, askTurn, explained);
		for (const id of ['2', '3']) assert.deepEqual(await judge(store, model, state, id, { catchUp: true }), {}, id);
		assert.deepEqual(model.prompts, []);
		assert.deepEqual(await judge(store, model, state, '4', { catchUp: true }), { grade: 'recorded' });
		assert.deepEqual(await judge(store, model, state, '4'), { grade: 'already' });
		const checks = await checksOf(store);
		assert.equal(checks.length, 1);
		assertHelped(checks[0]);
	});

	it('a grade that fails twice or is skipped stores nothing, and Home shows no check time', async () => {
		// A known gap, the same as in a library room: a learner who answered another question than the written one is
		// skipped, and the room ends with no answer and no check to come.
		for (const [grade, expected, calls] of [['{"skip": true}', 'skipped', 1], ['I cannot grade this.', 'failed', 2]]) {
			const store = await storeOf();
			const model = fakeModel({ grade });
			assert.equal((await judge(store, model, pageSnapshot(goal, firstTry, askTurn, explained), '4')).grade, expected);
			assert.equal(model.prompts.length, calls);
			assert.deepEqual(await checksOf(store), []);
			const [row] = await store.listMaps([owner]);
			assert.deepEqual([row.id, row.rooms, row.due, row.nextCheckAt], [chat, 1, [], undefined], expected);
		}
	});
});

describe('a visit to a page room', () => {
	it('that is not a later check stores nothing', async () => {
		const store = await storeOf();
		const visit = pageSnapshot({ text: 'Can we go over it?', reply: 'Which side is saltier?' }, { text: 'The inside is saltier.', reply: 'Yes.' });
		for (const [mode, grade] of [['study', 'skipped'], ['practice', 'practice']]) {
			const id = `${owner}:${mode}`;
			await store.linkMap(id, chat, 'page-1', undefined, mode);
			const model = fakeModel();
			for (const submissionId of ['1', '2']) assert.deepEqual(await judge(store, model, visit, submissionId, { conversationId: id }), { grade }, mode);
			assert.deepEqual(model.prompts, [], mode);
		}
		assert.deepEqual(await checksOf(store), []);
		assert.deepEqual(await judge(store, fakeModel(), pageSnapshot(goal, firstTry, askTurn, explained), '4'), { grade: 'recorded' });
		assert.equal((await checksOf(store)).length, 1);
	});

	it('that is a later check stores the answer, on the learner\'s own when no help came before it', async () => {
		const store = await storeOf();
		const due = `${owner}:due`;
		await store.linkMap(due, chat, 'page-1', undefined, 'due');
		const step = { kind: 'due-check', roomId: 'page-1', title: pageGoal, canDo: pageGoal, question, keyIdeas: [pageLine], later: 0 };
		assert.deepEqual(await judge(store, fakeModel(), pageSnapshot({ text: explained.text, step, reply: 'Yes.' }), '1', { conversationId: due }), { grade: 'recorded' });
		const [check] = await store.checks(due, [owner]);
		assert.deepEqual([check.roomId, check.later, markOf(check, false)], ['page-1', 0, 'own']);
	});
});

describe('a visit to a room of a drafted map', () => {
	it('is still graded when its first message carries a page line', async () => {
		const { placements: _placements, ...plan } = JSON.parse(drafted);
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(chat, drawMap(plan).value);
		const visit = `${owner}:visit`;
		await store.linkMap(visit, chat, 'membranes', undefined, 'study');
		const snapshot = pageSnapshot({ ...goal, reply: 'What does a membrane let through?' }, { text: 'Water but not salt.', reply: 'Yes.' });
		assert.deepEqual(await judge(store, fakeModel({ grade: { roomId: 'membranes' } }), snapshot, '2', { conversationId: visit }), { grade: 'recorded' });
	});
});
