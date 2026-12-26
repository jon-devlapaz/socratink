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
import { Hono } from 'hono';
import { mountSkillMapRoute } from '../src/server/skill-map-route.ts';
import { conversationOpening, openRoomConversation } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { learnerIdsFrom, storeForConversation } from '../src/server/learner-ids.ts';
import { mapOwners } from '../src/server/skill-map-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { mountPlacementRoute } from '../src/server/placement-route.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { explainQuestion } from '../src/learning/learner-text.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { explainStep, pageGoal, pageLine, pageMap, pageSnapshot, roomAsk, sentinel } from './page-room-fixture.mjs';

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

test('with no room help store, practice leaves no note, so a library room\'s check two hours later is stored as answered', async () => {
	const store = await studiedAndChecked();
	try {
		const visit = `${owner}:practice`;
		await visitMode(store, visit, home, roomId, day(9, 9));
		const replied = { ...snapshot, messages: [...snapshot.messages, { role: 'assistant', submissionId: 'first', text: 'Right: each call waits for the one it made.' }] };
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: visit, snapshot: replied, submissionId: 'first', now: day(9, 9) }), { grade: 'practice' });
		const check = `${owner}:check-2`;
		assert.equal(await visitMode(store, check, home, roomId, day(9, 11)), 'due');
		const step = await dueCheckStep(store, check, day(9, 11));
		const due = { revision: 1, submissions: [{ id: 'due', text: said, outcome: 'completed', step }], messages: [{ role: 'user', submissionId: 'due', text: said }] };
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: check, snapshot: due, submissionId: 'due', now: day(9, 11) }), { grade: 'recorded' });
		const stored = (await store.checks(check, [owner])).at(-1);
		assert.deepEqual([stored.aided, stored.seenHelp ?? false, stored.unprompted], [false, false, true]);
	} finally {
		await store.close();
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

// Home's "Practice now" asks to go back to the room's open conversation. A first sitting left open on a written
// question is a study visit: its answers are stored. Going back to it under "Practice won't move your check" would
// break that promise, so practice starts its own visit. An open practice visit is the one to go back to.
test('Practice now never goes back into a visit whose answers count', async (t) => {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	await store.saveMap(home, curated.map);
	const histories = new Map();
	const snapshot = async (id) => histories.get(id) ?? { revision: 0, messages: [], submissions: [] };
	const app = new Hono();
	mountSkillMapRoute(app, store, undefined, undefined, { snapshot });
	const link = async (id) => {
		const response = await app.request(`/${encodeURIComponent(id)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ from: home, roomId, resume: true }) });
		assert.equal(response.status, 200);
		return response.json();
	};
	const [q1, q2, q3] = curated.checks.get(roomId);
	const asked = (question, next) => ({ kind: 'room-next', roomTitle: 'room', open: { question: question.prompt, keyIdeas: question.keyIdeas },
		next: { question: next.prompt, keyIdeas: next.keyIdeas } });
	const study = `${owner}:study`;
	assert.deepEqual(await link(study), { linked: true, opening: true });
	assert.equal(await store.linkMode(study, [owner]), 'study');
	// The learner answered the first question an hour ago and left: the second waits, and the room has a check tomorrow.
	const hourAgo = new Date(Date.now() - 3_600_000);
	histories.set(study, { revision: 1, messages: [], submissions: [{ id: 'first', text: said, outcome: 'completed', step: asked(q1, q2) }] });
	assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: study, snapshot: { ...snapshot, submissions: [{ id: 'first', text: said, outcome: 'completed' }], messages: [{ role: 'user', submissionId: 'first', text: said }] }, submissionId: 'first', now: hourAgo }), { grade: 'recorded' });
	assert.ok(Date.parse((await roomOf(store)).nextCheckAt) > Date.now());
	const practice = `${owner}:practice`;
	// Links are ordered by the millisecond they were made, then by id. Two made in one millisecond would put the study
	// visit last, so the practice visit waits for the next one, as a learner's second press always does.
	await new Promise((resolve) => setTimeout(resolve, 2));
	assert.deepEqual(await link(practice), { linked: true, opening: true }, 'practice starts its own visit');
	assert.equal(await store.linkMode(practice, [owner]), 'practice');
	histories.set(practice, { revision: 1, messages: [], submissions: [{ id: 'p1', text: said, outcome: 'completed', step: asked(q2, q3) }] });
	assert.deepEqual(await link(`${owner}:again`), { resume: practice, opening: true }, 'an open practice visit is the one to go back to');
});

/** A learner's own map with one answer an hour ago, so the room's check is still ahead, behind the two routes a visit uses. */
async function answeredHome(t, map, id) {
	const from = `${owner}:one`;
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	const before = new Date(Date.now() - 3_600_000);
	await store.saveMap(from, map, before);
	await store.recordCheck(from, { roomId: id, kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
		submissionId: '4', callId: 'grade-4', turn: 3, at: before.toISOString() });
	const app = new Hono();
	const snapshot = async () => ({ revision: 0, messages: [], submissions: [] });
	mountSkillMapRoute(app, store, undefined, undefined, { snapshot });
	mountPlacementRoute(app, { store, modelFor: async () => { throw new Error('no model call'); }, snapshot });
	const visit = `${owner}:practice`;
	const link = await (await app.request(`/${encodeURIComponent(visit)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
		body: JSON.stringify({ from, roomId: id, resume: true }) })).json();
	const { opening } = await (await app.request(`/${encodeURIComponent(visit)}/opening`)).json();
	return { store, visit, from, link, opening };
}

test('Practice now on a room from the learner\'s page opens on its stored question, and never sends the key', async (t) => {
	const { store, visit, from, link, opening } = await answeredHome(t, pageMap(), 'page-1');
	assert.deepEqual(link, { linked: true, opening: true });
	assert.deepEqual(opening, { roomTitle: pageGoal, canDo: pageGoal, move: 'ask', question: explainQuestion(pageGoal), page: true, mode: 'practice' });
	for (const sent of [link, opening]) assert.equal(JSON.stringify(sent).includes(sentinel), false);
	// A guard: practice on it still stores no check, live or caught up.
	const start = { kind: 'room-start', roomTitle: pageGoal, canDo: pageGoal, move: 'ask', practice: true, question: explainQuestion(pageGoal), keyIdeas: [pageLine], placed: [] };
	const answered = { ...snapshot, submissions: [{ ...snapshot.submissions[0], step: start }] };
	for (const catchUp of [false, true]) {
		assert.deepEqual(await judgeSubmission({ store, complete: grader({ roomId: 'page-1' }), conversationId: visit, snapshot: answered, submissionId: 'first', catchUp }), { grade: 'practice' });
	}
	assert.equal((await store.mapChecks(from, [owner])).length, 1);
});

test('Practice now on a room of a drafted map still has no opening', async (t) => {
	const map = drawMap({ goal: 'Explain osmosis',
		rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
			{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
		doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }] }).value;
	const { store, visit, link, opening } = await answeredHome(t, map, 'membranes');
	assert.equal(await store.linkMode(visit, [owner]), 'practice');
	assert.deepEqual(link, { linked: true, opening: false });
	assert.equal(opening, null);
});

// Failure case: the learner left their page's chat on its written question. "Start the room" then opened a second, empty
// room that asked nothing and graded nothing, while the question still waited in the first chat.
const pageHome = `${owner}:one`;
const pageAsked = [{ text: pageGoal, goalLine: pageLine }, { text: 'The water goes in.' }, { text: 'Because of the salt.', step: roomAsk }];

/** The link route over a page chat of these turns: `link` asks for the page's room from a new conversation. */
async function pageChat(t, turns, { from = pageHome, aliases = [] } = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	t.after(() => store.close());
	await store.saveMap(from, pageMap());
	const app = new Hono();
	const snapshot = async (id) => (id === from ? pageSnapshot(...turns) : { revision: 0, messages: [], submissions: [] });
	mountSkillMapRoute(app, store, async () => aliases, undefined, { snapshot });
	const link = async (id, resume = true) => {
		const response = await app.request(`/${encodeURIComponent(id)}/map/link`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ from, roomId: 'page-1', ...(resume && { resume }) }) });
		assert.equal(response.status, 200);
		return response.json();
	};
	return { store, link };
}

