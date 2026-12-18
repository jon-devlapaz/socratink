import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { conversationOpening } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';

// Failure case (Jon's prod dogfood, 2026-12-18): "Practice now" before a room's check reopened the room, and the answer
// there moved the check (3:11 PM to 3:13 PM). A helped practice answer reset a week of spacing to one day, and a clean
// one earned credit with no test (Astra, run on main 63e45a3). Rule Jon agreed to: practice never changes the schedule,
// the level or the credit. A room visit is study, practice or due, decided once by the server when the visit opens and
// stored with it. An answer in a practice visit keeps the tutor's feedback and stores no check.
const visitMode = async (...visit) => (await openVisit(...visit)).mode;
const owner = 'learner-practice';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = 'call-stack';
const day = (n, hour = 10) => new Date(Date.UTC(2026, 0, n, hour));
const said = 'Each call waits on the stack until the one it made returns.';
const snapshot = { revision: 1, submissions: [{ id: 'first', text: said, outcome: 'completed' }], messages: [{ role: 'user', submissionId: 'first', text: said }] };
const grader = (grade) => async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', ...grade });
const roomOf = async (store) => mapView(curated.map, await store.mapChecks(home, [owner])).rooms.find((room) => room.id === roomId);

/** Placement had this room right, so it opens on a bare question. The learner answers it on their own on Jan 1 (a study
 * visit) and passes its check on Jan 2: the next check is a week later, Jan 9. */
async function studiedAndChecked() {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, curated.map);
	const placement = await gradePlacement(async () => '{"result":"correct"}', { map: await store.latestMap(home, [owner]), checks: [], roomId,
		check: curated.checks.get(roomId)[0], answer: 'an answer', at: day(1, 9).toISOString(), model: 'test' });
	await store.recordCheck(home, placement);
	const study = `${owner}:study`;
	assert.equal(await visitMode(store, study, home, roomId, day(1)), 'study', 'a room with no check to come is studied');
	assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: study, snapshot, submissionId: 'first', now: day(1) }), { grade: 'recorded' });
	const [first] = await store.checks(study, [owner]);
	const check = `${owner}:check`;
	assert.equal(await visitMode(store, check, home, roomId, day(2, 11)), 'due', 'a room whose check time has come is due');
	await store.recordCheck(check, { ...first, at: day(2, 11).toISOString(), later: 0, submissionId: 'due-1', callId: 'grade-due-1' });
	return store;
}

test('an answer in a practice visit keeps the check date, the rung and the level, whatever its grade', async () => {
	for (const [name, grade] of [['a right answer after help', { aided: true }], ['a clean right answer', {}], ['a wrong answer', { result: 'wrong' }]]) {
		const store = await studiedAndChecked();
		try {
			const before = await roomOf(store);
			assert.equal(before.nextCheckAt, day(9, 11).toISOString(), 'two right answers on two days: the next check is a week on');
			const visit = `${owner}:practice`;
			assert.equal(await visitMode(store, visit, home, roomId, day(5)), 'practice', 'a visit before the check time is practice');
			const stored = (await store.mapChecks(home, [owner])).length;
			assert.deepEqual(await judgeSubmission({ store, complete: grader(grade), conversationId: visit, snapshot, submissionId: 'first', now: day(5) }),
				{ grade: 'practice' }, name);
			const after = await roomOf(store);
			assert.equal((await store.mapChecks(home, [owner])).length, stored, `${name} stores no check`);
			assert.equal(after.nextCheckAt, before.nextCheckAt, `${name} does not move the check`);
			assert.equal(after.level, before.level, `${name} does not change the level`);
			assert.deepEqual(after.toClear, before.toClear, `${name} does not change what is left to clear`);
		} finally {
			await store.close();
		}
	}
});

test('a visit keeps the mode it opened with: practice stays practice past the check time, and on a second open', async () => {
	const store = await studiedAndChecked();
	try {
		const visit = `${owner}:practice`;
		assert.equal(await visitMode(store, visit, home, roomId, day(8)), 'practice');
		assert.equal(await visitMode(store, visit, home, roomId, day(10)), 'practice', 'the same visit opened again after the check time is still practice');
		const before = await roomOf(store);
		// The grade lands after the check came due (a slow grade, or a catch-up pass).
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: visit, snapshot, submissionId: 'first', now: day(10) }), { grade: 'practice' });
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: visit, snapshot, submissionId: 'first', now: day(10), catchUp: true }), { grade: 'practice' });
		assert.equal((await roomOf(store)).nextCheckAt, before.nextCheckAt);
		assert.equal(await dueCheckStep(store, visit, day(10)), undefined, 'a practice visit never opens as the check');
		const check = `${owner}:check-2`;
		assert.equal(await visitMode(store, check, home, roomId, day(10)), 'due', 'the check is its own visit');
		assert.equal((await dueCheckStep(store, check, day(10)))?.kind, 'due-check');
	} finally {
		await store.close();
	}
});

