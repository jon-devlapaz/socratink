import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { steeringMessages } from '../src/config/chat-message.ts';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { earlierQuestion, keepsRevealBack, nextStep, openFixedQuestion, stepNote, typedRoom, withWrittenEnding, writtenEnding } from '../src/learning/step.ts';
import { roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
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
		assert.deepEqual(map, askedMap());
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
			assert.deepEqual(await stored(store), askedMap(), outcome);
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

	// Failure case: a learner who says they do not know, or asks for a hint, is tested on the next line in place of taught.
	const stepUnder = async (submissions, text) => {
		const store = storeOf();
		const step = await roomNextStep(store, chat, talk(submissions), { text });
		assert.deepEqual(await stored(store), step?.kind === 'room-ask' ? askedMap() : undefined, 'the room is written with the question, never before');
		return step;
	};
	/** The step that brings the written question, if this message brings it. Asking for a guess, or teaching after one, does not. */
	const askedUnder = async (submissions, text) => {
		const step = await stepUnder(submissions, text);
		return step?.kind === 'room-guess' ? undefined : step;
	};
	const press = 'Questionnaire answers:\n- Which side is saltier?: ';
	const presses = [sent('u', { text: `${press}I don't know`, cardHelp: { kind: 'unknown' } }), sent('h', { text: `${press}Hint`, cardHelp: { kind: 'hint' } }),
		sent('t', { text: `${press}Try once more`, tryOnceMore: true })];
	const idk = (...ids) => ids.map((id) => sent(id, { text: 'idk' }));

	it('empty-handed messages do not bring the written question', async () => {
		for (const text of ['idk', 'idk man', 'not sure', 'dunno', 'I give up', 'no idea what this means', 'ok', '?', 'what do you mean', 'what\'s the answer?',
			'just tell me', steeringMessages['smaller-step']]) assert.equal(await askedUnder([goalSent(), sent('a')], text), undefined, text);
	});

	it('an empty-handed message does not count as a reply', async () => {
		assert.equal(await askedUnder([goalSent(), ...idk('i')], plain.text), undefined);
		assert.deepEqual(await askedUnder([goalSent(), ...idk('i'), sent('a')], plain.text), roomAsk);
	});

	it('a hint request before the ask gets no written question, and does not count', async () => {
		const hint = 'Can I get a hint?';
		assert.equal(await askedUnder([goalSent(), sent('a')], hint), undefined);
		assert.equal(await askedUnder([goalSent(), sent('h', { text: hint })], plain.text), undefined);
		assert.deepEqual(await askedUnder([goalSent(), sent('a'), sent('h', { text: hint })], plain.text), roomAsk);
	});

	it('card presses do not count', async () => {
		assert.equal(await askedUnder([goalSent(), ...presses], plain.text), undefined);
		assert.deepEqual(await askedUnder([goalSent(), ...presses, sent('a')], plain.text), roomAsk);
	});

	it('a long hedged attempt still counts', async () => {
		const hedged = 'idk exactly. something about fewer workers so they had more say and could ask for better pay at last';
		assert.deepEqual(await askedUnder([goalSent(), sent('a', { text: hedged })], plain.text), roomAsk);
		assert.deepEqual(await askedUnder([goalSent(), sent('a')], hedged), roomAsk);
	});

	it('after three empty-handed messages in a row the next reply brings the question', async () => {
		const three = idk('i1', 'i2', 'i3');
		for (const before of [[], [sent('a')]]) {
			assert.equal(await askedUnder([goalSent(), ...before, ...idk('i1', 'i2')], 'idk'), undefined, 'the third does not bring the question');
			for (const text of ['idk', 'Can I get a hint?', plain.text]) assert.deepEqual(await askedUnder([goalSent(), ...before, ...three], text), roomAsk, text);
		}
		for (const outcome of ['failed', 'aborted']) {
			assert.equal(await askedUnder([goalSent(), ...idk('i1', 'i2'), sent('x', { text: 'idk', outcome })], 'idk'), undefined, outcome);
			assert.deepEqual(await askedUnder([goalSent(), ...three, sent('x', { text: 'idk', step: roomAsk, outcome })], 'idk'), roomAsk, `asked again: ${outcome}`);
		}
	});

	it('an attempt restarts the run of empty-handed messages, and a card press neither adds to it nor breaks it', async () => {
		const restarted = [goalSent(), ...idk('i1', 'i2'), sent('a'), ...idk('i3', 'i4')];
		assert.equal(await askedUnder(restarted, 'idk'), undefined);
		assert.deepEqual(await askedUnder([...restarted, ...idk('i5')], 'idk'), roomAsk);
		const pressed = [goalSent(), ...idk('i1'), ...presses, ...idk('i2')];
		assert.equal(await askedUnder(pressed, 'idk'), undefined);
		assert.deepEqual(await askedUnder([...pressed, ...idk('i3')], 'idk'), roomAsk);
		const ready = talk([goalSent(), ...idk('i1', 'i2', 'i3')]);
		for (const now of [{ cardHelp: { kind: 'unknown' } }, { seeIt: true }, { tryOnceMore: true }]) {
			assert.equal(await roomNextStep(storeOf(), chat, ready, { ...plain, ...now }), undefined, JSON.stringify(now));
		}
	});

	// Failure case: a learner who does not know is told the answer before they wrote one word of their own, or is asked to
	// guess again and again, or guesses as asked and is tested in place of taught.
	const guessAsk = { kind: 'room-guess', move: 'ask' };
	const teach = { kind: 'room-guess', move: 'teach' };
	const guess = 'the salt pulls the water in';
	const hintSent = (id) => sent(id, { text: 'Can I get a hint?' });
	const guessAsked = (id = 'q', fields = {}) => sent(id, { text: 'idk', step: guessAsk, ...fields });

	it('the first plain "I don\'t know" before the question asks for a guess, once', async () => {
		for (const text of ['idk', 'I don\'t know', 'I don’t know.', 'not sure', 'dunno', 'honestly not much', 'Nothing', 'nothing really', 'not a lot', 'not really, sorry']) {
			assert.deepEqual(await stepUnder([goalSent()], text), guessAsk, text);
			assert.deepEqual(await stepUnder([goalSent(), sent('a')], text), guessAsk, `after an attempt: ${text}`);
			for (const step of [guessAsk, teach]) {
				const next = await stepUnder([goalSent(), sent('q', { text: 'idk', step: guessAsk }), sent('r', { text: 'idk', step })], text);
				assert.notDeepEqual(next, guessAsk, `asked before: ${text}`);
			}
		}
		for (const outcome of ['failed', 'aborted']) assert.deepEqual(await stepUnder([goalSent(), guessAsked('q', { outcome })], 'idk'), guessAsk, outcome);
	});

	it('a learner who asked for something else, or tried, is asked for no guess', async () => {
		for (const text of ['Can I get a hint?', 'just tell me', 'idk, what\'s the answer?', 'idk what is it', 'no idea, can you tell me', 'idk, what’s the answer, sorry', 'ok', 'no', 'nope',
			steeringMessages['smaller-step'], steeringMessages['try-unaided'], 'I give up', 'honestly I give up', 'I\'m stuck', 'i am stuck',
			'I don\'t know, maybe the salt pulls it in?', guess]) assert.equal(await stepUnder([goalSent()], text), undefined, text);
		for (const now of [{ cardHelp: { kind: 'unknown' } }, { seeIt: true }, { tryOnceMore: true }]) {
			assert.equal(await roomNextStep(storeOf(), chat, talk([goalSent()]), { text: 'idk', ...now }), undefined, JSON.stringify(now));
		}
	});

	it('the teach turn comes on the guess or on a second "I don\'t know", also after a hint in between', async () => {
		for (const before of [[], [sent('a')]]) for (const between of [[], [hintSent('h')], [sent('k', { text: 'ok' })], presses]) {
			const chatSoFar = [goalSent(), ...before, guessAsked(), ...between];
			for (const text of [guess, 'still no idea', 'still not sure', 'idk', 'nothing', 'I give up']) assert.deepEqual(await stepUnder(chatSoFar, text), teach, text);
			assert.equal(await stepUnder(chatSoFar, 'Can I get a hint?'), undefined);
			for (const now of [{ cardHelp: { kind: 'hint' } }, { seeIt: true }, { tryOnceMore: true }]) {
				assert.equal(await roomNextStep(storeOf(), chat, talk(chatSoFar), { text: guess, ...now }), undefined, JSON.stringify(now));
			}
		}
		for (const outcome of ['failed', 'aborted']) {
			assert.deepEqual(await stepUnder([goalSent(), guessAsked(), sent('t', { text: guess, step: teach, outcome })], guess), teach, `taught again: ${outcome}`);
		}
	});

	// Failure case: code reads "this is boring" as a try, so the full answer shows at once to a learner who wrote none. Code does
	// not judge the words: whatever they are, the step is the same and a marked answer waits behind See it.
	it('the teach step says nothing about whether the message holds a try, and a marked answer waits behind See it', async () => {
		for (const text of ['this is boring', 'hang on a minute', 'asdf asdf asdf', 'the salt pulls water out', 'osmosis', 'I really dont know man', 'explain it to me', 'what is it', 'what\'s the answer?', 'just tell me', 'ok', 'huh']) {
			const step = await stepUnder([goalSent(), guessAsked()], text);
			assert.deepEqual(step, teach, text);
			assert.equal(keepsRevealBack(step), true, text);
		}
	});

	it('the teach turn comes once', async () => {
		for (const [text, next] of [[guess, 'room-ask'], ['idk', undefined]]) {
			assert.equal((await stepUnder([goalSent(), guessAsked(), sent('t', { text, step: teach })], guess))?.kind, next, text);
		}
	});

	it('an owed teach turn beats the cap once', async () => {
		const held = [goalSent(), hintSent('h1'), hintSent('h2')];
		assert.deepEqual(await stepUnder(held, 'idk'), guessAsk);
		for (const text of [guess, 'still no idea']) {
			assert.deepEqual(await stepUnder([...held, guessAsked()], text), teach, text);
			assert.deepEqual(await stepUnder([...held, guessAsked(), sent('t', { text, step: teach })], plain.text), roomAsk, text);
		}
		assert.deepEqual(await stepUnder([...held, hintSent('h3')], 'idk'), roomAsk, 'three held turns still bring the question');
	});

	it('a question of the learner\'s own and a picked choice are answered first, and the teaching is still owed', async () => {
		for (const text of ['what?', 'what do you mean by goal here?', `${press}The inside of the cell`]) {
			assert.equal(await stepUnder([goalSent(), guessAsked()], text), undefined, text);
			assert.deepEqual(await stepUnder([goalSent(), guessAsked(), sent('w', { text })], guess), teach, text);
		}
	});

	// Failure case: asked for a guess, the learner asks what a word means, and is tested on the goal before anyone taught it.
	it('while the teaching is owed no message brings the written question, after an attempt or at the cap', async () => {
		for (const before of [[sent('a')], [hintSent('h1'), hintSent('h2')]]) {
			for (const waiting of [[guessAsked()], [guessAsked(), sent('t', { text: guess, step: teach, outcome: 'failed' })]]) {
				const chatSoFar = [goalSent(), ...before, ...waiting];
				for (const text of ['What does osmosis mean?', 'what?', 'Can I get a hint?', `${press}The inside of the cell`, steeringMessages['smaller-step'], steeringMessages['try-unaided']]) {
					assert.equal(await stepUnder(chatSoFar, text), undefined, text);
					const later = [...chatSoFar, sent('w', { text })];
					assert.deepEqual(await stepUnder(later, guess), teach, `still owed after: ${text}`);
					assert.deepEqual(await stepUnder([...later, sent('u', { text: guess, step: teach })], plain.text), roomAsk, `asked once taught, after: ${text}`);
				}
			}
		}
	});

	// Failure case: asked for a guess, the learner sends only questions, hint requests, picked choices or steering keys, and is
	// never taught and never asked the written question.
	it('after three messages that are not card presses the owed teaching comes whatever the next one says, then the written question', async () => {
		const only = [['What does osmosis mean?'], ['what do you mean?'], ['Can I get a hint?'], [`${press}The inside of the cell`], [steeringMessages['smaller-step']],
			['What does osmosis mean?', 'Can I get a hint?']];
		for (const texts of only) for (const before of [[], [sent('a')]]) {
			const turns = [goalSent(), ...before, guessAsked()];
			const found = [];
			for (let turn = 0; turn < 5; turn += 1) {
				const text = texts[turn % texts.length];
				if (turn === 3) {
					turns.push(...presses, sent('x', { text, outcome: 'failed' }));
					for (const now of [{ cardHelp: { kind: 'hint' } }, { seeIt: true }, { tryOnceMore: true }]) {
						assert.equal(await roomNextStep(storeOf(), chat, talk(turns), { text, ...now }), undefined, JSON.stringify(now));
					}
				}
				const step = await stepUnder(turns, text);
				found.push(step);
				turns.push(sent(`w${turn}`, { text, ...(step ? { step } : {}) }));
			}
			assert.deepEqual(found, [undefined, undefined, undefined, teach, roomAsk], texts.join(' / '));
		}
		assert.equal(await stepUnder([goalSent(), guessAsked(), hintSent('h1'), hintSent('h2'), ...presses], 'Can I get a hint?'), undefined, 'a card press does not count');
	});

	it('"nothing" and "not much" hold the written question, and "no" is an attempt', async () => {
		for (const text of ['nothing', 'not much', 'not really', 'honestly not a lot']) {
			assert.equal(await askedUnder([goalSent(), sent('a')], text), undefined, text);
			assert.equal(await askedUnder([goalSent(), sent('n', { text })], plain.text), undefined, text);
		}
		assert.deepEqual(await askedUnder([goalSent(), sent('a')], 'no'), roomAsk);
	});

	it('no guess is asked for, and none is taught on, in a linked visit or beside another map', async () => {
		const linked = storeOf();
		const home = `${owner}:home`;
		await linked.saveMap(home, pageMap());
		assert.equal(await linked.linkMap(chat, home, 'page-1'), true);
		const other = storeOf();
		await other.saveMap(chat, pageMap({ goal: 'Name the parts of a leaf' }));
		for (const store of [linked, other]) for (const [before, text] of [[[], 'idk'], [[guessAsked()], guess], [[guessAsked()], 'idk']]) {
			assert.equal(await roomNextStep(store, chat, talk([goalSent(), ...before]), { text }), undefined, text);
		}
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
	it('gets no explain step, is asked for no guess, and reads no store', async () => {
		for (const submissions of [[], [sent('p')], [sent('p'), sent('a')], [sent('p'), sent('a'), sent('b')]]) {
			for (const text of [plain.text, 'idk']) assert.equal(await roomNextStep(noReads, chat, talk(submissions), { text }), undefined, text);
		}
	});
});
