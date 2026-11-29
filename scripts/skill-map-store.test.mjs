import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { createSkillMapStore, createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { executeDrawMap, executeRecordCheck } from '../src/learning/skill-map-tools.ts';
import { startDisposablePostgres } from './durable-postgres-fixture.mjs';

// Synthetic learners only. Set DURABLE_TEST_POSTGRES=1 (needs Docker) to run the Postgres backend.
let postgres;
const scratch = mkdtempSync(join(tmpdir(), 'socratink-skill-map-'));
before(async () => { if (process.env.DURABLE_TEST_POSTGRES === '1') postgres = await startDisposablePostgres(); });
after(async () => { await postgres?.stop(); rmSync(scratch, { recursive: true, force: true }); });

const backends = [
	['sqlite', () => { const file = join(scratch, `${randomUUID()}.db`); return () => createSqliteSkillMapStore(file); }],
	['postgres', () => () => createSkillMapStore({ kind: 'postgres', connectionString: postgres.connectionString })],
];

const rooms = [
	{ id: 'base-case', title: 'Base case', canDo: 'Name what stops a recursion' },
	{ id: 'call-stack', title: 'Call stack', canDo: 'Trace calls on the stack' },
	{ id: 'recursive-case', title: 'Recursive case', canDo: 'Shrink the problem each call' },
	{ id: 'write-recursion', title: 'Write recursion', canDo: 'Write a recursive function', goal: true },
];
const doors = [
	{ from: 'base-case', to: 'recursive-case' },
	{ from: 'call-stack', to: 'recursive-case' },
	{ from: 'recursive-case', to: 'write-recursion' },
];
const draw = { goal: 'Understand recursion', rooms, doors };
const recall = { roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' };
const at = (minute) => new Date(Date.UTC(2026, 10, 29, 9, minute));
const context = (conversationId, submissionId, turn, extra = {}) => ({
	conversationId, ownerIds: [conversationId.split(':')[0]], submissionId, turn, now: at(turn), ...extra,
});
const level = (result, id = 'base-case') => result.map.rooms.find((room) => room.id === id).level;

for (const [name, backend] of backends) {
	const skip = name === 'postgres' && process.env.DURABLE_TEST_POSTGRES !== '1' ? 'set DURABLE_TEST_POSTGRES=1' : false;
	const learner = () => `learner-${name}-${randomUUID().slice(0, 8)}`;

	test(`${name}: [tables] writes a map and its checks and reads them back`, { skip }, async () => {
		const open = backend();
		const store = open();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		const map = { mapId: 'map-tables', version: 1, goal: 'Understand recursion', targetLevel: 4, rooms, doors,
			otherBranches: ['Tail calls'], reason: 'First draw' };
		await store.saveMap(conversation, map, at(1));
		const stored = { ...recall, submissionId: 'sub-1', turn: 3, at: at(3).toISOString(),
			result: 'wrong', misconception: 'Thinks the base case runs first', confidence: 'sure' };
		assert.equal(await store.appendCheck(conversation, 'map-tables', stored), true);
		const card = { ...recall, response: 'card', unprompted: false, reasoned: true, submissionId: 'sub-2', turn: 4, at: at(4).toISOString() };
		assert.equal(await store.appendCheck(conversation, 'map-tables', card), true);
		await store.close();
		const reopened = open();
		assert.deepEqual(await reopened.mapVersions(conversation, owners), [map]);
		assert.deepEqual(await reopened.checks(conversation, owners), [stored, card]);
		assert.deepEqual(await reopened.checks(conversation, ['someone-else']), []);
		assert.deepEqual(await reopened.mapVersions(conversation, []), []);
		await reopened.close();
	});

	test(`${name}: [append-only] the store has no update or delete, and a replayed row is not written twice`, { skip }, async () => {
		const store = backend()();
		const methods = Object.keys(store);
		assert.deepEqual(methods.filter((method) => /update|delete|remove|edit|replace/i.test(method)), []);
		const source = readFileSync(new URL('../src/server/skill-map-store.ts', import.meta.url), 'utf8');
		assert.doesNotMatch(source, /\bUPDATE\s+\w+\s+SET\b|\bDELETE\s+FROM\b|\bDO\s+UPDATE\b|\bTRUNCATE\b/i);
		const conversation = `${learner()}:topic`;
		const row = { ...recall, submissionId: 'sub-1', turn: 1, at: at(1).toISOString() };
		assert.equal(await store.appendCheck(conversation, 'map-a', row), true);
		assert.equal(await store.appendCheck(conversation, 'map-a', { ...row, turn: 9, at: at(9).toISOString() }), false);
		assert.equal((await store.checks(conversation, [conversation.split(':')[0]])).length, 1);
		await store.close();
	});

	test(`${name}: [redraw] a re-draw keeps a kept room's id and checks, raises the version, and keeps old versions`, { skip }, async () => {
		const store = backend()();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		const first = await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		assert.ok(first.ok, first.output);
		await executeRecordCheck(store, context(conversation, 'sub-1', 2), recall);
		await executeRecordCheck(store, context(conversation, 'sub-2', 3), recall);
		await executeRecordCheck(store, context(conversation, 'sub-3', 4), { ...recall, roomId: 'call-stack' });
		const split = [
			rooms[0],
			{ id: 'stack-frames', title: 'Stack frames', canDo: 'Say what a frame holds', replaces: ['call-stack'] },
			{ id: 'unwinding', title: 'Unwinding', canDo: 'Trace returns back up', replaces: ['call-stack'] },
			rooms[2],
			rooms[3],
		];
		const splitDoors = [
			{ from: 'base-case', to: 'recursive-case' }, { from: 'stack-frames', to: 'unwinding' },
			{ from: 'unwinding', to: 'recursive-case' }, { from: 'recursive-case', to: 'write-recursion' },
		];
		const second = await executeDrawMap(store, context(conversation, 'sub-4', 5),
			{ ...draw, rooms: split, doors: splitDoors, reason: 'Split the call stack room' });
		assert.ok(second.ok, second.output);
		assert.equal(second.map.version, 2);
		assert.equal(second.map.mapId, first.map.mapId);
		assert.equal(level(second), 4);
		const versions = await store.mapVersions(conversation, owners);
		assert.deepEqual(versions.map((version) => version.version), [1, 2]);
		assert.deepEqual(versions[0].rooms.map((room) => room.id), rooms.map((room) => room.id));
		const checks = await store.checks(conversation, owners);
		assert.equal(checks.filter((check) => check.roomId === 'call-stack').length, 1, 'checks on a removed room stay stored');
		const unknownReplace = await executeDrawMap(store, context(conversation, 'sub-5', 6),
			{ ...draw, rooms: rooms.map((room) => room.id === 'base-case' ? { ...room, replaces: ['never-was'] } : room) });
		assert.equal(unknownReplace.ok, false);
		assert.equal((await store.mapVersions(conversation, owners)).length, 2);
		await store.close();
	});

	test(`${name}: [replay] a replayed draw_map stores no new version`, { skip }, async () => {
		const store = backend()();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		const first = await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		const replay = await executeDrawMap(store, context(conversation, 'sub-0', 2), draw);
		assert.equal(replay.map.version, 1);
		assert.equal(replay.map.mapId, first.map.mapId);
		assert.deepEqual((await store.mapVersions(conversation, owners)).map((version) => version.version), [1]);
		await store.close();
	});

	test(`${name}: [replay] a replayed judgment of one submission is one effective check, after reopening too`, { skip }, async () => {
		const open = backend();
		const store = open();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		const once = await executeRecordCheck(store, context(conversation, 'sub-1', 2), recall);
		assert.equal(level(once), 3);
		const replay = await executeRecordCheck(store, context(conversation, 'sub-1', 3), recall);
		assert.equal(level(replay), 3);
		assert.equal((await store.checks(conversation, owners)).length, 1);
		await store.close();
		const reopened = open();
		const reloaded = await executeRecordCheck(reopened, context(conversation, 'sub-1', 4), recall);
		assert.equal(level(reloaded), 3);
		assert.equal((await reopened.checks(conversation, owners)).length, 1);
		const second = await executeRecordCheck(reopened, context(conversation, 'sub-2', 5), recall);
		assert.equal(level(second), 4, 'a second distinct qualifying answer raises the level');
		const correction = await executeRecordCheck(reopened, context(conversation, 'sub-1', 6), { ...recall, result: 'partial' });
		assert.equal((await reopened.checks(conversation, owners)).length, 3, 'a correction is appended');
		assert.equal(level(correction), 3, 'only the corrected judgment counts for the original answer');
		await reopened.close();
	});

	test(`${name}: [stamps] stored checks carry the server turn and time; input turn or at is rejected`, { skip }, async () => {
		const store = backend()();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		for (const extra of [{ turn: 99 }, { at: '2001-01-01T00:00:00.000Z' }]) {
			const refused = await executeRecordCheck(store, context(conversation, 'sub-1', 7), { ...recall, ...extra });
			assert.equal(refused.ok, false);
			assert.match(refused.output, /record_check was not saved/);
		}
		assert.deepEqual(await store.checks(conversation, owners), []);
		await executeRecordCheck(store, context(conversation, 'sub-1', 7), recall);
		const [stored] = await store.checks(conversation, owners);
		assert.equal(stored.turn, 7);
		assert.equal(stored.at, at(7).toISOString());
		await store.close();
	});

	test(`${name}: [stamps] code forces aided after help on that room and unprompted false on a card`, { skip }, async () => {
		const store = backend()();
		const conversation = `${learner()}:topic`;
		const owners = [conversation.split(':')[0]];
		await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		await executeRecordCheck(store, context(conversation, 'sub-1', 5, { help: [{ roomId: 'base-case', turn: 4 }] }), recall);
		await executeRecordCheck(store, context(conversation, 'sub-2', 6), { ...recall, response: 'card', reasoned: true });
		const [helped, card] = await store.checks(conversation, owners);
		assert.equal(helped.aided, true);
		assert.equal(helped.unprompted, false);
		assert.equal(card.unprompted, false);
		await store.close();
	});
}

test('sqlite: [alias] a guest map is readable after the guest signs in, through History\'s aliases', async () => {
	const authDb = createSqliteAuthDb(':memory:');
	const store = createSqliteSkillMapStore(':memory:');
	const guest = `guest-${randomUUID().slice(0, 8)}`;
	const conversation = `${guest}:topic`;
	await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
	await executeRecordCheck(store, context(conversation, 'sub-1', 2), recall);
	const user = await authDb.createUser(`user-${randomUUID().slice(0, 8)}`, 'learner@example.test');
	await authDb.createAlias(guest, user.id);
	const owners = [user.id, ...await authDb.findAliases(user.id)];
	assert.equal((await store.mapVersions(conversation, owners)).length, 1);
	assert.equal((await store.checks(conversation, owners)).length, 1);
	assert.deepEqual(await store.mapVersions(conversation, [user.id]), []);
	assert.deepEqual(await store.checks(conversation, ['someone-else']), []);
	const signedIn = await executeRecordCheck(store, { ...context(conversation, 'sub-2', 3), ownerIds: owners }, recall);
	assert.ok(signedIn.ok);
	assert.equal(level(signedIn), 4);
	await store.close();
	await authDb.close();
});

test('sqlite: [logs] no log line carries a check row or misconception text', async () => {
	const lines = [];
	const originals = {};
	for (const method of ['log', 'info', 'warn', 'error', 'debug']) {
		originals[method] = console[method];
		console[method] = (...args) => lines.push(args.map(String).join(' '));
	}
	try {
		const store = createSqliteSkillMapStore(':memory:');
		const conversation = `logger-${randomUUID().slice(0, 8)}:topic`;
		const secret = 'Synthetic misconception that must never be logged';
		await executeDrawMap(store, context(conversation, 'sub-0', 1), draw);
		await executeRecordCheck(store, context(conversation, 'sub-1', 2), { ...recall, result: 'wrong', misconception: secret });
		await executeRecordCheck(store, context(conversation, 'sub-2', 3), { ...recall, misconception: secret });
		await executeRecordCheck(store, context(conversation, 'sub-3', 4), { ...recall, roomId: 'nowhere', misconception: secret });
		await executeDrawMap(store, context(conversation, 'sub-4', 5), { ...draw, doors: [...doors, { from: 'write-recursion', to: 'base-case' }] });
		await store.close();
		await assert.rejects(executeRecordCheck(store, context(conversation, 'sub-5', 6), recall));
	} finally {
		Object.assign(console, originals);
	}
	assert.deepEqual(lines, []);
});
