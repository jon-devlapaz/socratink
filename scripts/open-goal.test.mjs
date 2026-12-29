import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import { conversationListLimit, createSqliteConversationIndex } from '../src/server/conversation-index.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { openGoal, openGoalSoon } from '../src/server/open-goal.ts';
import { createRateLimiter } from '../src/server/rate-limit.ts';
import { mintSessionUserId } from '../src/server/session.ts';
import { mountMapListRoute } from '../src/server/skill-map-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture, explainStep, pageGoal, pageLine, pageMap, pageSnapshot, pageText, roomAsk, sentinel } from './page-room-fixture.mjs';

// Failure case: a learner sends a goal from their page, gets a reply or two and goes Home before the written question.
// No map is written yet, so Home showed nothing and the lesson looked lost. Looking for it must not start the tutor.
const owner = 'learner-page';
const id = `${owner}:one`;
const home = `${owner}:blank`;
const page = { id: '0b8f4f6e-6f0e-4b7e-9a55-1d6a3f0c2b11', name: 'Osmosis.txt', text: pageText };
const [first, second] = ['The water goes in, I think.', 'Because the salt pulls it.'];
const at = (minute) => new Date(Date.UTC(2026, 11, 1, 9, minute));

/** A real engine with page rooms on, a conversation index and a map store. `send` also records the message in the index. */
function sitting({ script, ...more }, run) {
	return engineFixture({ script }, async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const index = createSqliteConversationIndex(':memory:');
		const settings = { ...options, skillMap: store, curatedMaps: true, pageRooms: true, ...more };
		const engine = await openEngine(settings);
		let minute = 0;
		const submit = async (text, { chat = id, page, line } = {}) => {
			const submission = await engine.submit(chat, text, undefined, undefined, undefined, undefined, undefined, page, line);
			await index.recordAdmitted(chat, text, at(minute += 1));
			return submission;
		};
		const send = async (text, sent) => { const submission = await submit(text, sent); await settle(); return submission; };
		const look = (owners = [owner], onScreen = home) => openGoal({ index, peek: engine.peek }, store, owners, onScreen);
		try { await run({ engine, settings, store, index, requests, submit, send, settle, look }); }
		finally { await engine.close(); await index.close(); await store.close(); }
	});
}

/** The same without an engine: `chats` are [id, minute, snapshot], and `peeked` lists what was read. */
async function stored(chats, run) {
	const store = createSqliteSkillMapStore(':memory:');
	const index = createSqliteConversationIndex(':memory:');
	const peeked = [];
	for (const [chat, minute, state] of chats) await index.recordAdmitted(chat, state?.submissions?.[0]?.text ?? 'words', at(minute));
	const peek = async (chat) => {
		peeked.push(chat);
		const found = chats.find(([each]) => each === chat)?.[2];
		if (found instanceof Error) throw found;
		return found ?? pageSnapshot();
	};
	const look = (owners = [owner], onScreen = home) => openGoal({ index, peek }, store, owners, onScreen);
	try { await run({ store, index, peek, peeked, look }); }
	finally { await index.close(); await store.close(); }
}
const goalChat = (goal = pageGoal, ...turns) => pageSnapshot({ text: goal, goalLine: pageLine, reply: 'What do you think?' }, ...turns);
const plain = () => pageSnapshot({ text: 'Why do tides happen?', reply: 'What do you think?' });

