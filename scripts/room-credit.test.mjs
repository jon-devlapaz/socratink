import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { helpInForce } from '../src/learning/skill-map.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { finish, until } from './durable-engine-fixture.mjs';

const owner = 'learner-credit';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = curated.map.rooms[3].id;
const graded = (result) => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result });

/** Several visits to one library room at once, each a chat of its own on one engine. */
async function visits(play, { due = false, modes = {} } = {}) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-room-credit-'));
	const says = { room: 'A reply.', grader: graded('correct') };
	const asked = { room: [], grader: [] };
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
	const door = { read: (...at) => lab.read(...at), write: (...at) => lab.write(...at) };
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, roomLab: door, curatedMaps: true, roomTutor: true,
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

test('help read in another chat after an answer was sent does not make that answer helped', () => visits(async ({ says, send, ended, settle, checks, door, lab }) => {
	let late;
	says.room = (response) => { late = response; };
	// Whatever could not be read as it was sent changes nothing.
	door.read = async () => { throw new Error('down'); };
	const sent = await send('a', 'An answer of my own.');
	door.read = (...at) => lab.read(...at);
	await until(async () => late, Boolean);
	says.room = 'It stops because of the base case.';
	await ended('b', await send('b', 'Can I get a hint?'));
	// Not settle: that would wait for the first chat's reply, still held open here.
	await until(async () => (await lab.read(owner, 'recursion', roomId))?.record?.taughtAt, Boolean);
	finish(late, 'A reply.');
	await ended('a', sent); await settle();
	assert.deepEqual((await checks('a')).map(({ aided, unprompted }) => [aided, unprompted]), [[false, true]]);
}));

test('help counts by when it was given, though its note is stored after the next answer was sent', async (t) => {
	for (const due of [false, true]) await t.test(due ? 'later check' : 'study', () => visits(async ({ says, send, say, ended, settle, checks, door, lab, engine, chat }) => {
		let release;
		const held = new Promise((resolve) => { release = resolve; });
		door.write = async (...at) => { await held; return lab.write(...at); };
		says.room = 'It stops because of the base case.';
		const hint = await send('a', 'Can I get a hint?');
		await until(() => engine.snapshot(chat('a')), ({ messages }) => messages.some((message) => message.role === 'assistant' && message.submissionId === hint && message.text));
		let late;
		says.room = (response) => { late = response; };
		const sent = await send('b', 'It stops because of the base case.');
		await until(async () => late, Boolean);
		assert.equal((await lab.read(owner, 'recursion', roomId)).record.taughtAt, undefined);
		release();
		await until(async () => (await lab.read(owner, 'recursion', roomId)).record.taughtAt, Boolean);
		finish(late, 'A reply.');
		await ended('b', sent); await settle();
		assert.deepEqual((await checks('b')).map(({ submissionId, aided, unprompted }) => [submissionId, aided, unprompted]), [[sent, true, false]]);
	}, { due }));
});

test('a grade that cannot read the room\'s help is not stored, and is right once it can', () => visits(async ({ says, say, checks, door, lab }) => {
	await say('b', 'Can I get a hint?');
	door.read = async () => { throw new Error('down'); };
	const copied = await say('a', 'A copied answer.');
	assert.deepEqual(await checks('a'), []);
	door.read = (...at) => lab.read(...at);
	await say('a', 'Another answer.');
	assert.deepEqual((await checks('a')).filter(({ submissionId }) => submissionId === copied).map(({ aided, unprompted }) => [aided, unprompted]), [[true, false]]);
}));

test('an answer keeps the help it had when it was sent, however late its grade is stored', () => visits(async ({ says, say, checks, store, lab, engine, chat }) => {
	const grade = async (name, submissionId) => judgeSubmission({ store, roomLab: lab, conversationId: chat(name), snapshot: await engine.snapshot(chat(name)), submissionId,
		catchUp: true, now: new Date(Date.now() + 13 * 3_600_000), complete: async () => graded('correct') });
	says.grader = undefined;
	const own = await say('a', 'An answer of my own.');
	await say('b', 'Can I get a hint?');
	const copied = await say('c', 'A copied answer.');
	await grade('a', own); await grade('c', copied);
	assert.deepEqual([...await checks('a'), ...await checks('c')].map(({ submissionId, aided, unprompted }) => [submissionId, aided, unprompted]), [[own, false, true], [copied, true, false]]);
}));

test('help after an answer in one chat leaves that answer its credit on the map', () => visits(async ({ say, store, checks }) => {
	const own = await say('b', 'An answer of my own.');
	await say('a', 'Can I get a hint?');
	await say('a', 'It stops at the base case.');
	const all = await store.mapChecks(home, [owner]);
	const helped = helpInForce(all);
	assert.equal((await checks('b'))[0].submissionId, own);
	// The chat linked first has the lower turns, though its answer came second.
	assert.deepEqual(all.filter((check) => check.kind !== 'placement').map((check) => [check.submissionId.startsWith(`${owner}:b/`), helped(check)]), [[false, true], [true, false]]);
}));

test('a full answer read in one open study visit is help for the same question in another', () => visits(async ({ says, say, checks }) => {
	says.grader = graded('wrong');
	says.room = 'It stops because the base case returns without calling itself.';
	await say('a', 'It returns 0.');
	says.grader = graded('correct');
	await say('b', 'It stops because the base case returns without calling itself.');
	assert.deepEqual((await checks('b')).map(({ aided, unprompted }) => [aided, unprompted]), [[true, false]]);
}));

test('every answer whose grade was lost is graded, and a stopped message is not', () => visits(async ({ says, say, send, engine, chat, ended, settle, checks }) => {
	says.grader = undefined;
	const first = await say('a', 'An answer of my own.');
	const second = await say('a', 'Another answer.');
	assert.deepEqual(await checks('a'), []);
	let open;
	says.room = (response) => { open = response; };
	const stopped = await send('a', 'Can I get a hint?');
	await until(async () => open, Boolean);
	await engine.abort(chat('a'), stopped);
	await ended('a', stopped); await settle();
	says.grader = graded('correct');
	says.room = 'A reply.';
	const third = await say('a', 'A third answer.');
	assert.deepEqual((await checks('a')).map(({ submissionId }) => submissionId), [first, second, third]);
}));
