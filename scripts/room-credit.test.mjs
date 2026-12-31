import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { footLine, lastAnswerOf, mapView } from '../src/learning/skill-map-view.ts';
import { helpInForce } from '../src/learning/skill-map.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { doorHelp, withDoorHelp } from '../src/server/door-checks.ts';
import { roomHelp } from '../src/server/room-help.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, until } from './durable-engine-fixture.mjs';

const owner = 'learner-credit';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = curated.map.rooms[3].id;
const graded = (result) => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result });

/** Several visits to one library room at once, each a chat of its own on one engine. */
async function visits(play, { due = false, modes = {}, roomTutor = true } = {}) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-room-credit-'));
	const says = { room: 'A reply.', tutor: 'A reply.', grader: graded('correct') };
	const asked = { room: [], tutor: [], grader: [] };
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const part of request) body += part;
		const job = request.url.split('/')[1];
		asked[job].push(JSON.parse(body));
		const said = says[job];
		if (said === undefined) { response.writeHead(400); response.end('{}'); return; }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		if (typeof said === 'function') said(response, asked[job].at(-1)); else finish(response, said);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const work = [];
	const store = createSqliteSkillMapStore(join(directory, 'maps.sqlite'));
	const lab = createSqliteRoomLabStore(join(directory, 'lab.sqlite'));
	// What the engine reads and writes help through, so a test can hold or fail it.
	const door = { read: (...at) => lab.read(...at) };
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, roomLab: door, curatedMaps: true, roomTutor,
		keepAlive: (promise) => { work.push(promise); },
		resolveModel: async (_id, _selection, role) => ({ provider: 'jon-local', modelId: role ?? 'tutor', apiKey: 'none', contextWindow: 128_000, maxTokens: 4096,
			baseUrl: `http://127.0.0.1:${server.address().port}/${role ?? 'tutor'}/v1` }) });
	const chat = (name) => `${owner}:${name}`;
	const settle = async () => { for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); } };
	const ended = (name, id) => until(() => engine.snapshot(chat(name)), ({ submissions }) => submissions.find((entry) => entry.id === id)?.outcome);
	try {
		await store.saveMap(home, curated.map);
		if (due) {
			const at = new Date(Date.now() - 3 * 86_400_000);
			await store.linkMap(chat('earlier'), home, roomId, at);
			await store.recordCheck(chat('earlier'), { roomId, kind: 'recall', result: 'correct', unprompted: true, aided: false, response: 'free', submissionId: 'earlier', callId: 'earlier', turn: 0, at: at.toISOString() });
		}
		for (const name of ['a', 'b', 'c']) await store.linkMap(chat(name), home, roomId, new Date(), modes[name] ?? (due ? 'due' : 'study'));
		await play({ says, asked, store, lab, door, engine, chat, settle, ended,
			send: (name, text) => engine.submit(chat(name), text),
			say: async (name, text) => { const id = await engine.submit(chat(name), text); await ended(name, id); await settle(); return id; },
			checks: async (name) => (await store.checks(chat(name), [owner])).filter((check) => check.kind !== 'placement') });
	} finally {
		await engine.close(); await store.close(); await lab.close(); server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true });
	}
}

const words = ({ aided, unprompted }) => [aided, unprompted];
const ownWork = [false, true];
const helped = [true, false];

test('help read in another chat after an answer was sent does not make that answer helped', () => visits(async ({ says, send, ended, settle, checks }) => {
	let late;
	says.room = (response) => { late = response; };
	const sent = await send('a', 'An answer of my own.');
	await until(async () => late, Boolean);
	says.room = 'It stops because of the base case.';
	await ended('b', await send('b', 'Can I get a hint?'));
	finish(late, 'A reply.');
	await ended('a', sent); await settle();
	assert.deepEqual((await checks('a')).map(words), [ownWork]);
}, { due: true }));

