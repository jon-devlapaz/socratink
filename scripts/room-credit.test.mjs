import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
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
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, roomLab: lab, curatedMaps: true, roomTutor: true,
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
		for (const name of ['a', 'b']) await store.linkMap(chat(name), home, roomId, new Date(), modes[name] ?? (due ? 'due' : 'study'));
		await play({ says, asked, store, lab, engine, chat, settle, ended,
			send: (name, text) => engine.submit(chat(name), text),
			say: async (name, text) => { const id = await engine.submit(chat(name), text); await ended(name, id); await settle(); return id; },
			checks: async (name) => (await store.checks(chat(name), [owner])).filter((check) => check.kind !== 'placement') });
	} finally {
		await engine.close(); await store.close(); await lab.close(); server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true });
	}
}

test('help read in another chat after an answer was sent does not make that answer helped', () => visits(async ({ says, send, ended, settle, checks, lab }) => {
	let late;
	says.room = (response) => { late = response; };
	const sent = await send('a', 'An answer of my own.');
	await until(async () => late, Boolean);
	says.room = 'It stops because of the base case.';
	await ended('b', await send('b', 'Can I get a hint?'));
	// Not settle: that would wait for the first chat's reply, still held open here.
	await until(async () => (await lab.read(owner, 'recursion', roomId))?.record?.taughtAt, Boolean);
	finish(late, 'A reply.');
	await ended('a', sent); await settle();
	assert.deepEqual((await checks('a')).map(({ aided, unprompted }) => [aided, unprompted]), [[false, true]]);
}));

test('an answer sent just after help stays helped however late its grade is stored', () => visits(async ({ says, say, checks, lab }) => {
	await say('b', 'Can I get a hint?');
	says.grader = undefined;
	await say('a', 'A copied answer.');
	assert.deepEqual(await checks('a'), []);
	// Thirteen hours go by.
	const { record, version } = await lab.read(owner, 'recursion', roomId);
	const before = (at) => new Date(Date.parse(at) - 13 * 3_600_000).toISOString();
	assert.ok(record.taughtAt);
	await lab.write(owner, 'recursion', roomId, { ...record, taughtAt: before(record.taughtAt), talk: record.talk.map((entry) => ({ ...entry, at: before(entry.at) })) }, version);
	says.grader = graded('correct');
	await say('a', 'ok thanks');
	assert.deepEqual((await checks('a')).map(({ aided, unprompted }) => [aided, unprompted]).at(0), [true, false]);
}));

test('a full answer read in one open study visit is help for the same question in another', () => visits(async ({ says, say, checks }) => {
	says.grader = graded('wrong');
	says.room = 'It stops because the base case returns without calling itself.';
	await say('a', 'It returns 0.');
	says.grader = graded('correct');
	await say('b', 'It stops because the base case returns without calling itself.');
	assert.deepEqual((await checks('b')).map(({ aided, unprompted }) => [aided, unprompted]), [[true, false]]);
}));

test('a grade that was lost is stored although a stopped message came between', () => visits(async ({ says, say, send, engine, chat, ended, settle, checks }) => {
	says.grader = undefined;
	await say('a', 'An answer of my own.');
	assert.deepEqual(await checks('a'), []);
	let open;
	says.room = (response) => { open = response; };
	const stopped = await send('a', 'Can I get a hint?');
	await until(async () => open, Boolean);
	await engine.abort(chat('a'), stopped);
	await ended('a', stopped); await settle();
	says.grader = graded('correct');
	says.room = 'A reply.';
	await say('a', 'Another answer.');
	assert.equal((await checks('a')).length, 2);
}));
