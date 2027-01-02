import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { steeringMessages } from '../src/config/chat-message.ts';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { earlierQuestion, keepsRevealBack, nextStep, openFixedQuestion, stepNote, typedRoom, withWrittenEnding, writtenEnding } from '../src/learning/step.ts';
import { pageAsk, roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { askedMap, pageGoal, pageLine, pageMap, sentinel } from './page-room-fixture.mjs';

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
/** The goal, whose reply asked the explain question, with that turn's fields, then what followed. */
const asked = (then = [], fields = {}) => talk([goalSent('g', { step: roomAsk, ...fields }), ...then]);

const storeOf = () => createSqliteSkillMapStore(':memory:');
const stored = (store) => store.latestMap(chat, [owner]);
const noReads = new Proxy({}, { get: (_, name) => () => { throw new Error(`read the store: ${String(name)}`); } });

describe('the explain question of a goal from the learner\'s page', () => {
	it('the goal message itself brings the explain question, and the room is written then', async () => {
		const store = storeOf();
		assert.deepEqual(await pageAsk(store, chat, { goal: pageGoal, line: pageLine }), roomAsk);
		const map = await stored(store);
		assert.deepEqual(map, askedMap());
		assert.equal(map.goal, pageGoal);
		assert.deepEqual(await pageAsk(store, chat, { goal: pageGoal, line: pageLine }), roomAsk, 'a goal sent again asks on the same room');
		assert.deepEqual(await stored(store), askedMap());
	});

	// Failure case: the question could not be written in time for the reply to the goal, and the learner is never asked it,
	// or is asked it while they pressed a card. A goal whose own reply failed is no goal yet: it is sent again (one-room-send).
	it('a goal whose reply brought no question has it asked with the next message, but not on a card press', async () => {
		for (const then of [[], [sent('f', { outcome: 'failed' }), sent('s', { outcome: 'aborted' })]]) {
			for (const text of [plain.text, 'idk', 'Can I get a hint?']) assert.deepEqual(await roomNextStep(storeOf(), chat, talk([goalSent(), ...then]), { text }), roomAsk, text);
		}
		const store = storeOf();
		for (const press of [{ cardHelp: { kind: 'hint' } }, { seeIt: true }, { tryOnceMore: true }]) {
			assert.equal(await roomNextStep(store, chat, talk([goalSent()]), { ...plain, ...press }), undefined, JSON.stringify(press));
			assert.equal(await stored(store), undefined);
		}
	});

	it('the room belongs to the message whose reply completed', async () => {
		const otherGoal = 'Name the parts of a leaf';
		const otherLine = 'The blade and the stalk are the two parts of a leaf.';
		for (const outcome of ['aborted', 'failed']) {
			const store = storeOf();
			const taken = goalSent('x', { text: otherGoal, goalLine: otherLine, outcome });
			assert.equal(await roomNextStep(store, chat, talk([taken]), plain), undefined, outcome);
			assert.deepEqual(await roomNextStep(store, chat, talk([taken, goalSent()]), plain), roomAsk, outcome);
			assert.deepEqual(await stored(store), askedMap(), outcome);
		}
		// A later message with a line does not make a goal of a chat that began without one.
		const store = storeOf();
		assert.equal(await roomNextStep(store, chat, talk([sent('p'), goalSent()]), plain), undefined);
		assert.equal(await stored(store), undefined);
	});

	it('no ask in a linked visit or beside another map', async () => {
		const ready = talk([goalSent()]);
		const linked = storeOf();
		const home = `${owner}:home`;
		await linked.saveMap(home, pageMap());
		assert.equal(await linked.linkMap(chat, home, 'page-1'), true);
		assert.equal(await roomNextStep(linked, chat, ready, plain), undefined);

		const other = storeOf();
		const otherMap = pageMap({ goal: 'Name the parts of a leaf' });
		await other.saveMap(chat, otherMap);
		assert.equal(await roomNextStep(other, chat, ready, plain), undefined);
		assert.equal(await pageAsk(other, chat, { goal: pageGoal, line: pageLine }), undefined);
		assert.deepEqual(await stored(other), otherMap);
	});

	it('no ask when another map was saved for the chat just before this one', async () => {
		const store = storeOf();
		const otherMap = pageMap({ goal: 'Name the parts of a leaf' });
		const racing = { ...store, saveMap: async (id, map) => { await store.saveMap(id, otherMap); return store.saveMap(id, map); } };
		assert.equal(await roomNextStep(racing, chat, talk([goalSent()]), plain), undefined);
		assert.deepEqual(await stored(store), otherMap);
	});

	it('a goal too long for a room gets no ask and no map', async () => {
		const store = storeOf();
		assert.equal(await roomNextStep(store, chat, talk([goalSent('g', { text: 'g'.repeat(201) })]), plain), undefined);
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
		const over = { kind: 'room-over', roomTitle: pageGoal, ownPage: true };
		assert.deepEqual(await next(asked([sent('b', { step: answer })])), over);
		assert.deepEqual(await next(asked([sent('b', { step: answer }), sent('c', { step: over })])), over);
	});

	it('a message stored with no step after the ask leaves the question open', async () => {
		// The engine refuses an answer whose map lookup failed (#658, lookup-failure.test.mjs), so none is stored this way now.
		// Answers stored before that stay as they are: not graded, and the next message is taken as the answer.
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
		const turns = [goalSent()];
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

	it('a study visit, opened before the room had an answer, asks the stored question for its first one', async () => {
		const { practice: _practice, ...first } = start;
		assert.deepEqual(await roomOpeningStep(await visited('study'), visit, plain), { ...first, firstAnswer: true });
	});
});

// Failure case (three-marker test, 2026-12-30): a right answer that ends on a question of its own was taken as a side question, so it was
// never marked. Code keeps open only a plain request, and guesses at nothing else. The grader reads the rest, and its skip keeps the question open too (library-tutor.test.mjs).
describe('a question the learner asks at a page room\'s written question', () => {
	const home = `${owner}:home`;
	const asides = ['can I have a hint?', 'can you explain that word?', 'ok', 'show me my map'];
	// The last three are no answers, which only the grader can tell.
	const answers = ['Is it because the salt holds the water?', 'Maybe the salt pulls it in?', 'How about the salt pulling the water in?', 'Does water move toward the salt?',
		'The salt pulls the water in. How would it get back out, and what stops the cell from bursting?',
		'Water moves toward the salt side, right?', 'I think it swells, is that right?', 'Water crosses toward the salt.',
		`${'The salt inside the cell draws the water across the membrane. '.repeat(5)}Does that cover all of it?`, 'can I see my page?', 'is it ok to check my page first?', 'what does osmosis mean?',
		'When the salt is higher inside, water moves in and the cell swells. Would it burst?', 'What happens is the salt pulls water in. How would it get back out?'];

	it('leaves it open in the page\'s own chat, and a guess put as a question still answers it', async () => {
		const store = storeOf();
		await store.saveMap(chat, pageMap());
		const step = async (text) => (await roomNextStep(store, chat, asked(), { text })).kind;
		for (const text of asides) assert.equal(await step(text), 'room-help', text);
		for (const text of answers) assert.equal(await step(text), 'room-next', text);
	});

	it('does the same in a visit, on the first message and after help', async () => {
		for (const mode of ['study', 'practice']) {
			const store = storeOf();
			await store.saveMap(home, pageMap());
			const visit = `${owner}:${mode}`;
			await store.linkMap(visit, home, 'page-1', new Date(), mode);
			for (const [texts, first, next] of [[asides, 'room-help', 'room-help'], [answers, 'room-start', 'room-next']]) {
				for (const text of texts) {
					assert.equal((await roomOpeningStep(store, visit, { text })).kind, first, `${mode}: ${text}`);
					const help = await roomOpeningStep(store, visit, { text: 'can I have a hint?' });
					assert.equal((await roomNextStep(store, visit, talk([sent('h', { step: help })]), { text })).kind, next, `${mode}: ${text}`);
				}
			}
		}
	});
});

describe('a chat whose goal message kept no line', () => {
	// The option off, a library room and a typed topic all keep no line.
	it('gets no explain step and reads no store', async () => {
		for (const submissions of [[], [sent('p')], [sent('p'), sent('a')], [sent('p'), sent('a'), sent('b')]]) {
			for (const text of [plain.text, 'idk']) assert.equal(await roomNextStep(noReads, chat, talk(submissions), { text }), undefined, text);
		}
	});
});