test('help on the screen of one chat counts for an answer in another, though its reply still runs', async (t) => {
	for (const due of [false, true]) await t.test(due ? 'later check' : 'study', () => visits(async ({ says, send, ended, checks, engine, chat }) => {
		let open;
		says.room = (response) => { open = response; chunk(response, { content: 'It stops because of the base case. ' }); };
		const hint = await send('a', 'Can I get a hint?');
		await until(() => engine.snapshot(chat('a')), ({ messages }) => messages.some((message) => message.role === 'assistant' && message.submissionId === hint && message.text));
		says.room = 'A reply.';
		const sent = await send('b', 'It stops because of the base case.');
		await ended('b', sent);
		const stored = await until(() => checks('b'), (found) => found.length);
		finish(open, 'That is all.');
		assert.deepEqual(stored.map((check) => [check.submissionId, ...words(check)]), [[sent, ...helped]]);
	}, { due }));
});

// Astra's third read of PR 753: the finished reply is a See it card and no longer holds the words the learner read.
test('an answer that showed before it went behind a See it card is help in another chat', () => visits(async ({ says, say, checks }) => {
	says.grader = graded('wrong');
	says.tutor = (response) => {
		says.tutor = 'A reply.';
		chunk(response, { content: 'It never gets to zero because n keeps increasing.' });
		finishTool(response, 'mark_reveal', { kind: 'full_answer' }, 'late');
	};
	await say('a', 'It returns 0.');
	says.grader = graded('correct');
	await say('b', 'It never gets to zero because n keeps increasing.');
	assert.deepEqual((await checks('b')).map(words), [helped]);
}, { roomTutor: false }));

test('a correction stored a day later moves neither its answer nor the help before the next one', () => {
	const check = (submissionId, turn, at, more) => ({ roomId, kind: 'recall', response: 'free', unprompted: true, aided: false, result: 'correct', submissionId, callId: `${submissionId}-${at}`, turn, at, ...more });
	const first = check('one', 0, '2026-12-01T09:00:00.000Z', { aided: true, unprompted: false, result: 'wrong' });
	const second = check('two', 1, '2026-12-01T09:05:00.000Z');
	const seen = (checks) => { const { marks, nextCheckAt } = mapView(curated.map, checks).rooms.find((entry) => entry.id === roomId); return [marks, nextCheckAt]; };
	assert.deepEqual(seen([first, second]), [['notYetHelped', 'helped'], '2026-12-02T09:05:00.000Z']);
	const corrected = [first, second, { ...first, result: 'partial', callId: 'again', at: '2026-12-02T09:00:00.000Z' }];
	assert.deepEqual(seen(corrected), [['partlyHelped', 'helped'], '2026-12-02T09:05:00.000Z']);
	assert.equal(lastAnswerOf(corrected, 'home', 'home').submissionId, 'two', 'the corrected answer is not the latest');
	assert.deepEqual(['one', 'two'].map((id) => footLine(curated.map, corrected, id, Date.parse('2026-12-02T10:00:00.000Z')).split('.')[0]), ['Last answer: partly there, in practice', 'Last answer: practiced']);
});

// Astra's second read of PR 753: a note lost in an outage was never written again, so the answer it gave could be copied for credit.
test('help shown while storage was down is found once it is back', () => visits(async ({ says, say, checks, door, lab }) => {
	door.read = async () => { throw new Error('down'); };
	says.grader = graded('wrong');
	says.room = 'It stops because the base case returns without calling itself.';
	await say('a', 'It returns 0.');
	door.read = (...at) => lab.read(...at);
	says.grader = graded('correct');
	await say('b', 'It stops because the base case returns without calling itself.');
	assert.deepEqual((await checks('b')).map(words), [helped]);
}));

test('an answer whose help cannot be read is stored as helped', () => visits(async ({ say, checks, door }) => {
	door.read = async () => { throw new Error('down'); };
	await say('a', 'An answer of my own.');
	assert.deepEqual((await checks('a')).map(words), [helped]);
}));

