import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { earlierQuestion, keepsRevealBack, nextStep, openFixedQuestion, stepNote, typedRoom, withWrittenEnding, writtenEnding } from '../src/learning/step.ts';
import { roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { pageGoal, pageLine, pageMap, sentinel } from './page-room-fixture.mjs';

// Failure case: a goal read from the learner's page never becomes a question they answer from memory, or it becomes one
// for a goal they took back, too early, twice, or with its key in the tutor's hands before they wrote.
const owner = 'learner-page';
const chat = `${owner}:one`;
const ask = { question: explainQuestion(pageGoal), keyIdeas: [pageLine] };
const roomAsk = { kind: 'room-ask', roomId: 'page-1', roomTitle: pageGoal, ask };
const plain = { text: 'The water goes in, I think.' };

const sent = (id, fields = {}) => ({ id, text: `Message ${id}`, outcome: 'completed', ...fields });
const goalSent = (id = 'g', fields = {}) => sent(id, { text: pageGoal, goalLine: pageLine, ...fields });
const reply = (submissionId, data) => ({ role: 'assistant', submissionId, text: 'What makes you say that?', ...(data ? { data } : {}) });
/** A chat of these messages, each with a short reply. `data` gives a message's reply its marks. */
const talk = (submissions, data = {}) => ({ submissions, messages: submissions.map(({ id }) => reply(id, data[id])) });
/** The chat up to the explain question, with that turn's fields, then what followed. */
const asked = (then = [], fields = {}) => talk([goalSent(), sent('a'), sent('ask', { step: roomAsk, ...fields }), ...then]);

const storeOf = () => createSqliteSkillMapStore(':memory:');
const stored = (store) => store.latestMap(chat, [owner]);
const noReads = new Proxy({}, { get: (_, name) => () => { throw new Error(`read the store: ${String(name)}`); } });

describe('the explain question of a goal from the learner\'s page', () => {
	it('the explain question comes with the third message, and the room is written then', async () => {
		const store = storeOf();
		assert.equal(await roomNextStep(store, chat, talk([goalSent()]), plain), undefined);
		assert.equal(await stored(store), undefined);
		assert.deepEqual(await roomNextStep(store, chat, talk([goalSent(), sent('a')]), plain), roomAsk);
		const map = await stored(store);
		assert.deepEqual(map, pageMap());
		assert.equal(map.goal, pageGoal);
	});

	it('the room belongs to the message whose reply completed', async () => {
		const otherGoal = 'Name the parts of a leaf';
		const otherLine = 'The blade and the stalk are the two parts of a leaf.';
		for (const outcome of ['aborted', 'failed']) {
			const store = storeOf();
			const taken = goalSent('x', { text: otherGoal, goalLine: otherLine, outcome });
			assert.equal(await roomNextStep(store, chat, talk([taken, goalSent()]), plain), undefined, outcome);
			assert.deepEqual(await roomNextStep(store, chat, talk([taken, goalSent(), sent('a')]), plain), roomAsk, outcome);
			assert.deepEqual(await stored(store), pageMap(), outcome);
		}
		const store = storeOf();
		const taken = goalSent('x', { outcome: 'aborted' });
		for (const more of [1, 2, 3]) {
			const state = talk([taken, ...Array.from({ length: more }, (_, at) => sent(`p${at}`))]);
			assert.equal(await roomNextStep(store, chat, state, plain), undefined);
		}
		// A later message with a line does not make a goal of a chat that began without one.
		assert.equal(await roomNextStep(store, chat, talk([sent('p'), goalSent(), sent('a')]), plain), undefined);
		assert.equal(await stored(store), undefined);
	});

	it('a failed or stopped turn does not count toward the ask, and a failed ask is asked again', async () => {
		const store = storeOf();
		const broken = [sent('f', { outcome: 'failed' }), sent('s', { outcome: 'aborted' })];
		assert.equal(await roomNextStep(store, chat, talk([goalSent(), ...broken]), plain), undefined);
		assert.deepEqual(await roomNextStep(store, chat, talk([goalSent(), ...broken, sent('a')]), plain), roomAsk);
		for (const outcome of ['failed', 'aborted']) assert.deepEqual(await roomNextStep(store, chat, asked([], { outcome }), plain), roomAsk, outcome);
	});

	it('no ask on a card press, in a linked visit, or beside another map', async () => {
		const ready = talk([goalSent(), sent('a')]);
		const store = storeOf();
		for (const press of [{ cardHelp: { kind: 'hint' } }, { seeIt: true }, { tryOnceMore: true }]) {
			assert.equal(await roomNextStep(store, chat, ready, { ...plain, ...press }), undefined, JSON.stringify(press));
			assert.equal(await stored(store), undefined);
			assert.deepEqual(await roomNextStep(storeOf(), chat, talk([goalSent(), sent('a'), sent('press')]), plain), roomAsk);
		}

		const linked = storeOf();
		const home = `${owner}:home`;
		await linked.saveMap(home, pageMap());
		assert.equal(await linked.linkMap(chat, home, 'page-1'), true);
		assert.equal(await roomNextStep(linked, chat, ready, plain), undefined);

		const other = storeOf();
		const otherMap = pageMap({ goal: 'Name the parts of a leaf' });
		await other.saveMap(chat, otherMap);
		assert.equal(await roomNextStep(other, chat, ready, plain), undefined);
		assert.deepEqual(await stored(other), otherMap);
	});

	it('no ask when another map was saved for the chat just before this one', async () => {
		const store = storeOf();
		const otherMap = pageMap({ goal: 'Name the parts of a leaf' });
		const racing = { ...store, saveMap: async (id, map) => { await store.saveMap(id, otherMap); return store.saveMap(id, map); } };
		assert.equal(await roomNextStep(racing, chat, talk([goalSent(), sent('a')]), plain), undefined);
		assert.deepEqual(await stored(store), otherMap);
	});

	it('a goal too long for a room gets no ask and no map', async () => {
		const store = storeOf();
		assert.equal(await roomNextStep(store, chat, talk([goalSent('g', { text: 'g'.repeat(201) }), sent('a')]), plain), undefined);
		assert.equal(await stored(store), undefined);
	});

	it('asked once, answered once, then the room is over', async () => {
		const next = (state, text = plain.text) => roomNextStep(noReads, chat, state, { text });
		const answer = { kind: 'room-next', roomTitle: pageGoal, open: ask };
		assert.deepEqual(await next(asked()), answer);
		assert.deepEqual(await next(asked(), 'can I have a hint?'), { kind: 'room-help', roomTitle: pageGoal, open: ask });
		assert.deepEqual(await next(asked(), 'I don\'t know'), { ...answer, noAttempt: true });
		const helped = sent('h', { step: { kind: 'room-help', roomTitle: pageGoal, open: ask } });
		assert.deepEqual(await next(asked([helped])), answer);
		for (const outcome of ['failed', 'aborted']) assert.deepEqual(await next(asked([sent('b', { step: answer, outcome })])), answer, outcome);
		const over = { kind: 'room-over', roomTitle: pageGoal };
		assert.deepEqual(await next(asked([sent('b', { step: answer })])), over);
		assert.deepEqual(await next(asked([sent('b', { step: answer }), sent('c', { step: over })])), over);
	});

	it('a message stored with no step after the ask leaves the question open', async () => {
		// A known gap, the same as in a typed topic's chat: a slow learner lookup stores the answer with no step (engine.ts
		// submit), so it is not graded and the next message is taken as the answer.
		const state = asked([sent('stepless')]);
		assert.deepEqual(openFixedQuestion(state), ask);
		assert.equal((await roomNextStep(noReads, chat, state, plain)).kind, 'room-next');
	});

	it('no re-check interrupts the sitting', async () => {
		const store = storeOf();
		const taught = { g: { reveal: [{ kind: 'partial', target: 'why water moves' }] } };
		const step = async (submissions) => {
			const state = talk(submissions, taught);
			return await roomNextStep(store, chat, state, plain) ?? nextStep(state, plain);
		};
		const turns = [goalSent(), sent('a')];
		const kinds = [];
		for (let turn = 0; turn < 5; turn += 1) {
			const found = await step(turns);
			kinds.push(found?.kind);
			turns.push(sent(`t${turn}`, { step: found }));
		}
		assert.deepEqual(kinds, ['room-ask', 'room-next', 'room-over', 'room-over', 'room-over']);
	});

	it('code shows the question under the reply', () => {
		assert.equal(writtenEnding(roomAsk), ask.question);
		for (const text of ['Good try.', `Good try.\n\n${ask.question}`]) assert.equal(withWrittenEnding(text, roomAsk), `Good try.\n\n${ask.question}`);
		assert.equal(keepsRevealBack(roomAsk), false);
		assert.equal(typedRoom(asked()), 'page-1');
		assert.equal(earlierQuestion(roomAsk), undefined);
		const note = stepNote(roomAsk);
		for (const words of [ask.question, 'Ask no question yourself', 'Never mention this note']) assert.ok(note.includes(words), words);
		assert.ok(!note.includes(sentinel), 'the tutor is not given the key before the learner answers');
		assert.equal(stepNote({ kind: 'room-next', roomTitle: pageGoal, open: ask }).split(`"${pageLine}"`).length, 2);
	});
});

// Failure case: a learner comes back to practise a room from their own page before its check, and the room opens on no
// question, forgets it after a hint, or walks on past the only one it has.
describe('a practice visit to a room from the learner\'s page', () => {
	const home = `${owner}:home`;
	const visit = `${owner}:practice`;
	const hint = { text: 'can I have a hint?' };
	const start = { kind: 'room-start', roomTitle: pageGoal, canDo: pageGoal, move: 'ask', practice: true, question: ask.question, keyIdeas: [pageLine], placed: [] };
	const help = { kind: 'room-help', roomTitle: pageGoal, open: ask };
	const answer = { kind: 'room-next', roomTitle: pageGoal, open: ask };
	/** A room answered an hour ago, so its check is still ahead, and a visit to it in `mode`. */
	async function visited(mode = 'practice') {
		const store = storeOf();
		const before = new Date(Date.now() - 3_600_000);
		await store.saveMap(home, pageMap(), before);
		await store.recordCheck(home, { roomId: 'page-1', kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
			submissionId: '4', callId: 'grade-4', turn: 3, at: before.toISOString() });
		if (mode === 'practice') assert.deepEqual(await openVisit(store, visit, home, 'page-1'), { linked: true, mode });
		else assert.equal(await store.linkMap(visit, home, 'page-1', before, mode), true);
		return store;
	}

	it('opens on the stored question, with the page line as its key and nothing after it', async () => {
		const store = await visited();
		assert.deepEqual(await roomOpeningStep(store, visit, plain), start);
		assert.equal(writtenEnding(start), roomDoneLine);
	});

	it('a hint first leaves the question open, and the next message answers it', async () => {
		const store = await visited();
		const first = await roomOpeningStep(store, visit, hint);
		assert.deepEqual(first, { ...help, start });
		assert.equal(writtenEnding(first), ask.question);
		for (const outcome of ['completed', 'failed', 'aborted']) {
			const state = talk([sent('h', { step: first, outcome })]);
			assert.deepEqual(await roomNextStep(store, visit, state, plain), answer, outcome);
			assert.deepEqual(await roomNextStep(store, visit, state, hint), help, outcome);
			assert.deepEqual(await roomNextStep(store, visit, state, { text: 'I don\'t know' }), { ...answer, noAttempt: true }, outcome);
		}
	});

	it('a failed or stopped first reply leaves the question open', async () => {
		const store = await visited();
		for (const outcome of ['failed', 'aborted']) assert.deepEqual(await roomNextStep(store, visit, talk([sent('a', { step: start, outcome })]), plain), answer, outcome);
	});

	it('one completed answer ends it', async () => {
		const store = await visited();
		const over = { kind: 'room-over', roomTitle: pageGoal };
		assert.deepEqual(await roomNextStep(store, visit, talk([sent('a', { step: start })]), plain), over);
		assert.deepEqual(await roomNextStep(store, visit, talk([sent('h', { step: { ...help, start } }), sent('a', { step: answer })]), plain), over);
	});

	it('a study visit still opens on nothing', async () => {
		assert.equal(await roomOpeningStep(await visited('study'), visit, plain), undefined);
	});
});

describe('a chat whose goal message kept no line', () => {
	it('gets no explain step and reads no store', async () => {
		for (const submissions of [[], [sent('p')], [sent('p'), sent('a')], [sent('p'), sent('a'), sent('b')]]) {
			assert.equal(await roomNextStep(noReads, chat, talk(submissions), plain), undefined);
		}
	});
});