test('a page room whose question is still open goes back to its own chat', async (t) => {
	for (const [name, more] of [['just asked', []], ['a hint first', [{ text: 'Give me a hint', step: { kind: 'room-help', roomTitle: pageGoal, open: roomAsk.ask } }]],
		['the reply to the answer failed', [{ text: said, step: explainStep, outcome: 'failed' }]]]) {
		const { store, link } = await pageChat(t, [...pageAsked, ...more]);
		const visit = `${owner}:again`;
		const sent = await link(visit);
		assert.deepEqual(sent, { resume: pageHome, opening: true }, name);
		assert.equal(JSON.stringify(sent).includes(sentinel), false);
		assert.deepEqual(await store.mapLinks(pageHome, [owner]), [], `${name}: no second room is made`);
	}
});

test('a page chat from before sign-in is gone back to by the learner who signed in, and by no one else', async (t) => {
	const guest = 'guest_55555555-5555-4555-8555-555555555555';
	const from = `${guest}:one`;
	const { store, link } = await pageChat(t, pageAsked, { from, aliases: [guest] });
	assert.deepEqual(await link(`${owner}:again`), { resume: from, opening: true });
	assert.deepEqual(await store.mapLinks(from, [owner, guest]), []);
	const stranger = await pageChat(t, pageAsked, { from });
	await assert.rejects(stranger.link(`${owner}:again`), /400/);
});