describe('a goal from the learner\'s page whose question has not come yet', () => {
	it('is found by its full words, with no map made and no key sent, until its question is answered', () => sitting({}, async ({ send, look, store }) => {
		await send(pageGoal, { page, line: pageLine });
		assert.deepEqual(await look(), { id, goal: pageGoal, at: at(1).toISOString() });
		await send(first);
		const found = await look();
		assert.deepEqual(found, { id, goal: pageGoal, at: at(2).toISOString() });
		assert.equal(JSON.stringify(found).includes(sentinel), false);
		assert.deepEqual(await store.listMaps([owner]), []);
		await send(second);
		assert.deepEqual(await look(), { id, goal: pageGoal, at: at(3).toISOString() }, 'its question waits for the answer');
		await send('Water crosses toward the saltier side, which is inside the cell, so it swells.');
		assert.equal(await look(), undefined, 'answered, and not kept');
		assert.deepEqual(await store.listMaps([owner]), []);
	}));

	it('a chat with an interrupted message is looked at, and no model is called and no reply starts', () => sitting({ script: ['What do you think?', { holds: 'Say' }] },
		async ({ engine, settings, store, index, requests, submit, send }) => {
			await send(pageGoal, { page, line: pageLine });
			await submit(first);
			while (requests.length < 2) await delay(10);
			await engine.close();
			const reports = [];
			const next = await openEngine({ ...settings, report: (category) => reports.push(category) });
			try {
				const found = await openGoal({ index, peek: next.peek }, store, [owner], home);
				assert.deepEqual(found, { id, goal: pageGoal, at: at(2).toISOString() });
				await delay(300);
				assert.equal(requests.length, 2, 'no model call');
				assert.deepEqual(reports, [], 'nothing recovered');
				assert.equal((await next.peek(id)).submissions[1].outcome, undefined, 'the message is as it was');
				// The learner's own look at that chat still brings its reply back, so the message above was one to recover.
				await next.snapshot(id);
				assert.deepEqual(reports, ['submission_recovery']);
			} finally { await next.close(); }
		}));

	it('is not offered when its only reply failed or was stopped, with no page, or with page rooms off', async () => {
		await sitting({ script: [{ fails: true }] }, async ({ send, look }) => {
			await send(pageGoal, { page, line: pageLine });
			assert.equal(await look(), undefined);
		});
		await sitting({ pageRooms: undefined }, async ({ send, look }) => {
			await send(pageGoal, { page, line: pageLine });
			assert.equal(await look(), undefined);
		});
		await stored([[id, 1, pageSnapshot({ text: pageGoal, goalLine: pageLine, outcome: 'aborted' })], [`${owner}:two`, 2, plain()]],
			async ({ look }) => assert.equal(await look(), undefined));
	});

	it('is not offered from a visit to a room, a chat with a map, or another learner; a guest alias\'s chat is', () => stored(
		[[`${owner}:visit`, 4, goalChat()], [`${owner}:mapped`, 3, goalChat('Say what salt does')], ['stranger:one', 2, goalChat()], ['guest-page:one', 1, goalChat()]],
		async ({ store, look }) => {
			await store.saveMap(`${owner}:mapped`, pageMap({ goal: 'Say what salt does' }), at(0));
			await store.linkMap(`${owner}:visit`, `${owner}:mapped`, 'page-1');
			assert.equal(await look(), undefined);
			assert.equal((await look([owner, 'guest-page'])).id, 'guest-page:one');
		}));

	it('the newest goal is given, past newer plain chats and one that cannot be read', () => stored(
		[[`${owner}:old`, 1, goalChat('Say what salt does')], [id, 2, goalChat()], [`${owner}:broken`, 3, new Error('unreadable')], [`${owner}:plain`, 4, plain()]],
		async ({ look }) => assert.equal((await look()).id, id)));

	it('a goal started again gives way to its newer chat once that one has its map, and to no other map', async () => {
		// Failure case: the second chat was finished, and Home still said "Not finished yet" about the same goal.
		const other = 'Say what salt does';
		const again = [[`${owner}:older`, 1, goalChat(other)], [id, 2, goalChat()], [`${owner}:again`, 3, goalChat()]];
		await stored(again, async ({ store, look }) => {
			assert.equal((await look()).id, `${owner}:again`, 'the newer chat, while neither has a map');
			await store.saveMap(`${owner}:again`, pageMap(), at(3));
			assert.equal((await look()).goal, other, 'the other goal is still unfinished');
		});
		await stored([[id, 2, goalChat()], [`${owner}:again`, 3, goalChat()]], async ({ store, look }) => {
			await store.saveMap(`${owner}:again`, pageMap(), at(3));
			assert.equal(await look(), undefined);
		});
		await stored([[id, 2, goalChat()], [`${owner}:next`, 3, goalChat(other)]], async ({ store, look }) => {
			await store.saveMap(`${owner}:next`, pageMap({ goal: other }), at(3));
			assert.equal((await look()).id, id, 'a different goal finished since');
		});
		await stored([[`${owner}:before`, 1, goalChat()], [id, 2, goalChat()]], async ({ store, look }) => {
			await store.saveMap(`${owner}:before`, pageMap(), at(1));
			assert.equal((await look()).id, id, 'begun again after the map, and left');
		});
		// History's title is cut, so two long goals can share one: the whole goal decides.
		const long = 'Explain why water moves toward the side with more dissolved in it, and say what it does to a cell in ';
		await stored([[id, 2, goalChat(`${long}fresh water`)], [`${owner}:next`, 3, goalChat(`${long}salt water`)]], async ({ store, look }) => {
			await store.saveMap(`${owner}:next`, pageMap({ goal: `${long}salt water` }), at(3));
			assert.equal((await look()).id, id);
		});
	});

	it('a goal answered in a newer chat and not kept is not one to finish in an older chat', () => {
		const answered = goalChat(pageGoal, { text: first, reply: 'Why?' }, { text: second, step: roomAsk, reply: 'Close.' }, { text: 'It swells.', step: explainStep, reply: 'Yes.' });
		return stored([[id, 1, goalChat()], [`${owner}:again`, 2, answered]], async ({ look }) => assert.equal(await look(), undefined));
	});

	it('at most five chats are read', () => stored([[id, 0, goalChat()], ...Array.from({ length: 6 }, (_, each) => [`${owner}:p${each}`, each + 1, plain()])],
		async ({ look, peeked }) => {
			assert.equal(await look(), undefined);
			assert.equal(peeked.length, 5);
		}));

	it('no chat is read for a learner in a chat or a room, only for one on a blank Home', async () => {
		await stored([[id, 1, goalChat()], [`${owner}:plain`, 2, plain()]], async ({ store, look, peeked }) => {
			assert.equal(await look([owner], `${owner}:plain`), undefined, 'a chat');
			await store.linkMap(`${owner}:room`, `${owner}:elsewhere`, 'page-1');
			assert.equal(await look([owner], `${owner}:room`), undefined, 'a room opened and not answered');
			assert.deepEqual(peeked, []);
			assert.equal((await look()).id, id);
		});
		// The list of chats ends at its limit, so an old chat on screen is told from a blank one by its own record.
		const many = Array.from({ length: conversationListLimit }, (_, each) => [`${owner}:c${each}`, each + 1, goalChat()]);
		await stored([[`${owner}:old`, 0, plain()], ...many], async ({ look, peeked }) => {
			assert.equal(await look([owner], `${owner}:old`), undefined);
			assert.deepEqual(peeked, [`${owner}:old`]);
			assert.equal((await look()).id, many.at(-1)[0]);
		});
	});
});

