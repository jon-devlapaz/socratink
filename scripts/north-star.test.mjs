import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpAgreement, ladderRows, laterChecks, northStar } from './north-star.mjs';

const check = (roomId, at, fields = {}) => JSON.stringify({ roomId, kind: 'explain', unprompted: false, aided: false,
	result: 'correct', response: 'free', early: false, submissionId: '1', callId: 'c', turn: 1, at, ...fields });

test('a practice conversation the next day counts toward its map, and nothing printed names the learner', () => {
	const rows = {
		checks: [
			{ conversation_id: 'ada:1', owner_user_id: 'ada', check_json: check('moon', '2026-12-03T15:00:00.000Z', { aided: true }) },
			// Same submission id as day one: it must not replace the helped answer.
			{ conversation_id: 'ada:2', owner_user_id: 'ada', check_json: check('moon', '2026-12-04T15:00:00.000Z') },
			{ conversation_id: 'bo:1', owner_user_id: 'bo', check_json: check('moon', '2026-12-03T15:00:00.000Z') },
		],
		links: [{ conversation_id: 'ada:2', map_conversation_id: 'ada:1' }],
	};
	const result = northStar(rows);
	assert.equal(result.length, 1, 'a learner who never got help has no row');
	assert.deepEqual({ ...result[0], learner: '' },
		{ learner: '', maps: 1, helped: 1, rightSameSitting: 0, triedLater: 1, rightLater: 1 });
	assert.doesNotMatch(JSON.stringify(result), /ada|moon/u);
	assert.deepEqual(northStar(rows, { since: '2026-12-04' }), [], 'since drops the day-one help');
});

test('help as code saw it can differ from help as graded, and the two views are tallied side by side', () => {
	const rows = {
		checks: [
			// The tutor explained at length without marking it, so the grader called the answer unaided and code did not.
			{ conversation_id: 'cy:1', owner_user_id: 'cy', check_json: check('tide', '2026-12-03T15:00:00.000Z', { seenHelp: true }) },
			{ conversation_id: 'cy:1', owner_user_id: 'cy', check_json: check('tide', '2026-12-04T15:00:00.000Z', { submissionId: '2', seenHelp: false }) },
			{ conversation_id: 'cy:1', owner_user_id: 'cy', check_json: check('moon', '2026-12-03T15:00:00.000Z', { submissionId: '3', aided: true }) },
		],
		links: [],
	};
	assert.deepEqual(northStar(rows).map(({ learner, ...counts }) => counts), [{ maps: 1, helped: 1, rightSameSitting: 0, triedLater: 0, rightLater: 0 }]);
	assert.deepEqual(northStar(rows, { view: 'seen' }).map(({ learner, ...counts }) => counts),
		[{ maps: 1, helped: 2, rightSameSitting: 0, triedLater: 1, rightLater: 1 }], 'an older check with no code view falls back to aided');
	assert.deepEqual(helpAgreement(rows), { both: 0, gradedOnly: 0, seenOnly: 1, neither: 1, notSeen: 1 });
});

test('the ladder counts a practice conversation toward its map, under both rules, and names no learner', () => {
	const rows = {
		checks: [
			{ conversation_id: 'di:1', owner_user_id: 'di', check_json: check('moon', '2026-12-03T15:00:00.000Z', { aided: true }) },
			{ conversation_id: 'di:1', owner_user_id: 'di', check_json: check('moon', '2026-12-03T15:30:00.000Z', { submissionId: '2' }) },
			{ conversation_id: 'di:2', owner_user_id: 'di', check_json: check('moon', '2026-12-04T15:00:00.000Z') },
			// A long tutor reply right after the day-two check: the old rule drops the week rung.
			{ conversation_id: 'di:2', owner_user_id: 'di', check_json: check('moon', '2026-12-04T15:05:00.000Z', { submissionId: '2', seenHelp: true }) },
		],
		links: [{ conversation_id: 'di:2', map_conversation_id: 'di:1' }],
	};
	const strip = (result) => result.map(({ learner, ...counts }) => counts);
	assert.deepEqual(strip(ladderRows(rows)), [{ rooms: 1, day: 1, week: 1, month: 0, climbs: 2, resets: 1, resetsAfterClimb: 1 }]);
	assert.deepEqual(strip(ladderRows(rows, { rule: 'fair' })), [{ rooms: 1, day: 1, week: 1, month: 0, climbs: 2, resets: 0, resetsAfterClimb: 0 }]);
	assert.doesNotMatch(JSON.stringify(ladderRows(rows)), /di|moon/u);
});

// Audit, 2026-12-16: only the first written check of a room on a later day asks a question the learner never saw.
// The ones after it repeat questions they got feedback on, so the two counts stay apart.
test('written checks on a later day are counted apart: a question never seen, and a question seen before', () => {
	const row = (conversation, fields) => ({ conversation_id: conversation, owner_user_id: 'ada', check_json: check('moon', '2026-12-05T15:00:00.000Z', fields) });
	const rows = { links: [], checks: [
		row('ada:1', {}),
		row('ada:2', { later: 0, result: 'wrong' }),
		row('ada:3', { later: 1 }),
		row('ada:4', { later: 2 }),
		row('ada:5', { later: 0 }),
	] };
	assert.deepEqual(laterChecks(rows), { unseen: { answered: 2, right: 1 }, again: { answered: 2, right: 2 } }, 'an answer in a sitting is in neither count');
	assert.deepEqual(laterChecks(rows, { since: '2026-12-06' }), { unseen: { answered: 0, right: 0 }, again: { answered: 0, right: 0 } });
});

// A missed question comes back first (2026-12-31), so a room's first later check can repeat one: `later: 0` no longer means unseen.
test('a missed question that comes back first is counted as seen before, and the last question after it as never seen', () => {
	const row = (at, fields) => ({ conversation_id: 'ada:1', owner_user_id: 'ada', check_json: check('moon', at, fields) });
	const rows = { links: [], checks: [
		row('2026-12-01T09:00:00.000Z', { submissionId: 'a', kind: 'placement', result: 'wrong' }),
		row('2026-12-01T10:00:00.000Z', { submissionId: 'b', item: 1, result: 'wrong' }),
		row('2026-12-02T15:00:00.000Z', { submissionId: 'c', item: 0, later: 0 }),
		row('2026-12-09T15:00:00.000Z', { submissionId: 'd', item: 1, later: 1 }),
		row('2026-12-16T15:00:00.000Z', { submissionId: 'e', item: 3, later: 2, result: 'wrong' }),
	] };
	assert.deepEqual(laterChecks(rows), { unseen: { answered: 1, right: 0 }, again: { answered: 2, right: 2 } });
});
