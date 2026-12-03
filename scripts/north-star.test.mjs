import assert from 'node:assert/strict';
import { test } from 'node:test';
import { helpAgreement, northStar } from './north-star.mjs';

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