// Failure case: one Home load read five whole chats at once and kept reading after its second was up. Each read holds one of
// the five shared database connections, so an unrelated query waited 2 s after one load and 8 s after three.
describe('the look at the database', () => {
	/** Three chats need a read: two plain, then the goal, begun again since in two chats with maps that share its cut title. */
	const long = 'Explain why water moves toward the side with more dissolved in it, and say what it does to a cell in ';
	const chats = [[id, 1, goalChat(`${long}fresh water`)], [`${owner}:salt`, 2, goalChat(`${long}salt water`)], [`${owner}:sea`, 3, goalChat(`${long}sea water`)],
		[`${owner}:p1`, 4, plain()], [`${owner}:p2`, 5, plain()]];
	const everyRead = ['list', 'linkModes', 'drawnMaps', 'peek', 'peek', 'peek', 'latestMap', 'latestMap'];

	/** Runs `run` with every reader the look has: `started` names each read as it starts, `most` is how many were ever in
	 * flight together, and the read numbered `holdAt` waits for `release`. */
	const watched = (holdAt, run) => stored(chats, async ({ store, index, peek }) => {
		await store.saveMap(`${owner}:salt`, pageMap({ goal: `${long}salt water` }), at(2));
		await store.saveMap(`${owner}:sea`, pageMap({ goal: `${long}sea water` }), at(3));
		const seen = { started: [], now: 0, most: 0 };
		let release;
		const held = new Promise((done) => { release = done; });
		const watch = (name, read) => async (...args) => {
			const place = seen.started.push(name) - 1;
			seen.most = Math.max(seen.most, seen.now += 1);
			try { await (place === holdAt ? held : delay(5)); return await read(...args); } finally { seen.now -= 1; }
		};
		const maps = Object.fromEntries(['linkModes', 'drawnMaps', 'latestMap'].map((name) => [name, watch(name, store[name].bind(store))]));
		const source = { index: { list: watch('list', index.list.bind(index)) }, peek: watch('peek', peek) };
		await run({ seen, release, soon: () => openGoalSoon(source, maps, [owner], home) });
	});

	it('has one read in flight at a time, and still finds the goal', () => watched(undefined, async ({ seen, soon }) => {
		assert.equal((await soon()).id, id);
		assert.equal(seen.most, 1, 'reads in flight at once');
		assert.deepEqual(seen.started, everyRead);
	}));

	it('stops at the first goal it finds', () => stored([[`${owner}:old`, 1, goalChat('Say what salt does')], [id, 2, goalChat()], [`${owner}:plain`, 3, plain()]],
		async ({ look, peeked }) => {
			assert.equal((await look()).id, id);
			assert.deepEqual(peeked, [`${owner}:plain`, id]);
		}));

	it('starts no read once its time is up, whichever read was slow', () => Promise.all(everyRead.map((name, place) => watched(place, async ({ seen, release, soon }) => {
		assert.equal(await soon(), undefined);
		release();
		await delay(100);
		assert.deepEqual(seen.started, everyRead.slice(0, place + 1), `${name}, read ${place + 1}`);
		assert.equal(seen.now, 0);
	}))));
});

