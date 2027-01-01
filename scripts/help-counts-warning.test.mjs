import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { appConfig } from '../src/config/app.config.ts';
import { helpedFor } from '../src/learning/help.ts';
import * as view from '../src/learning/skill-map-view.ts';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { mountOpeningRoute } from '../src/server/opening-route.ts';
import { createRateLimiter } from '../src/server/rate-limit.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { mintSessionUserId } from '../src/server/session.ts';
import { judgeSubmission, savedChats } from './saved-chats-fixture.mjs';
import { mountMapListRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { HomeNext } from '../src/ui/home-next.tsx';
import { RoomOpening } from '../src/ui/room-opening.tsx';
import { fakeModel, pageSnapshot } from './page-room-fixture.mjs';
import { curatedById } from '../src/learning/curated-maps.ts';

// Browser walk, 2026-12-26: a learner asked about a room and then opened its check. Home and the check both said "without
// help", and the answer was stored with help.
const nbsp = '\u00a0';
const plain = 'Answer from memory, without help.';
const local = (day, hour, minute = 0, second = 0) => new Date(2026, 11, day, hour, minute, second);
const text = (element, selector) => new JSDOM(`<body>${renderToStaticMarkup(element)}</body>`).window.document.querySelector(selector)?.textContent;

test('the words say when the help was and when it stops counting', () => {
	const hint = (until, now) => view.checkHint(until?.toISOString(), now.getTime());
	assert.equal(hint(local(13, 15, 40), local(13, 9)), `You worked on this room with the tutor today, so this check will count as with help. It counts on your own after 3:40${nbsp}PM.`);
	assert.equal(hint(local(13, 15, 39, 1), local(13, 9)), `You worked on this room with the tutor today, so this check will count as with help. It counts on your own after 3:40${nbsp}PM.`, 'never a minute early');
	assert.equal(hint(local(13, 8), local(13, 7)), `You worked on this room with the tutor yesterday, so this check will count as with help. It counts on your own after 8${nbsp}AM.`);
	assert.equal(hint(local(14, 8), local(13, 21)), `You worked on this room with the tutor today, so this check will count as with help. It counts on your own after 8${nbsp}AM tomorrow.`);
	for (const until of [undefined, local(13, 9), local(13, 8)]) assert.equal(hint(until, local(13, 9)), plain);
});

test('Home says it under the check that is ready, and the check says it in place of "without help"', () => {
	const now = Date.now();
	const helpedUntil = new Date(now + 3_600_000).toISOString();
	const warned = view.checkHint(helpedUntil, now);
	assert.notEqual(warned, plain);
	const shape = { rooms: [{ id: 'a', state: 'open', goal: true, due: true }], doors: [] };
	const homeLine = (more) => createElement(HomeNext, { now, onCheck: async () => true, onContinue: async () => true, onOpenGoal: () => true,
		maps: [{ id: 'm', title: 'Recursion', cleared: 0, rooms: 1, lastActiveAt: '2026-12-01T00:00:00.000Z', shape, due: [{ id: 'a', title: 'Base case', at: '2026-12-01T00:00:00.000Z', ...more }] }] });
	assert.equal(text(homeLine({ helpedUntil }), '.home-next-note'), warned);
	assert.match(text(homeLine({ helpedUntil }), 'button'), /^Ready to check: Base case/);
	assert.equal(text(homeLine({}), '.home-next-note'), undefined, 'the check itself asks for memory');
	const check = (more) => createElement(RoomOpening, { room: { roomTitle: 'Base case' }, opening: { move: 'due', roomTitle: 'Base case', question: 'When does it stop?', mode: 'due', ...more } });
	assert.equal(text(check({ helpedUntil }), '.room-opening-hint'), warned);
	assert.equal(text(check({}), '.room-opening-hint'), plain);
});

const hour = 3_600_000;
const start = Date.now() - 60 * hour;
const at = (hours) => new Date(start + hours * hour);
const room = { mapId: 'utilitarianism', roomId: 'consequences', title: curatedById('utilitarianism').map.rooms.find(({ id }) => id === 'consequences').title, curated: curatedById('utilitarianism') };
const secretWords = 'A zyxwv answer that taught it.';

/** A library room answered alone at hour 0, so its check is due from the next day. */
async function answeredRoom(owner) {
	const store = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	const home = `${owner}:${room.mapId}`;
	await store.saveMap(home, room.curated.map, at(0));
	await store.recordCheck(home, { roomId: room.roomId, kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free',
		submissionId: 'd', callId: 'g', turn: 3, at: at(0).toISOString() });
	/** A question in the finished room at hour 58, in another chat. */
	const talk = async () => {
		const visit = `${owner}:talk`;
		await store.linkMap(visit, home, room.roomId, at(0), 'study');
		await judgeSubmission({ store, roomLab, complete: fakeModel().complete, conversationId: visit, submissionId: '1', now: at(58),
			snapshot: pageSnapshot({ text: 'does honey work the same way?', step: { kind: 'room-over', roomTitle: 'x' }, reply: secretWords }) });
	};
	return { store, roomLab, home, talk, close: async () => { await store.close(); await roomLab.close(); } };
}

test('the time given is the judge\'s own: the check counts as with help before it, and on their own from it', async () => {
	for (const [hours, helped] of [[69.9, true], [70, false]]) {
		const owner = 'learner-help';
		const { store, roomLab, home, talk, close } = await answeredRoom(owner);
		await talk();
		const id = `${owner}:answer`;
		await openVisit(store, id, home, room.roomId, at(hours));
		await judgeSubmission({ store, roomLab, learnerIds: [owner], complete: fakeModel({ grade: { roomId: room.roomId } }).complete, conversationId: id, submissionId: '1', now: at(hours),
			snapshot: pageSnapshot({ text: 'It weighs what follows from the act.', step: await dueCheckStep(store, id, at(hours)), reply: 'Yes.' }) });
		const [stored] = await store.checks(id, [owner]);
		assert.equal(helpedFor('mark', stored), helped, `hour ${hours}`);
		await close();
	}
});

test('the server gives that time to Home and to the check, and nothing of the help itself', async () => {
	const secret = 'synthetic-help-warning-secret-0123456789abcdef';
	const authDb = createSqliteAuthDb(':memory:');
	const sessions = new Hono();
	sessions.post(appConfig.sessionPath, async (c) => c.json({ userId: await mintSessionUserId(c, secret, {}, authDb) }));
	const session = await sessions.request(appConfig.sessionPath, { method: 'POST' });
	const owner = (await session.json()).userId;
	const cookie = session.headers.get('set-cookie').split(';')[0];
	const { store, roomLab, home, talk, close } = await answeredRoom(owner);
	const dueRoom = async (chats = savedChats(store)) => {
		const app = new Hono();
		mountMapListRoute(app, { secret, rateLimiter: createRateLimiter({ windowMs: 1_000, max: 120 }), authDb, store, roomLab, chats });
		return (await (await app.request(appConfig.mapsPath, { headers: { cookie } })).json()).maps[0].due[0];
	};
	try {
		assert.equal('helpedUntil' in await dueRoom(), false, 'no help on record');
		await talk();
		const due = await dueRoom();
		assert.equal(due.helpedUntil, at(70).toISOString());
		const fails = async () => { throw new Error('the read failed'); };
		const lost = { readChat: fails, recentChats: fails };
		assert.equal('helpedUntil' in await dueRoom(lost), false, 'a failed read never takes Home down');

		const check = `${owner}:check`;
		await openVisit(store, check, home, room.roomId, at(60));
		const openingWith = async (lab) => {
			const chat = new Hono();
			mountOpeningRoute(chat, { store, roomLab: lab, chats: savedChats(store), now: () => at(60) });
			return (await (await chat.request(`/${encodeURIComponent(check)}/opening`)).json()).opening;
		};
		const opening = await openingWith(roomLab);
		assert.deepEqual([opening.move, opening.helpedUntil], ['due', at(70).toISOString()]);
		assert.equal('helpedUntil' in await openingWith(undefined), false, 'where help is not kept, nothing is said');
		for (const sent of [due, opening]) assert.equal(JSON.stringify(sent).includes('zyxwv'), false);
	} finally {
		await close();
		await authDb.close();
	}
});