test('an empty study visit made earlier does not win over the page chat whose question is open', async (t) => {
	const { store, link } = await pageChat(t, pageAsked);
	assert.equal(await visitMode(store, `${owner}:empty`, pageHome, 'page-1'), 'study');
	assert.deepEqual(await link(`${owner}:again`), { resume: pageHome, opening: true });
});

test('a page chat whose question no longer waits is not gone back to', async (t) => {
	const spent = [...pageAsked, { text: said, step: explainStep }];
	for (const [name, turns, resume] of [
		['a page room whose question was given up is not resumed', [...pageAsked, { text: 'Just tell me', step: { ...explainStep, noAttempt: true } }]],
		['an answered page chat with no stored check is not resumed', spent],
		['a question whose reply was stopped was never asked', [...pageAsked.slice(0, 2), { ...pageAsked[2], outcome: 'aborted' }]],
		['a visit that does not ask to resume', pageAsked, false],
	]) {
		const { link } = await pageChat(t, turns);
		assert.deepEqual(await link(`${owner}:again`, resume), { linked: true, opening: true }, name);
	}
});

test('once a page room has a check its visits are practice or due, never the first chat again', async (t) => {
	// The chat is left as asked, so only the stored check can keep the learner out of it.
	for (const [hoursAgo, mode] of [[1, 'practice'], [48, 'due']]) {
		const { store, link } = await pageChat(t, pageAsked);
		await store.recordCheck(pageHome, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free',
			submissionId: '4', callId: 'grade-4', turn: 4, at: new Date(Date.now() - hoursAgo * 3_600_000).toISOString() });
		assert.equal((await link(`${owner}:again`)).resume, undefined, mode);
		assert.equal(await store.linkMode(`${owner}:again`, [owner]), mode);
	}
});

// Going Home with half an answer typed left a check nobody had answered. Starting it again opened a second one, without the words.
test('a check nobody answered yet is gone back to, and one with a hint in it is not', async (t) => {
	const { store, link } = await pageChat(t, pageAsked);
	await store.recordCheck(pageHome, { roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free',
		submissionId: '4', callId: 'grade-4', turn: 4, at: new Date(Date.now() - 48 * 3_600_000).toISOString() });
	const first = `${owner}:check`;
	assert.equal((await link(first)).linked, true);
	assert.deepEqual(await link(`${owner}:again`), { resume: first, opening: true });
	const step = await dueCheckStep(store, first);
	const hinted = pageSnapshot({ text: 'Give me a hint', step: { kind: 'room-help', roomTitle: pageGoal, open: { question: step.question, keyIdeas: step.keyIdeas }, due: step }, reply: 'Think of salt.' });
	assert.equal(await openRoomConversation(store, async () => hinted, owner, pageHome, 'page-1'), undefined, 'help showed there, so the next check is a fresh one');
});