describe('GET /api/maps with ?open', () => {
	/** The route for one new guest, whose goal chat is in the index. `goals` changes the two readers, or takes them away. */
	async function route(goals, run) {
		const secret = 'synthetic-open-goal-secret-0123456789abcdef';
		const authDb = createSqliteAuthDb(':memory:');
		const store = createSqliteSkillMapStore(':memory:');
		const index = createSqliteConversationIndex(':memory:');
		let peeks = 0;
		const peek = async () => { peeks += 1; return goalChat(); };
		const app = new Hono();
		app.post(appConfig.sessionPath, async (c) => c.json({ userId: await mintSessionUserId(c, secret, {}, authDb) }));
		mountMapListRoute(app, { secret, rateLimiter: createRateLimiter({ windowMs: 1_000, max: 120 }), authDb, store, goals: goals && { index, peek, ...goals } });
		try {
			const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
			const { userId } = await minted.json();
			const cookie = minted.headers.get('set-cookie').split(';')[0];
			await index.recordAdmitted(`${userId}:one`, pageGoal, at(1));
			const get = async (query = '') => {
				const response = await app.request(`${appConfig.mapsPath}${query}`, { headers: { cookie } });
				assert.equal(response.status, 200);
				return response.json();
			};
			await run({ get, userId, blank: `?open=${encodeURIComponent(`${userId}:blank`)}`, peeks: () => peeks });
		} finally { await index.close(); await store.close(); await authDb.close(); }
	}

	it('names the goal for a blank Home, and holds only its id, words and time', () => route({}, async ({ get, userId, blank }) => {
		assert.deepEqual(await get(blank), { maps: [], open: { id: `${userId}:one`, goal: pageGoal, at: at(1).toISOString() } });
	}));

	it('reads no chat and says nothing new when not asked, asked for another learner\'s chat, or with page rooms off', async () => {
		await route({}, async ({ get, peeks }) => {
			for (const query of ['', '?open=', '?open=1', '?open=stranger%3Ablank']) assert.deepEqual(await get(query), { maps: [] }, query);
			assert.equal(peeks(), 0);
		});
		await route(undefined, async ({ get, blank }) => assert.deepEqual(await get(blank), { maps: [] }));
	});

	it('a look that never ends or fails still gives the maps', async () => {
		await route({ peek: () => new Promise(() => {}) }, async ({ get, blank }) => {
			const began = Date.now();
			assert.deepEqual(await get(blank), { maps: [] });
			assert.ok(Date.now() - began < 1_800, 'inside the time Home waits for its maps');
		});
		await route({ index: { list: async () => { throw new Error('down'); } } }, async ({ get, blank }) => assert.deepEqual(await get(blank), { maps: [] }));
	});
});
