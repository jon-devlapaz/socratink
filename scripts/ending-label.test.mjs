import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curatedFor } from '../src/learning/curated-maps.ts';
import { recordCheck } from '../src/learning/skill-map.ts';
import * as rail from '../src/learning/skill-map-view.ts';
import { pageMap } from './page-room-fixture.mjs';

const map = curatedFor('recursion').map;
function checksFor(on, answers) {
	const checks = [];
	answers.forEach((fields, turn) => checks.push(recordCheck({ kind: 'explain', unprompted: false, aided: false, result: 'correct', response: 'free', ...fields },
		{ map: on, checks, reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn, at: new Date(Date.UTC(2026, 11, 1, 9, turn)).toISOString() }).value));
	return checks;
}

// One-room browser walk, 2026-12-25: "thanks" after the ending took the label away, and so did a reload.
test('the label of the answer that ended a room stays through a follow-up, a reload and a reopened chat', () => {
	const answers = checksFor(map, [{ roomId: 'base-case' }, { roomId: 'call-stack', aided: true }]);
	const id = answers[1].submissionId;
	const news = { roomId: 'call-stack', text: 'Last answer: with help' };
	const found = { ...rail.mapView(map, answers), lastAnswer: rail.lastAnswerOf(answers, 'chat', 'chat') };
	assert.deepEqual(found.lastAnswer, { roomId: 'call-stack', submissionId: id });
	const shown = rail.railAfterRead(rail.railAfterRead(undefined, rail.mapView(map, answers.slice(0, 1))), found, id);
	assert.deepEqual(shown.news, news);
	assert.equal(rail.railAfterSend(shown, id), shown, 'nothing after the ending is graded, so its label stays');
	assert.equal(rail.railAfterRead(shown, found, id), shown, 'a read that finds nothing new keeps the rail as it is');

	assert.deepEqual(rail.railAfterRead(undefined, found, id).news, news, 'a reload');
	const early = rail.railAfterRead(undefined, found);
	assert.equal(early.news, undefined, 'a chat whose room has not ended says nothing on a reload, as before');
	assert.deepEqual(rail.railAfterRead(early, found, id).news, news, 'the map came before the chat was read');
	assert.equal(rail.railAfterRead(undefined, found, 'another').news, undefined, 'the last answer has no grade: an earlier mark is not its label');
	const later = [...answers, { ...answers[1], submissionId: 'visit/1', callId: 'later', turn: 5 }];
	assert.equal(rail.lastAnswerOf(later, 'chat', 'chat'), undefined, 'the room has a later answer from another chat');
	assert.deepEqual(rail.lastAnswerOf(later, 'visit', 'chat'), { roomId: 'call-stack', submissionId: '1' });
	assert.equal(rail.lastAnswerOf([{ ...answers[0], kind: 'placement' }], 'chat', 'chat'), undefined, 'a placement answer has no label');
});

// Outside review, 2026-12-25: a check answered alone in another conversation put "on your own" beside an ending that was helped.
test('an ending never shows the mark of an answer given in another conversation', () => {
	const read = (answers, chat = 'chat') => ({ ...rail.mapView(map, answers), lastAnswer: rail.lastAnswerOf(answers, chat, 'chat') });
	const helped = checksFor(map, [{ roomId: 'base-case', aided: true }]);
	const id = helped[0].submissionId;
	const ended = rail.railAfterRead(rail.railAfterRead(undefined, read([])), read(helped), id);
	assert.equal(ended.news.text, 'Last answer: with help');
	for (const roomId of ['base-case', 'call-stack']) {
		const elsewhere = read([...helped, { ...helped[0], roomId, aided: false, unprompted: true, kind: 'recall', submissionId: 'visit/1', callId: 'later', turn: 1_000_000,
			at: '2026-12-03T09:00:00.000Z' }]);
		const own = roomId === 'base-case' ? undefined : ended.news;
		assert.equal(rail.railAfterRead(ended, { ...elsewhere, lastAnswer: undefined }).news.text, 'Last answer: on your own', 'the mark that landed');
		const live = rail.railAfterRead(rail.railAfterSend(ended, id), elsewhere, id);
		assert.deepEqual(live.news, own, `a live read, ${roomId}`);
		assert.deepEqual(rail.railAfterRead(live, elsewhere, id).news, own, `the next read, ${roomId}`);
		assert.deepEqual(rail.railAfterRead(undefined, elsewhere, id).news, own, `a reload, ${roomId}`);
	}
	const before = rail.railAfterRead(rail.railAfterRead(undefined, read([])), read([{ ...helped[0], aided: false, submissionId: 'visit/1' }]));
	assert.equal(before.news.text, 'Last answer: on your own', 'news from elsewhere came before the ending');
	assert.equal(rail.railAfterRead(before, before.view, 's9').news, undefined, 'and is not the ending\'s label');
});

test('a new graded answer in this chat still replaces the ending\'s label', () => {
	const answers = checksFor(map, [{ roomId: 'base-case', aided: true }, { roomId: 'call-stack' }, { roomId: 'recursive-step', result: 'wrong' }]);
	const [first, second] = answers.map((check) => check.submissionId);
	const read = (count) => ({ ...rail.mapView(map, answers.slice(0, count)), lastAnswer: rail.lastAnswerOf(answers.slice(0, count), 'chat', 'chat') });
	const ended = rail.railAfterRead(rail.railAfterRead(undefined, read(1)), read(2), second);
	const news = { roomId: 'recursive-step', text: 'Last answer: not there yet' };
	assert.deepEqual(rail.railAfterRead(ended, read(3), second).news, news);
	const replaced = rail.railAfterRead(ended, read(3), second);
	assert.equal(rail.railAfterRead(replaced, read(3), second), replaced, 'and stays on the next read');
	assert.equal(rail.railAfterRead(undefined, read(3), second).news, undefined, 'after a reload only the ending\'s own mark is its label');
	assert.equal(rail.railAfterRead(rail.railAfterRead(undefined, read(0)), read(1), second).news, undefined, `the late grade of ${first}, given before the ending`);
});

test('a page room\'s day-one label comes back on a reload', () => {
	const [check] = checksFor(pageMap(), [{ roomId: 'page-1', aided: true }]);
	const found = { ...rail.mapView(pageMap(), [check]), lastAnswer: rail.lastAnswerOf([check], 'chat', 'chat') };
	assert.deepEqual(rail.railAfterRead(undefined, found, check.submissionId).news, { roomId: 'page-1', text: 'Last answer: with help', event: true });
});
