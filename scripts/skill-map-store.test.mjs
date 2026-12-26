import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { deriveMap, drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { storeForConversation } from '../src/server/learner-ids.ts';
import { createSkillMapStore, createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { startDisposablePostgres } from './durable-postgres-fixture.mjs';

let postgres;
const folder = mkdtempSync(join(tmpdir(), 'socratink-skill-map-'));
before(async () => { if (process.env.DURABLE_TEST_POSTGRES === '1') postgres = await startDisposablePostgres(); });
after(async () => { await postgres?.stop(); rmSync(folder, { recursive: true, force: true }); });

const backends = [
	['sqlite', (file = ':memory:') => createSqliteSkillMapStore(file)],
	['postgres', () => createSkillMapStore({ kind: 'postgres', connectionString: postgres.connectionString })],
];

const input = {
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [
		{ from: 'base-case', to: 'recursive-step' },
		{ from: 'call-stack', to: 'recursive-step' },
		{ from: 'recursive-step', to: 'write-recursion' },
	],
};
const misconception = 'Expects a recursion to stop without a base case';
const judged = (fields = {}) => ({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false,
	result: 'correct', response: 'free', ...fields });

const judgedCheck = () => recordCheck(judged(), { map: drawMap(input).value, checks: [], reveals: [], submissionId: 'p1',
	callId: 'p1:call', turn: 1, at: new Date(Date.UTC(2026, 11, 1)).toISOString() }).value;

/** The server path: the tutor's judgment is checked against the stored map, then stored. */
async function judge(store, conversationId, args, submissionId, turn, callId = `${submissionId}:call`, reveals = []) {
	const map = await store.latestMap(conversationId, [conversationId.split(':')[0]]);
	const checks = await store.checks(conversationId, [conversationId.split(':')[0]]);
	const result = recordCheck(args, { map, checks, reveals, submissionId, callId, turn,
		at: new Date(Date.UTC(2026, 10, 29, turn * 24)).toISOString() });
	assert.equal(result.ok, true, JSON.stringify(result.problems));
	return store.recordCheck(conversationId, result.value);
}

for (const [name, open] of backends) {
	const skip = name === 'postgres' && process.env.DURABLE_TEST_POSTGRES !== '1' ? 'set DURABLE_TEST_POSTGRES=1' : false;
	const learner = `learner-${name}`;
	const id = (suffix) => `${learner}:${suffix}`;

	test(`${name}: writes and reads a map and its checks`, { skip }, async () => {
		const store = open();
		const map = drawMap(input).value;
		assert.equal(await store.saveMap(id('one'), map), true);
		assert.deepEqual(await store.latestMap(id('one'), [learner]), map);
		assert.equal(await judge(store, id('one'), judged({ result: 'wrong', misconception }), 'submission-1', 1), true);
		assert.equal(await judge(store, id('one'), judged(), 'submission-2', 2), true);
		const checks = await store.checks(id('one'), [learner]);
		assert.deepEqual(checks.map((check) => [check.submissionId, check.result, check.turn]),
			[['submission-1', 'wrong', 1], ['submission-2', 'correct', 2]]);
		assert.equal(checks[0].misconception, misconception);
		await store.close();
	});

	test(`${name}: a re-draw keeps old versions, and checks on kept rooms survive it`, { skip }, async () => {
		const store = open();
		const first = drawMap(input).value;
		await store.saveMap(id('redraw'), first);
		await judge(store, id('redraw'), judged(), 'submission-1', 1);
		const second = drawMap({ ...input, reason: 'Renamed the goal',
			rooms: input.rooms.map((room) => room.goal ? { ...room, title: 'Write and test a recursion' } : room) }, first).value;
		assert.equal(await store.saveMap(id('redraw'), second), true);
		assert.equal(await store.saveMap(id('redraw'), second), false, 'a second save of one version writes nothing');
		const replayed = drawMap({ ...input, reason: 'Renamed the goal',
			rooms: input.rooms.map((room) => room.goal ? { ...room, title: 'Write and test a recursion' } : room) }, second).value;
		assert.equal(replayed.version, 2, 'a replayed draw of the latest map is that map');
		assert.equal(await store.saveMap(id('redraw'), replayed), false);
		const latest = await store.latestMap(id('redraw'), [learner]);
		assert.equal(latest.version, 2);
		const state = deriveMap(latest, await store.checks(id('redraw'), [learner]), []);
		assert.equal(state.rooms.find((room) => room.id === 'base-case').level, 1);
		await store.close();
	});

	test(`${name}: a conversation linked to a map adds its checks to that map, after the map's own`, { skip }, async () => {
		const store = open();
		await store.saveMap(id('home'), drawMap(input).value);
		await judge(store, id('home'), judged({ result: 'wrong' }), '1', 1);
		assert.equal(await store.mapHome(id('practice'), [learner]), id('practice'), 'an unlinked conversation is its own home');
		assert.equal(await store.linkMap(id('practice'), id('home'), 'base-case', new Date(Date.UTC(2026, 11, 1))), true);
		assert.equal(await store.linkMap(id('practice'), id('home'), 'call-stack'), false, 'a conversation keeps its first link');
		assert.equal(await store.linkMap(id('again'), id('practice'), 'call-stack', new Date(Date.UTC(2026, 11, 2))), true);
		assert.equal(await store.mapHome(id('practice'), [learner]), id('home'));
		assert.equal(await store.mapHome(id('again'), [learner]), id('home'), 'a link to a linked conversation goes to its map');
		assert.equal(await store.mapHome(id('practice'), ['someone-else']), id('practice'), 'another learner sees no link');
		assert.equal(await store.linkedRoom(id('practice'), [learner]), 'base-case', 'a link keeps the room it started at');
		assert.equal(await store.linkedRoom(id('home'), [learner]), undefined);
		assert.equal(await store.linkedRoom(id('practice'), ['someone-else']), undefined);
		// Each conversation numbers its own submissions from 1: the same id must not collide on the map.
		await store.recordCheck(id('practice'), { ...(await store.checks(id('home'), [learner]))[0], result: 'correct', callId: 'p1' });
		await store.recordCheck(id('again'), { ...(await store.checks(id('home'), [learner]))[0], result: 'partial', callId: 'a1' });
		assert.equal((await store.checks(id('practice'), [learner])).length, 1, 'stored under its own conversation');
		const joined = await store.mapChecks(id('home'), [learner]);
		assert.deepEqual(joined.map((check) => [check.submissionId, check.result]),
			[['1', 'wrong'], [`${id('practice')}/1`, 'correct'], [`${id('again')}/1`, 'partial']]);
		assert.ok(joined[0].turn < joined[1].turn && joined[1].turn < joined[2].turn, 'one ordered run for deriveMap');
		const state = deriveMap(await store.latestMap(id('home'), [learner]), joined, []);
		assert.equal(state.rooms.find((room) => room.id === 'base-case').level, 2, 'all three answers count; with clashing ids only the last would, at level 1');
		assert.deepEqual(await store.mapChecks(id('home'), ['someone-else']), []);
		await store.close();
	});

	test(`${name}: a later check under no learner ids stores nothing, as every read under none finds nothing`, { skip }, async () => {
		const store = open();
		const home = `no-ids-${name}:home`;
		const visit = `no-ids-${name}:visit`;
		await store.saveMap(home, drawMap(input).value);
		await store.linkMap(visit, home, 'base-case');
		const later = (submissionId, ...ids) => store.recordCheck(visit, { ...judgedCheck(), later: 0, submissionId }, ...ids);
		assert.equal(await later('p1'), true);
		assert.equal(await later('p2', []), false);
		assert.equal((await store.checks(visit, [`no-ids-${name}`])).length, 1);
		await store.close();
	});

	test(`${name}: a check that must be its room's first is stored once on its map, however many chats answer it together`, { skip }, async () => {
		const store = open();
		const owner = `first-${name}`;
		const guest = `first-guest-${name}`;
		const home = `${guest}:home`;
		const visits = Array.from({ length: 5 }, (_, index) => `${owner}:tab-${index}`);
		await store.saveMap(home, drawMap(input).value);
		await store.saveMap(`${owner}:other`, drawMap(input).value);
		for (const visit of visits) await store.linkMap(visit, home, 'base-case');
		// The engine's store for one conversation passes the learner's ids and keeps the rest of the call.
		const stores = await Promise.all([home, ...visits].map((chat) => storeForConversation(store, chat, async () => [owner, guest])));
		const together = async (fields) => (await Promise.all([home, ...visits].map((chat, index) => stores[index].recordCheck(chat, { ...judgedCheck(), ...fields }, undefined, true))))
			.filter(Boolean).length;
		assert.equal(await together({}), 1);
		assert.equal(await together({ submissionId: 'p2' }), 0, 'the room has its first');
		assert.equal(await together({ submissionId: 'p3', roomId: 'call-stack' }), 1, 'another room has its own');
		assert.equal(await store.recordCheck(`${owner}:other`, judgedCheck(), undefined, true), true, 'another map has its own');
		assert.equal(await store.recordCheck(visits[0], { ...judgedCheck(), later: 0, submissionId: 'p4' }), true, 'the later check still stores');
		assert.equal(await together({ submissionId: 'p5' }), 0, 'after a later check too');
		await store.close();
	});

	test(`${name}: one later check of a room is stored once on its map, however many chats answer it together`, { skip }, async () => {
		const store = open();
		const owner = `later-${name}`;
		const guest = `later-guest-${name}`;
		const home = `${guest}:home`;
		const chats = Array.from({ length: 6 }, (_, index) => `${owner}:tab-${index}`);
		await store.saveMap(home, drawMap(input).value);
		await store.saveMap(`${owner}:other`, drawMap(input).value);
		for (const chat of chats) await store.linkMap(chat, home, 'base-case');
		const together = async (fields) => (await Promise.all(chats.map((chat) => store.recordCheck(chat, { ...judgedCheck(), ...fields }))))
			.filter(Boolean).length;
		assert.equal(await together({}), chats.length, 'checks with no later count store as before');
		assert.equal(await together({ later: 1, submissionId: 'p2' }), 1, 'the first one to land is stored');
		assert.equal(await together({ later: 0, submissionId: 'p3' }), 0, 'an earlier later check is over');
		assert.equal(await together({ later: 1, submissionId: 'p4', roomId: 'call-stack' }), 1, 'another room has its own later checks');
		assert.equal(await together({ later: 2, submissionId: 'p5' }), 1, 'the next later check stores');
		assert.equal(await store.recordCheck(`${owner}:other`, { ...judgedCheck(), later: 0 }), true, 'another map has its own later checks');
		assert.equal(await store.recordCheck(home, { ...judgedCheck(), later: 2, submissionId: 'p6' }, [owner, guest]), false,
			'a chat from guest days finds the signed-in result under the learner\'s ids');
		assert.deepEqual((await store.mapChecks(home, [owner, guest])).filter((check) => check.later !== undefined).map((check) => [check.roomId, check.later]).sort(),
			[['base-case', 1], ['base-case', 2], ['call-stack', 1]]);
		await store.close();
	});

	test(`${name}: lists each map the learner and their guest aliases own once, latest activity first`, { skip }, async () => {
		const store = open();
		const owner = `lister-${name}`;
		const guest = `lister-guest-${name}`;
		const at = (day) => new Date(Date.UTC(2026, 11, day));
		const first = drawMap(input).value;
		await store.saveMap(`${owner}:recursion`, first, at(1));
		await store.saveMap(`${owner}:recursion`, drawMap({ ...input, reason: 'Renamed the goal',
			rooms: input.rooms.map((room) => room.goal ? { ...room, title: 'Write and test a recursion' } : room) }, first).value, at(2));
		await store.saveMap(`${owner}:sql`, drawMap({ ...input, goal: 'Join tables' }).value, at(3));
		await store.saveMap(`${guest}:before-sign-in`, drawMap(input).value, at(4));
		await store.saveMap(`someone-else-${name}:theirs`, drawMap(input).value, at(9));
		// An answer in a practice conversation is activity on the map it was started from.
		await store.linkMap(`${owner}:practice`, `${owner}:recursion`, 'base-case', at(5));
		await store.recordCheck(`${owner}:practice`, { ...judgedCheck(), at: at(6).toISOString() });
		const rows = await store.listMaps([owner, guest]);
		assert.deepEqual(rows.map((row) => [row.id, row.title, row.cleared, row.rooms, row.lastActiveAt]), [
			[`${owner}:recursion`, 'Write and test a recursion', 0, 4, at(6).toISOString()],
			[`${guest}:before-sign-in`, 'Write a recursion', 0, 4, at(4).toISOString()],
			[`${owner}:sql`, 'Write a recursion', 0, 4, at(3).toISOString()],
		]);
		assert.deepEqual((await store.listMaps([owner])).map((row) => row.id), [`${owner}:recursion`, `${owner}:sql`],
			'a guest map shows only once the alias is passed');
		assert.deepEqual(await store.listMaps([]), []);
		await store.close();
	});

	test(`${name}: a map's own name, archive state and rooms due ride on its listing, and archiving deletes nothing`, { skip }, async () => {
		const store = open();
		const owner = `namer-${name}`;
		const home = `${owner}:curated-recursion`;
		const day = Date.UTC(2026, 11, 1);
		await store.saveMap(home, drawMap(input).value, new Date(day));
		await store.recordCheck(home, judgedCheck());
		const row = async (now) => (await store.listMaps([owner], now))[0];
		assert.deepEqual((await row(day)).due, [], 'not due the same day');
		const later = await row(day + 2 * 24 * 60 * 60 * 1000);
		assert.deepEqual(later.due.map((room) => [room.id, room.title]), [['base-case', 'Base case']], 'due a day after a right answer');
		// Home shows the written question the room's check opens on (due-check.ts): the words only, never its key.
		const held = curatedAtHome(home).checks.get('base-case').at(-1);
		assert.equal(later.due[0].question, held.prompt, 'a library map\'s due room carries the held-back written question');
		assert.ok(!JSON.stringify(later).includes(held.keyIdeas[0]), 'the key stays on the server');
		assert.deepEqual(later.shape.rooms.find((room) => room.id === 'base-case'), { id: 'base-case', state: 'open', goal: false, due: true },
			'the cover marks the room ready to check');
		assert.equal(later.shape.doors.length, input.doors.length);
		const { next } = await row(day + 60 * 60 * 1000);
		assert.deepEqual([next.id, 'question' in next], ['base-case', false], 'a library map\'s next room carries no written question');
		assert.equal((await row(day)).library, 'recursion', 'a library copy names its library map');
		assert.equal((await row(day)).archived, undefined);
		assert.equal(await store.mapName(home, [owner]), undefined);
		await store.saveMapName(home, { title: 'My recursion', archived: false });
		assert.equal((await row(day)).title, 'My recursion');
		await store.saveMapName(home, { title: 'My recursion', archived: true });
		assert.deepEqual(await store.mapName(home, [owner]), { title: 'My recursion', archived: true });
		assert.equal((await row(day)).archived, true);
		assert.equal((await store.checks(home, [owner])).length, 1, 'archived, the answers stay');
		await store.saveMapName(home, { archived: false });
		assert.equal((await row(day)).title, 'Recursion', 'no name: a library copy is called what the library calls it');
		assert.equal(await store.mapName(home, ['someone-else']), undefined, 'another learner reads no name');
		assert.equal(await store.mapUse(home, [owner]), undefined, 'no use until the learner says one');
		await store.saveMapUse(home, 'Pricing at my bakery');
		await store.saveMapUse(home, 'Pricing cakes at my bakery');
		assert.equal(await store.mapUse(home, [owner]), 'Pricing cakes at my bakery', 'the latest words win');
		assert.equal(await store.mapUse(home, ['someone-else']), undefined, 'another learner reads no use');
		await store.close();
	});

	test(`${name}: after placement and before a start, Home continues in the room "Where to begin" told the learner to start in`, { skip }, async () => {
		// Phone dogfood (2026-12-17): "Where to begin" said "Start with Base case", then Home said "Pick up where you left
		// off: Call stack", placement's last question. Both now read the first placed room that is not solid.
		const curated = curatedAtHome('x:curated-recursion');
		const at = (hour) => new Date(Date.UTC(2026, 11, 5, hour));
		const placedNext = async (owner, results) => {
			const store = open();
			const home = `${owner}:curated-recursion`;
			await store.saveMap(home, curated.map, at(0));
			for (const [index, result] of results.entries()) {
				if (!result) continue;
				const made = recordCheck(judged({ kind: 'placement', unprompted: false, roomId: curated.map.rooms[index].id, result }),
					{ map: curated.map, checks: await store.mapChecks(home, [owner]), reveals: [], submissionId: `s${index}`, callId: `c${index}`, turn: index, at: at(index + 1).toISOString() });
				assert.equal(made.ok, true, JSON.stringify(made.problems));
				await store.recordCheck(home, made.value);
			}
			const [listing] = await store.listMaps([owner], at(12).getTime());
			await store.close();
			return listing.next;
		};
		const [first, second, , fourth] = curated.map.rooms;
		const here = (room) => ({ id: room.id, title: room.title, canDo: room.canDo, here: true });
		assert.deepEqual(await placedNext(`placed-a-${name}`, ['wrong', 'correct', 'wrong']), here(first), 'the first room that is not solid, not the last one asked');
		assert.deepEqual(await placedNext(`placed-b-${name}`, ['correct', 'partial', 'correct']), here(second));
		assert.deepEqual(await placedNext(`placed-c-${name}`, ['correct', undefined, 'wrong']), here(second), 'a room with no grade is not checked, so it is the start');
		assert.deepEqual(await placedNext(`placed-d-${name}`, ['correct', 'correct', 'correct']), here(fourth), 'all solid: the room after them, as the result page says');
	});

	test(`${name}: Your maps puts the learner in the room they last started, until an answer on the map comes after it`, { skip }, async () => {
		// Final dogfood of the map cards (2026-12-15): placement asked about Base case, Recursive step, then Call stack, and the
		// learner chose "Start with Recursive step", but Your maps said "You are here: Call stack", placement's last question.
		const store = open();
		const owner = `starter-${name}`;
		const home = `${owner}:curated-recursion`;
		const begun = `${owner}:begun`;
		const map = drawMap(input).value;
		const at = (hour) => new Date(Date.UTC(2026, 11, 5, hour));
		const answer = async (conversationId, hour, fields) => {
			const result = recordCheck(judged(fields), { map, checks: await store.mapChecks(home, [owner]), reveals: [],
				submissionId: `s${hour}`, callId: `c${hour}`, turn: hour, at: at(hour).toISOString() });
			assert.equal(result.ok, true, JSON.stringify(result.problems));
			await store.recordCheck(conversationId, result.value);
		};
		const placement = { kind: 'placement', unprompted: false };
		const next = async () => (await store.listMaps([owner], at(12).getTime()))[0].next;
		await store.saveMap(home, map, at(0));
		await answer(home, 1, { ...placement, roomId: 'base-case', result: 'wrong' });
		await answer(home, 2, { ...placement, roomId: 'recursive-step', result: 'partial' });
		await answer(home, 3, { ...placement, roomId: 'call-stack', result: 'wrong' });
		// Before a start it was the room of the latest answer, Call stack, while "Where to begin" said Base case (phone dogfood, 2026-12-17).
		assert.deepEqual(await next(), { id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops', here: true },
			'before a start: the room placement told them to start in, not its last question');
		await store.linkMap(begun, home, 'recursive-step', at(4));
		assert.deepEqual(await next(), { id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case', here: true },
			'the room the learner started, not placement\'s last question');
		await answer(begun, 5, { roomId: 'call-stack', result: 'wrong' });
		assert.deepEqual(await next(), { id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes', here: true,
			checkAt: at(29).toISOString() }, 'an answer after the start: the room of that answer, with its own check a day on');
		assert.deepEqual(await store.mapLinks(home, [owner]), [{ conversationId: begun, roomId: 'recursive-step', at: at(4).toISOString() }]);
		assert.deepEqual(await store.mapLinks(home, ['someone-else']), [], 'another learner reads no link');
		await store.close();
	});

	test(`${name}: linkModes names only the given conversations that are linked, for their owners, with each mode`, { skip }, async () => {
		const store = open();
		assert.equal(await store.saveMap(id('modes-home'), drawMap(input).value), true);
		await store.linkMap(id('modes-due'), id('modes-home'), 'r1', new Date(), 'due');
		await store.linkMap(id('modes-old'), id('modes-home'), 'r1', new Date());
		await store.linkMap(`other-${name}:modes-x`, id('modes-home'), 'r1', new Date(), 'practice');
		const modes = await store.linkModes([id('modes-due'), id('modes-old'), id('modes-home'), `other-${name}:modes-x`], [learner]);
		assert.deepEqual([...modes].sort(), [[id('modes-due'), 'due'], [id('modes-old'), undefined]]);
		assert.deepEqual(await store.linkModes([], [learner]), new Map());
		assert.deepEqual(await store.linkModes([id('modes-due')], []), new Map());
		assert.deepEqual([...await store.drawnMaps([id('modes-home'), id('modes-due'), `other-${name}:modes-x`], [learner])], [id('modes-home')],
			'only conversations that saved a map of their own, for their owners');
		assert.deepEqual(await store.drawnMaps([], [learner]), new Set());
		await store.close();
	});

	test(`${name}: reads only the owner and their guest aliases`, { skip }, async () => {
		const store = open();
		const guest = `guest-${name}`;
		await store.saveMap(`${guest}:lesson`, drawMap(input).value);
		await judge(store, `${guest}:lesson`, judged(), 'submission-1', 1);
		assert.equal((await store.latestMap(`${guest}:lesson`, [learner, guest])).version, 1, 'after sign-in the guest map is still there');
		assert.equal((await store.checks(`${guest}:lesson`, [learner, guest])).length, 1);
		assert.equal(await store.latestMap(`${guest}:lesson`, [learner]), undefined);
		assert.deepEqual(await store.checks(`${guest}:lesson`, ['someone-else']), []);
		assert.deepEqual(await store.checks(`${guest}:lesson`, []), []);
		await assert.rejects(store.saveMap('no-owner', drawMap(input).value), /names its owner/);
		await store.close();
	});

	test(`${name}: a correction is a new call, kept beside the first, and the latest call wins`, { skip }, async () => {
		const store = open();
		const conversation = id('correct');
		await store.saveMap(conversation, drawMap(input).value);
		const base = async () => deriveMap(await store.latestMap(conversation, [learner]), await store.checks(conversation, [learner]), []).rooms[0];
		await judge(store, conversation, judged({ kind: 'placement' }), 'submission-1', 1);
		await judge(store, conversation, judged(), 'submission-2', 2);
		await judge(store, conversation, judged(), 'submission-3', 3);
		assert.equal((await base()).level, 4);
		const wrong = judged({ result: 'wrong', misconception });
		assert.equal(await judge(store, conversation, wrong, 'submission-3', 3, 'call-b'), true, 'the correction is stored');
		assert.deepEqual([(await base()).level, (await base()).openMisconception], [2, misconception]);
		assert.equal(await judge(store, conversation, judged(), 'submission-3', 3, 'call-c'), true, 'a correction back to the first judgment');
		assert.equal((await base()).level, 4);
		assert.equal(await judge(store, conversation, wrong, 'submission-3', 3, 'call-b'), false, 'a replay of an old call writes nothing');
		assert.equal((await base()).level, 4);
		assert.deepEqual((await store.checks(conversation, [learner])).map((check) => check.result),
			['correct', 'correct', 'correct', 'wrong', 'correct'], 'history is kept');
		await store.close();
	});

	test(`${name}: a replayed call stays one check even when the replay sees a later reveal`, { skip }, async () => {
		const store = open();
		const conversation = id('replay-reveal');
		await store.saveMap(conversation, drawMap(input).value);
		await judge(store, conversation, judged(), 'submission-1', 3);
		assert.equal(await judge(store, conversation, judged(), 'submission-1', 5, 'submission-1:call', [{ roomId: 'base-case', turn: 5 }]), false);
		assert.deepEqual((await store.checks(conversation, [learner])).map((check) => check.aided), [false]);
		await store.close();
	});

	test(`${name}: never logs a check row or misconception text`, { skip }, async () => {
		const lines = [];
		const methods = ['log', 'info', 'warn', 'error', 'debug'];
		const originals = methods.map((method) => console[method]);
		for (const method of methods) console[method] = (...args) => lines.push(args.map(String).join(' '));
		try {
			const store = open();
			await store.saveMap(id('quiet'), drawMap(input).value);
			await judge(store, id('quiet'), judged({ result: 'wrong', misconception }), 'submission-1', 1);
			await judge(store, id('quiet'), judged({ result: 'wrong', misconception }), 'submission-1', 1);
			deriveMap(await store.latestMap(id('quiet'), [learner]), await store.checks(id('quiet'), [learner]), []);
			await store.close();
		} finally {
			methods.forEach((method, index) => { console[method] = originals[index]; });
		}
		assert.deepEqual(lines.filter((line) => line.includes(misconception) || line.includes('submission-1')), []);
	});

	test(`${name}: a replayed judgment of one submission stays one check after the lesson reopens`, { skip }, async () => {
		const file = join(folder, `replay-${name}.sqlite`);
		const conversation = id('replay');
		let store = open(file);
		await store.saveMap(conversation, drawMap(input).value);
		await judge(store, conversation, judged({ kind: 'placement' }), 'submission-1', 1);
		assert.equal(await judge(store, conversation, judged(), 'submission-2', 2), true);
		assert.equal(await judge(store, conversation, judged(), 'submission-2', 3), false, 'the retry replays submission-2');
		await store.close();

		store = open(file);
		const level = async () => deriveMap(await store.latestMap(conversation, [learner]),
			await store.checks(conversation, [learner]), []).rooms[0].level;
		assert.equal((await store.checks(conversation, [learner])).length, 2);
		assert.equal(await level(), 3, 'one counting check is not enough for level 4');
		await judge(store, conversation, judged(), 'submission-3', 4);
		assert.equal(await level(), 4, 'a second, distinct answer raises it');
		await store.close();
	});
}

test('no app code updates or deletes a stored check', () => {
	const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'src', 'api'], { encoding: 'utf8' })
		.split('\n').filter((file) => /\.tsx?$/.test(file));
	const writers = files.filter((file) => /\b(?:UPDATE|DELETE\s+FROM)\s+socratink_checks\b/i.test(readFileSync(file, 'utf8')));
	assert.deepEqual(writers, []);
	assert.ok(files.includes('src/server/skill-map-store.ts'), 'the scan reaches the store');
});

// CI run 49631330176 (2026-12-15): the map-rail journey seeds checks from its own process while the app writes
// the same file, and the seed threw "database is locked". A second writer waits for the first; it does not fail.
test('a write waits while another process holds the database, and does not fail as locked', async () => {
	const { spawn } = await import('node:child_process');
	const { mkdtempSync, rmSync } = await import('node:fs');
	const { tmpdir } = await import('node:os');
	const { join } = await import('node:path');
	const directory = mkdtempSync(join(tmpdir(), 'socratink-locked-'));
	const filename = join(directory, 'maps.sqlite');
	const store = createSqliteSkillMapStore(filename);
	// Another process takes the write lock, says so, holds it for 400 ms and commits.
	const holder = spawn(process.execPath, ['-e', `
		const { DatabaseSync } = require('node:sqlite');
		const database = new DatabaseSync(${JSON.stringify(filename)});
		database.exec('BEGIN IMMEDIATE');
		console.log('locked');
		Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400);
		database.exec('COMMIT');
	`], { stdio: ['ignore', 'pipe', 'inherit'] });
	try {
		await new Promise((resolve, reject) => { holder.stdout.once('data', resolve); holder.once('error', reject); });
		assert.equal(await store.linkMap('learner:room-1', 'learner:home', 'a-room'), true);
	} finally {
		await new Promise((resolve) => (holder.exitCode === null ? holder.once('exit', resolve) : resolve()));
		await store.close();
		rmSync(directory, { recursive: true, force: true });
	}
});