test('a later check already answered after sign-in is not stored again from a guest-era chat of the same learner', async () => {
	// A learner drew this map as a guest, signed in, and passed the room's first later check in a signed-in visit. Then they
	// reopened a room chat left open from their guest days and answered the same later check there (Fable audit of PR 626).
	const guest = 'guest_77777777-7777-4777-8777-777777777777';
	const user = 'user_88888888-8888-4888-8888-888888888888';
	const guestHome = curatedHomeId(guest, 'recursion');
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await store.saveMap(guestHome, curated.map);
		const signedIn = `${user}:check`;
		await store.linkMap(signedIn, guestHome, roomId, day(1));
		const held = curated.checks.get(roomId).at(-1);
		const step = { kind: 'due-check', roomId, title: 'Call stack', question: held.prompt, keyIdeas: held.keyIdeas, later: 0 };
		const answer = (id) => ({ revision: 1, submissions: [{ id, text: said, outcome: 'completed', step }], messages: [{ role: 'user', submissionId: id, text: said }] });
		assert.deepEqual(await judgeSubmission({ store, complete: grader({}), conversationId: signedIn, snapshot: answer('a'), submissionId: 'a', now: day(2) }), { grade: 'recorded' });
		const old = `${guest}:old-room`;
		await store.linkMap(old, guestHome, roomId, day(1, 8));
		// After sign-in the guest id is the user's alias: the engine reads this chat's map under both (learner-ids.ts).
		const both = await storeForConversation(store, old, async (id) => (id === guest || id === user ? [user, guest] : [id]));
		const again = await judgeSubmission({ store: both, complete: grader({}), conversationId: old, snapshot: answer('b'), submissionId: 'b', now: day(2, 12) });
		assert.equal(again.grade, 'skipped', 'one result for each later check, whichever of the learner\'s ids the chat carries');
		assert.equal((await store.mapChecks(guestHome, [user, guest])).filter((check) => check.later === 0).length, 1);
	} finally {
		await store.close();
	}
});

test('a learner\'s ids are the user and the guest ids they took over, and never another learner\'s', async () => {
	const owners = { 'guest-1': 'user-a', 'guest-2': 'user-a', 'guest-3': 'user-b' };
	const ids = learnerIdsFrom({ findAliasOwner: async (id) => owners[id],
		findAliases: async (user) => Object.keys(owners).filter((guest) => owners[guest] === user) });
	assert.deepEqual(await ids('guest-1'), ['user-a', 'guest-1', 'guest-2'], 'a guest id reaches its user and the user\'s other guest ids');
	assert.deepEqual(await ids('user-a'), ['user-a', 'guest-1', 'guest-2']);
	assert.deepEqual(await ids('guest-9'), ['guest-9'], 'a guest who never signed in is only themselves');
	assert.equal((await ids('user-b')).includes('guest-1'), false);
});

test('a send or grade reads the map as one learner, resolved once, and never another account\'s rows', async () => {
	// Astra audit of PR 627: a guest id can move to another account (auth-db.ts createAlias), so ids a caller passes are
	// never widened one by one. The conversation's learner is resolved once and replaces them.
	const a = 'user_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
	const b = 'user_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
	const c = 'user_cccccccc-cccc-4ccc-8ccc-cccccccccccc';
	const guest = 'guest_99999999-9999-4999-8999-999999999999';
	const store = createSqliteSkillMapStore(':memory:');
	const owners = new Map([[guest, a]]);
	let lookups = 0;
	const idsOf = learnerIdsFrom({ findAliasOwner: async (id) => { lookups += 1; return owners.get(id); },
		findAliases: async (user) => [...owners].filter(([, owner]) => owner === user).map(([id]) => id) });
	try {
		const guestHome = curatedHomeId(guest, 'recursion');
		const unrelatedHome = curatedHomeId(c, 'recursion');
		for (const home of [guestHome, unrelatedHome]) await store.saveMap(home, curated.map);
		const visit = `${a}:visit`;
		await store.linkMap(visit, guestHome, roomId, day(1));
		const asA = await storeForConversation(store, visit, idsOf);
		assert.ok(await asA.latestMap(guestHome, [a]), 'while the guest id is A\'s, A reads the map it drew as a guest');

		// Guest claimed by B mid-request: the ids resolved when the operation started hold for all of its reads.
		const resolved = lookups;
		owners.set(guest, b);
		assert.ok(await asA.latestMap(guestHome, mapOwners(a, guestHome)), 'reads keep the learner resolved at the start');
		assert.equal(lookups, resolved, 'no read resolves the learner again');

		// Changed alias: a new operation for A no longer reaches the guest home, now B's, even when the caller names it.
		const afterMove = await storeForConversation(store, visit, idsOf);
		assert.equal(await afterMove.latestMap(guestHome, mapOwners(a, guestHome)), undefined);
		assert.ok(await store.latestMap(guestHome, mapOwners(a, guestHome)), 'the raw store would have read it');

		// Unrelated home: a link to another learner's map reads as nothing.
		assert.equal(await afterMove.latestMap(unrelatedHome, mapOwners(a, unrelatedHome)), undefined);
		assert.deepEqual(await afterMove.mapChecks(unrelatedHome, mapOwners(a, unrelatedHome)), []);

		// Listing maps is the session's own business and is never widened here.
		assert.equal(afterMove.listMaps, store.listMaps);
	} finally {
		await store.close();
	}
});
