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

test('a page room\'s day-one label comes back on a reload', () => {
	const [check] = checksFor(pageMap(), [{ roomId: 'page-1', aided: true }]);
	const found = { ...rail.mapView(pageMap(), [check]), lastAnswer: rail.lastAnswerOf([check], 'chat', 'chat') };
	assert.deepEqual(rail.railAfterRead(undefined, found, check.submissionId).news, { roomId: 'page-1', text: 'Last answer: with help', event: true });
});
