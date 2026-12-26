import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawMap } from '../src/learning/skill-map.ts';
import * as view from '../src/learning/skill-map-view.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore, mapSubmissionId } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { explainStep, fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, roomAsk } from './page-room-fixture.mjs';

// Failure case: the line at the foot of an answer says "on your own" for an answer given with help, or promises a check
// that no stored answer set.
const owner = 'learner-page';
const chat = `${owner}:one`;
const at = (hours) => new Date(Date.UTC(2026, 11, 1, 15) + hours * 3_600_000);
const map = pageMap();
const snapshot = pageSnapshot({ text: pageGoal, goalLine: pageLine, reply: 'What do you think happens first?' },
	{ text: 'The water goes in, I think.', reply: 'What makes you say that?' }, { text: 'Because the salt pulls it.', step: roomAsk, reply: 'Close.' },
	{ text: 'Water crosses toward the saltier side, which is inside the cell, so it swells.', step: explainStep, reply: 'Yes, that is it.' });

/** What is stored once the server graded the explain answer (submission '4', at hour 0), then any `more` answers: in this
 * chat (`home`), or in a visit to the room as a later check is. */
async function stored({ grade, more = [] } = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(chat, map, at(-1));
	await judgeSubmission({ store, complete: fakeModel({ grade }).complete, conversationId: chat, snapshot, submissionId: '4', now: at(0) });
	for (const [submissionId, home, turn, hour, fields] of more) {
		const id = home ? chat : `${owner}:${submissionId}`;
		if (!home) await openVisit(store, id, chat, 'page-1', at(hour));
		await store.recordCheck(id, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, seenHelp: false, result: 'correct', response: 'free',
			submissionId, callId: `grade-${submissionId}`, turn, at: at(hour).toISOString(), ...fields });
	}
	return store.mapChecks(chat, [owner]);
}
const foot = (checks, submissionId, now = at(1)) => view.footLine(map, checks, submissionId, now.getTime());
const footWith = (words, checks, now) =>
	`${words}. Check from memory ${view.checkTimeWords(view.mapView(map, checks).rooms[0].nextCheckAt, now.getTime())}, on Home.`;

describe('the foot line of an answer in a page room', () => {
	it('the foot line says the stored mark and the next check time', async () => {
		const checks = await stored();
		assert.equal(checks.length, 1);
		const line = foot(checks, '4');
		assert.match(line, /^First answer saved\. Check from memory (today|tomorrow|[A-Z][a-z]+day) at .+, on Home\.$/u);
		assert.equal(line, footWith('First answer saved', checks, at(1)));
	});

	it('it reads this answer\'s mark, not the room\'s latest', async () => {
		const checks = await stored({ more: [['next-day', false, 1, 25, { later: 0 }]] });
		assert.equal(foot(checks, '4', at(26)), footWith('First answer saved', checks, at(26)));
		// The joined map names a visit's answer by its chat too (`mapSubmissionId`).
		assert.equal(foot(checks, mapSubmissionId([chat, `${owner}:next-day`], 1, 'next-day'), at(26)), footWith('Last answer: on your own', checks, at(26)));
	});

	it('no stored check, no line', async () => {
		assert.equal(foot(await stored(), 'unknown'), undefined);
		const skipped = await stored({ grade: '{"skip": true}' });
		assert.deepEqual(skipped, []);
		assert.equal(foot(skipped, '4'), undefined);
	});

	it('a placement answer has no line, and does not shift the next answer\'s mark', async () => {
		const checks = await stored({ more: [['placed', true, 1, -0.5, { kind: 'placement' }]] });
		assert.equal(foot(checks, 'placed'), undefined);
		assert.equal(foot(checks, '4'), footWith('First answer saved', checks, at(1)));
	});

	it('each answer keeps its own mark when the checks come out of turn order, or one was judged twice', async () => {
		const checks = await stored({ more: [['next-day', false, 1, 25, { later: 0 }]] });
		const [helped, own] = checks;
		const lines = (each) => [helped, own].map(({ submissionId }) => foot(each, submissionId, at(26)));
		const inOrder = [footWith('First answer saved', checks, at(26)), footWith('Last answer: on your own', checks, at(26))];
		assert.deepEqual(lines(checks), inOrder);
		assert.deepEqual(lines([own, helped]), inOrder);
		assert.deepEqual(lines([{ ...helped, callId: 'grade-4-first' }, helped, own]), inOrder);
	});

	it('on a map of several rooms it reads the mark in the answer\'s own room', () => {
		const rooms = ['aa', 'bb', 'cc', 'dd'].map((id) => ({ id, title: `Room ${id}`, canDo: `Explain idea ${id}`, ...(id === 'dd' ? { goal: true } : {}) }));
		const wide = drawMap({ goal: 'Explain osmosis', rooms, doors: [['aa', 'bb'], ['bb', 'cc'], ['cc', 'dd']].map(([from, to]) => ({ from, to })) }).value;
		const answer = (roomId, turn, fields) => ({ roomId, kind: 'explain', result: 'correct', response: 'free', submissionId: String(turn), callId: `grade-${turn}`,
			turn, at: at(turn / 60).toISOString(), ...fields });
		const checks = [answer('aa', 1, { unprompted: false, aided: true, seenHelp: true }), answer('bb', 2, { unprompted: true, aided: false, seenHelp: false })];
		const line = (submissionId) => view.footLine(wide, checks, submissionId, at(1).getTime());
		assert.match(line('1'), /^Last answer: with help\./u);
		assert.match(line('2'), /^Last answer: on your own\./u);
	});
});