test('a first study visit still counts, all of it: its first answer makes a check time, and its later answers are still graded', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(home, curated.map);
		const visit = `${owner}:study`;
		assert.equal(await visitMode(store, visit, home, roomId, day(1)), 'study');
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: visit, snapshot, submissionId: 'first', now: day(1) }), { grade: 'recorded' });
		assert.equal((await roomOf(store)).nextCheckAt, day(2).toISOString(), 'the first answer starts the clock');
		assert.equal(await visitMode(store, visit, home, roomId, day(1, 11)), 'study', 'the visit does not turn into practice when its own first answer makes a date');
	} finally {
		await store.close();
	}
});

test('a visit stored before modes existed is treated as study, as it was graded then', async () => {
	const store = await studiedAndChecked();
	try {
		const old = `${owner}:old`;
		await store.linkMap(old, home, roomId, day(5));
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: old, snapshot, submissionId: 'first', now: day(5) }), { grade: 'recorded' });
	} finally {
		await store.close();
	}
});

test('the tutor reply in a practice visit is help for the room: a check soon after is not an answer from memory', async () => {
	const store = await studiedAndChecked();
	const roomLab = createSqliteRoomLabStore(':memory:');
	try {
		const visit = `${owner}:practice`;
		await visitMode(store, visit, home, roomId, day(9, 9));
		const replied = { ...snapshot, messages: [...snapshot.messages, { role: 'assistant', submissionId: 'first', text: 'Right: each call waits for the one it made.' }] };
		assert.deepEqual(await judgeSubmission({ store, roomLab, complete: grader({}), conversationId: visit, snapshot: replied, submissionId: 'first', now: day(9, 9) }), { grade: 'practice' });
		assert.equal((await roomLab.read(owner, curated.id, roomId)).record?.taughtAt, day(9, 9).toISOString());
		// The check, two hours later, in its own visit: a right answer is stored as helped.
		const check = `${owner}:check-2`;
		assert.equal(await visitMode(store, check, home, roomId, day(9, 11)), 'due');
		const step = await dueCheckStep(store, check, day(9, 11));
		const due = { revision: 1, submissions: [{ id: 'due', text: said, outcome: 'completed', step }], messages: [{ role: 'user', submissionId: 'due', text: said }] };
		assert.deepEqual(await judgeSubmission({ store, roomLab, complete: grader({}), conversationId: check, snapshot: due, submissionId: 'due', now: day(9, 11) }), { grade: 'recorded' });
		const stored = (await store.checks(check, [owner])).at(-1);
		assert.equal(stored.aided, true);
		assert.equal(stored.unprompted, false);
	} finally {
		await store.close();
		await roomLab.close?.();
	}
});

test('a links table made before modes existed gets the column, and its visits read as having no mode', async () => {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-visit-mode-'));
	const file = join(directory, 'maps.sqlite');
	try {
		const old = new DatabaseSync(file);
		old.exec(`CREATE TABLE socratink_map_links (conversation_id TEXT PRIMARY KEY, map_conversation_id TEXT NOT NULL,
			owner_user_id TEXT NOT NULL, room_id TEXT NOT NULL, created_at TEXT NOT NULL)`);
		old.prepare('INSERT INTO socratink_map_links VALUES (?, ?, ?, ?, ?)').run(`${owner}:old`, home, owner, roomId, day(1).toISOString());
		old.close();
		const store = createSqliteSkillMapStore(file);
		assert.equal(await store.linkMode(`${owner}:old`, [owner]), undefined);
		assert.equal(await store.linkedRoom(`${owner}:old`, [owner]), roomId, 'the old link is kept');
		await store.saveMap(home, curated.map);
		assert.equal(await visitMode(store, `${owner}:new`, home, roomId, day(2)), 'study');
		await store.close();
		const again = createSqliteSkillMapStore(file);
		assert.equal(await again.linkMode(`${owner}:new`, [owner]), 'study', 'opening the file a second time changes nothing');
		await again.close();
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
});

test('the opening the page reads says what the visit is, and says nothing for a visit stored before modes existed', async () => {
	const store = await studiedAndChecked();
	try {
		const practice = `${owner}:practice`;
		await visitMode(store, practice, home, roomId, day(5));
		assert.equal((await conversationOpening(store, practice, { now: () => day(5) })).mode, 'practice');
		assert.equal((await conversationOpening(store, practice, { now: () => day(10) })).mode, 'practice', 'also after the check time passes');
		assert.equal((await conversationOpening(store, `${owner}:study`)).mode, 'study');
		const due = `${owner}:check-2`;
		await visitMode(store, due, home, roomId, day(10));
		const opening = await conversationOpening(store, due, { now: () => day(10) });
		assert.equal(opening.move, 'due');
		assert.equal(opening.mode, 'due');
		const old = `${owner}:old`;
		await store.linkMap(old, home, roomId, day(5));
		assert.equal('mode' in await conversationOpening(store, old, { now: () => day(5) }), false);
	} finally {
		await store.close();
	}
});
