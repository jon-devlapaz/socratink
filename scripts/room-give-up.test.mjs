import assert from 'node:assert/strict';
import test from 'node:test';
import { answerCards } from '../src/learning/answer-card.ts';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { earlierQuestion, seeItRetryBody, stepNote } from '../src/learning/step.ts';
import { roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { pageMap } from './page-room-fixture.mjs';

// Failure case: four simulated visitors (live site, 2026-12-26) sent "I don't know yet" as a room's first message. The note
// called it an answer to judge, so the explanation came behind See it, and then told them what "your answer" left out.
const owner = 'learner-give-up';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const gaveUp = 'I don\'t know yet';
const faults = /is their answer to that question|answered this written question|where their answer went wrong|say in a sentence whether it holds|quote one short phrase/;
const seeItText = 'Questionnaire answers:\n- See the answer?: See it';
const card = { kind: 'reveal-consent', submitLabel: 'Continue', items: [{ name: 'item', prompt: 'See the answer?', required: true, multiple: false,
	choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }] };

/** A room opened from Home (`study`) or as practice, as the one-card page opens it. */
async function room(mode, check) {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, curated.map);
		const id = `${owner}:${mode}`;
		await store.linkMap(id, home, curated.map.rooms[3].id, new Date(), mode);
		await check(store, id);
	} finally { await store.close(); }
}
/** The first message's reply is kept behind the See it card. */
const kept = (text, step) => ({ submissions: [{ id: '1', text, outcome: 'completed', step }],
	messages: [{ role: 'user', submissionId: '1', text }, { role: 'assistant', submissionId: '1', text: '', data: { questionnaire: [card] } }] });

for (const mode of ['study', 'practice']) {
	test(`${mode}: "I don't know yet" as the first message is explained, not judged`, () => room(mode, async (store, id) => {
		const step = await roomOpeningStep(store, id, { text: gaveUp });
		assert.equal(step.noAttempt, true);
		const note = stepNote(step);
		assert.doesNotMatch(note, faults);
		assert.match(note, /as an explanation that you mark/);
		for (const idea of step.keyIdeas) assert.ok(note.includes(idea), 'the tutor still has the key');
		assert.ok(note.includes(`word for word: "${step.next.question}"`), 'the next written question still follows');
		assert.match(earlierQuestion(step), /was not an answer to it/, 'a later turn is not told that it was an answer');
	}));

	test(`${mode}: See it after "I don't know yet" does not say what their answer got wrong`, () => room(mode, async (store, id) => {
		const start = await roomOpeningStep(store, id, { text: gaveUp });
		const step = await roomNextStep(store, id, kept(gaveUp, start), { text: seeItText, seeIt: true });
		assert.equal(step.seeIt, true);
		const note = stepNote(step);
		assert.doesNotMatch(note, faults);
		assert.match(note, /They now pressed See it/);
		assert.ok(note.includes(`word for word: "${start.next.question}"`));
		assert.equal(earlierQuestion(step), undefined, 'a press of See it carries no pairing');
	}));

	test(`${mode}: a wrong answer is still judged, before and after See it`, () => room(mode, async (store, id) => {
		const answer = 'It should check that n is a big number first.';
		const start = await roomOpeningStep(store, id, { text: answer });
		assert.equal(start.noAttempt, undefined);
		assert.match(stepNote(start), /say in a sentence whether it holds/);
		const step = await roomNextStep(store, id, kept(answer, start), { text: seeItText, seeIt: true });
		assert.equal(step.noAttempt, undefined);
		assert.match(stepNote(step), /Say in a sentence where their answer went wrong/);
	}));
}

test('sent back to explain, the tutor is asked where the answer went wrong only if there was one', () => {
	assert.match(seeItRetryBody, /If they gave an answer, say in a sentence where it went wrong/);
});

test('a visit to the learner\'s own page room: "I don\'t know yet" as its first answer is explained, not judged', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		const pageHome = `${owner}:page`;
		await store.saveMap(pageHome, pageMap());
		const id = `${owner}:page-visit`;
		await store.linkMap(id, pageHome, 'page-1', new Date(), 'study');
		const step = await roomOpeningStep(store, id, { text: gaveUp });
		assert.deepEqual([step.firstAnswer, step.noAttempt], [true, true]);
		assert.doesNotMatch(stepNote(step), faults);
		assert.match(stepNote(step), /Socratink ends the room under your reply/);
	} finally { await store.close(); }
});

test('a short try beside "I don\'t know" is still judged, and never called right when it is wrong', () => room('practice', async (store, id) => {
	const hedged = 'I don’t know, maybe it checks that n is big enough?';
	const start = await roomOpeningStep(store, id, { text: hedged });
	const seeIt = await roomNextStep(store, id, kept(hedged, start), { text: seeItText, seeIt: true });
	for (const step of [start, seeIt]) assert.match(stepNote(step), /If their message also holds a try, say in a sentence what holds in it and what does not, and never call a wrong try right/);
}));

test('an explanation cut off after "I don\'t know yet" marks the next answer to that question as helped', () => room('study', async (store, id) => {
	const start = await roomOpeningStep(store, id, { text: gaveUp });
	assert.equal(start.lesson ?? start.reading, undefined, 'nothing else on the screen helped');
	const next = { kind: 'room-next', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas } };
	const state = { submissions: [{ id: '1', text: gaveUp, outcome: 'aborted', step: start }, { id: '2', text: 'It stops at 0.', outcome: 'completed', step: next }],
		messages: [{ role: 'user', submissionId: '1', text: gaveUp }, { role: 'assistant', submissionId: '1', text: 'That is fine. The function must check' },
			{ role: 'user', submissionId: '2', text: 'It stops at 0.' }, { role: 'assistant', submissionId: '2', text: 'That holds.' }] };
	const rooms = new Map([['1', 'base-case'], ['2', 'base-case']]);
	assert.equal(answerCards(state, rooms, false).get('2').helpShown, true);
}));