test('help whose send time is lost still counts', () => visits(async ({ say, store, lab, engine, chat }) => {
	await say('a', 'Can I get a hint?');
	const readChat = async (id) => { const saved = await engine.readChat(id); return { ...saved, submissions: saved.submissions.map(({ at: _at, ...entry }) => entry) }; };
	const found = await roomHelp({ store, conversationId: chat('b'), roomLab: lab, readChat }, { map: curated.map, home, roomId }, new Date(), () => false);
	assert.equal(found.length, 1);
}));

test('help from the door before its record kept a list still counts after more of it', () => {
	const at = (minutes) => new Date(Date.UTC(2026, 11, 29, 9, minutes));
	const old = { tries: [], taughtAt: at(0).toISOString() };
	assert.deepEqual(doorHelp(withDoorHelp(old, at(10)), at(5)), [at(0)]);
	// A full list that starts after the answer may have lost what came before it.
	let full = old;
	for (let minute = 1; minute <= 250; minute += 1) full = withDoorHelp(full, at(minute));
	assert.equal(full.talk.length, 200);
	assert.equal(doorHelp(full, at(5)).length, 1);
});

// The short tutor gives no reply to an answer it has no mark for, so only the other tutor leaves completed answers with no grade.
test('an answer keeps the help it had when it was sent, however late its grade is stored', async (t) => {
	for (const hinted of [false, true]) await t.test(hinted ? 'after a hint in another chat' : 'with no help', () => visits(async ({ says, say, checks, store, lab, engine, chat }) => {
		says.grader = undefined;
		if (hinted) await say('b', 'Can I get a hint?');
		const sent = await say('a', 'An answer.');
		await judgeSubmission({ store, roomLab: lab, readChat: engine.readChat, conversationId: chat('a'), snapshot: await engine.snapshot(chat('a')), submissionId: sent,
			catchUp: true, now: new Date(Date.now() + 13 * 3_600_000), complete: async () => graded('correct') });
		assert.deepEqual((await checks('a')).map((check) => [check.submissionId, ...words(check)]), [[sent, ...hinted ? helped : ownWork]]);
	}, { due: true, roomTutor: false }));
});

test('help after an answer in one chat leaves that answer its credit on the map', () => visits(async ({ say, store, checks }) => {
	const own = await say('b', 'An answer of my own.');
	await say('a', 'Can I get a hint?');
	await say('a', 'It stops at the base case.');
	const all = await store.mapChecks(home, [owner]);
	const helped = helpInForce(all);
	assert.equal((await checks('b'))[0].submissionId, own);
	// The chat linked first has the lower turns, though its answer came second.
	assert.deepEqual(all.filter((check) => check.kind !== 'placement').map((check) => [check.submissionId.startsWith(`${owner}:b/`), helped(check)]), [[false, false], [false, true], [true, false]]);
}, { due: true }));

test('a full answer read in one open study visit is help for the same question in another', () => visits(async ({ says, say, checks }) => {
	says.grader = graded('wrong');
	says.room = 'It stops because the base case returns without calling itself.';
	await say('a', 'It returns 0.');
	says.grader = graded('correct');
	await say('b', 'It stops because the base case returns without calling itself.');
	assert.deepEqual((await checks('b')).map(({ aided, unprompted }) => [aided, unprompted]), [[true, false]]);
}));

// The short tutor gives no reply to an answer it has no mark for, so only the other tutor leaves completed answers with no grade.
test('every answer whose grade was lost is graded, and a stopped message is not', () => visits(async ({ says, say, send, engine, chat, ended, settle, checks }) => {
	says.grader = undefined;
	const first = await say('a', 'An answer of my own.');
	const second = await say('a', 'Another answer.');
	assert.deepEqual(await checks('a'), []);
	let open;
	says.tutor = (response) => { open = response; };
	const stopped = await send('a', 'Can I get a hint?');
	await until(async () => open, Boolean);
	await engine.abort(chat('a'), stopped);
	await ended('a', stopped); await settle();
	says.grader = graded('correct');
	says.tutor = 'A reply.';
	const third = await say('a', 'A third answer.');
	assert.deepEqual((await checks('a')).map(({ submissionId }) => submissionId), [first, second, third]);
}, { roomTutor: false }));
