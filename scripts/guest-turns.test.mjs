import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import { guestCardGrace } from '../src/config/guest-turns.ts';
import {
	guestTurnLimit,
	guestCardOnlyError,
	guestTurnLimitError,
	guestTurnsHeader,
	guestTurnGateMiddleware,
} from '../src/server/guest-turns.ts';
import { mintSessionUserId, mountSessionRoutes, writeSessionCookie } from '../src/server/session.ts';
import { withAuthDb } from './auth-db-fixture.mjs';
import { cookiePairFromResponse, mergeCookies } from './session-fixture.mjs';

const testSecret = 'test-session-secret-for-hmac-sha256';

test('guest turn gate allows registered users without turn cap', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		app.post(appConfig.sessionPath, async (context) => {
			const userId = await mintSessionUserId(context, testSecret, {}, authDb);
			return context.json({ userId });
		});
		// Test-only stand-in for the OAuth callback rotation.
		app.post('/test/register', async (context) => {
			const { userId } = await context.req.json();
			await writeSessionCookie(context, userId, testSecret, {}, 'registered');
			return context.json({ userId });
		});
		app.use(
			`${appConfig.chatAgentPath}/*`,
			guestTurnGateMiddleware({ secret: testSecret, authDb }),
		);
		app.all(`${appConfig.chatAgentPath}/*`, (context) => context.json({ ok: true }));

		const sessionRes = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await sessionRes.json();

		await authDb.createUser(userId, 'registered@example.com');
		const registeredRes = await app.request('/test/register', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ userId }),
		});
		assert.equal(registeredRes.status, 200);
		const sessionCookie = cookiePairFromResponse(registeredRes);

		for (let i = 0; i < guestTurnLimit + 2; i++) {
			const turnRes = await app.request(`${appConfig.chatAgentPath}/${userId}:turn-${i}`, {
				method: 'POST',
				headers: { Cookie: sessionCookie },
			});
			assert.equal(turnRes.status, 200);
			assert.equal(turnRes.headers.get(guestTurnsHeader), null);
		}
		const read = await app.request(`${appConfig.chatAgentPath}/${userId}:turn-0`, { headers: { Cookie: sessionCookie } });
		assert.equal(read.headers.get(guestTurnsHeader), null, 'a registered learner has no count to read');
	});
});

test(`guest turn gate enforces ${guestTurnLimit}-turn limit for guests and increments counter`, async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		app.post(appConfig.sessionPath, async (context) => {
			const userId = await mintSessionUserId(context, testSecret, {}, authDb);
			return context.json({ userId });
		});
		app.use(
			`${appConfig.chatAgentPath}/*`,
			guestTurnGateMiddleware({ secret: testSecret, authDb }),
		);
		app.all(`${appConfig.chatAgentPath}/*`, (context) => context.json({ ok: true }, 202));

		const sessionRes = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await sessionRes.json();
		let cookieHeader = cookiePairFromResponse(sessionRes);

		for (let turn = 1; turn <= guestTurnLimit; turn++) {
			const turnRes = await app.request(`${appConfig.chatAgentPath}/${userId}:turn-${turn}`, {
				method: 'POST',
				headers: { Cookie: cookieHeader },
			});
			assert.equal(turnRes.status, 202);
			assert.equal(turnRes.headers.get(guestTurnsHeader), String(turn));
			cookieHeader = mergeCookies(turnRes, cookieHeader);
		}

		const blockedRes = await app.request(`${appConfig.chatAgentPath}/${userId}:turn-${guestTurnLimit + 1}`, {
			method: 'POST',
			headers: { Cookie: cookieHeader },
		});
		assert.equal(blockedRes.status, 403);
		const errorBody = await blockedRes.json();
		// A send with no card answer past the limit; card grace is still left (#185).
		assert.deepEqual(errorBody, { error: guestCardOnlyError });
	});
});


test('guest quota counts only admitted turns and survives raw downstream responses', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		app.use(`${appConfig.chatAgentPath}/*`, guestTurnGateMiddleware({ secret: testSecret, authDb }));
		let handled = 0;
		app.onError(() => Response.json({ error: 'Synthetic failure' }, {
			status: 500, headers: { 'Set-Cookie': 'downstream=preserved; Path=/; HttpOnly' },
		}));
		app.all(`${appConfig.chatAgentPath}/*`, (context) => {
			handled += 1;
			if (context.req.path.endsWith('/error')) throw new Error('Synthetic failure');
			const status = context.req.path.endsWith('/rejected') ? 403 : context.req.path.endsWith('/busy') ? 409 : 202;
			return Response.json({ handled }, { status, headers: { 'Set-Cookie': 'downstream=preserved; Path=/; HttpOnly' } });
		});
		const session = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await session.json();
		let cookie = cookiePairFromResponse(session);
		const path = `${appConfig.chatAgentPath}/${userId}:raw`;
		for (let turn = 1; turn < guestTurnLimit; turn++) {
			const response = await app.request(path, { method: 'POST', headers: { cookie } });
			assert.equal(response.headers.get(guestTurnsHeader), String(turn));
			cookie = mergeCookies(response, cookie);
		}
		// One turn below the limit, a send the tutor did not admit leaves the allowance unchanged (#124).
		for (const suffix of ['/rejected', '/busy', '/error']) {
			const response = await app.request(path + suffix, { method: 'POST', headers: { cookie } });
			assert.equal(response.status, suffix === '/error' ? 500 : suffix === '/busy' ? 409 : 403);
			assert.equal(response.headers.get(guestTurnsHeader), null);
			assert.equal(response.headers.getSetCookie().some((value) => value.startsWith('socratink-guest-turns=')), false);
			assert.ok(response.headers.getSetCookie().some((value) => value.startsWith('downstream=preserved;')));
		}
		const last = await app.request(path, { method: 'POST', headers: { cookie } });
		assert.equal(last.status, 202);
		assert.equal(last.headers.get(guestTurnsHeader), String(guestTurnLimit));
		assert.ok(last.headers.getSetCookie().some((value) => value.startsWith('downstream=preserved;')));
		cookie = mergeCookies(last, cookie);
		const blocked = await app.request(path, { method: 'POST', headers: { cookie } });
		assert.equal(blocked.status, 403);
		assert.deepEqual(await blocked.json(), { error: guestCardOnlyError });
		assert.equal(handled, guestTurnLimit + 3, 'quota rejection happens before downstream admission');
		// Only the read of the conversation itself tells the count (#393); nothing here writes it.
		for (const [method, suffix, used] of [['GET', '', String(guestTurnLimit)], ['GET', '/map', null], ['GET', '/events', null], ['POST', '/abort', null]]) {
			const response = await app.request(path + suffix, { method, headers: { cookie } });
			assert.equal(response.status, 202);
			assert.equal(response.headers.get(guestTurnsHeader), used, `${method} ${suffix}`);
			assert.equal(response.headers.getSetCookie().some((value) => value.startsWith('socratink-guest-turns=')), false);
		}
	});
});

test('a guest page learns the used turns as it loads, also for a new conversation (#393)', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		app.use(`${appConfig.chatAgentPath}/*`, guestTurnGateMiddleware({ secret: testSecret, authDb }));
		app.post(`${appConfig.chatAgentPath}/*`, (context) => context.json({ submissionId: '1' }, 202));
		app.get(`${appConfig.chatAgentPath}/*`, (context) => context.json({ error: { type: 'not_found' } }, 404));
		const session = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await session.json();
		let cookie = cookiePairFromResponse(session);
		const read = async () => (await app.request(`${appConfig.chatAgentPath}/${encodeURIComponent(`${userId}:new`)}`, { headers: { cookie } })).headers.get(guestTurnsHeader);
		assert.equal(await read(), '0');
		cookie = mergeCookies(await app.request(`${appConfig.chatAgentPath}/${userId}:first`, { method: 'POST', headers: { cookie } }), cookie);
		assert.equal(await read(), '1');
	});
});

test(`past the limit, only answers to an open card are admitted, for ${guestCardGrace} more turns (#185)`, async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		app.use(`${appConfig.chatAgentPath}/*`, guestTurnGateMiddleware({ secret: testSecret, authDb }));
		const received = [];
		app.post(`${appConfig.chatAgentPath}/*`, async (context) => {
			const message = await context.req.json();
			received.push(message.body);
			return context.json({ submissionId: String(received.length) }, message.body === 'stale card' ? 409 : 202);
		});
		const session = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await session.json();
		let cookie = cookiePairFromResponse(session);
		const path = `${appConfig.chatAgentPath}/${userId}:card`;
		const send = async (message) => {
			const response = await app.request(path, {
				method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify({ kind: 'user', ...message }),
			});
			cookie = mergeCookies(response, cookie);
			return response;
		};
		const answer = { body: 'Questionnaire answers:\n- Which coin?: Heads' };
		const hint = { body: 'Questionnaire answers:\n- Which coin?: Asked for a hint.', cardHelp: { kind: 'hint', sourceId: '10' } };
		for (let turn = 1; turn <= guestTurnLimit; turn++) assert.equal((await send({ body: `typed ${turn}` })).status, 202);

		const typed = await send({ body: 'typed past the limit' });
		assert.equal(typed.status, 403);
		assert.deepEqual(await typed.json(), { error: guestCardOnlyError });
		assert.equal((await send({ body: 'stale card', cardHelp: { kind: 'hint', sourceId: '1' } })).status, 409);
		const graceTurns = [];
		for (let index = 0; index < guestCardGrace; index++) {
			const response = await send(index % 2 ? hint : answer);
			assert.equal(response.status, 202);
			graceTurns.push(response.headers.get(guestTurnsHeader));
		}
		assert.deepEqual(graceTurns, Array.from({ length: guestCardGrace }, (_, index) => String(guestTurnLimit + index + 1)));
		const ceiling = await send(answer);
		assert.equal(ceiling.status, 403);
		assert.deepEqual(await ceiling.json(), { error: guestTurnLimitError });
		assert.equal(received.includes('typed past the limit'), false);
		assert.equal(received.length, guestTurnLimit + 1 + guestCardGrace);
		// A revision of an answer sends no tutor turn: past the ceiling it still goes through, and it counts nothing (Astra, PR 631).
		const revision = await app.request(`${path}/journal/revisions`, { method: 'POST', headers: { cookie, 'content-type': 'application/json' },
			body: JSON.stringify({ id: '11111111-1111-4111-8111-111111111111', submissionId: '1', words: 'revised' }) });
		assert.equal(revision.status, 202);
		assert.equal(revision.headers.get(guestTurnsHeader), null, 'the guest allowance is untouched');
	});
});

test('a Cancel that stops a reply gives its guest turn back, once (#124)', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		app.use(`${appConfig.chatAgentPath}/*`, guestTurnGateMiddleware({ secret: testSecret, authDb }));
		const pending = new Set();
		app.post(`${appConfig.chatAgentPath}/:id/abort`, async (context) => {
			const { submissionId } = await context.req.json();
			if (submissionId === 'broken') return context.json({ aborted: true }, 500);
			return context.json({ aborted: pending.delete(submissionId) });
		});
		app.post(`${appConfig.chatAgentPath}/:id`, async (context) => {
			const submissionId = String(pending.size + 100);
			pending.add(submissionId);
			return context.json({ submissionId }, 202);
		});
		const session = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await session.json();
		let cookie = cookiePairFromResponse(session);
		const path = `${appConfig.chatAgentPath}/${userId}:cancel`;
		const post = async (suffix, body) => {
			const response = await app.request(path + suffix, {
				method: 'POST', headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(body),
			});
			cookie = mergeCookies(response, cookie);
			return response;
		};
		assert.equal((await post('', { kind: 'user', body: 'kept' })).headers.get(guestTurnsHeader), '1');
		pending.clear();
		const sent = await post('', { kind: 'user', body: 'canceled' });
		assert.equal(sent.headers.get(guestTurnsHeader), '2');
		const { submissionId } = await sent.json();

		const stopped = await post('/abort', { submissionId });
		assert.deepEqual(await stopped.json(), { aborted: true });
		assert.equal(stopped.headers.get(guestTurnsHeader), '1', 'the canceled turn is given back');

		for (const target of [submissionId, 'settled', 'broken']) {
			const late = await post('/abort', { submissionId: target });
			assert.equal(late.headers.get(guestTurnsHeader), null, `no refund for ${target}`);
			assert.equal(late.headers.getSetCookie().some((value) => value.startsWith('socratink-guest-turns=')), false);
		}
		assert.equal((await post('', { kind: 'user', body: 'next' })).headers.get(guestTurnsHeader), '2');
	});
});

// The other tests import these numbers, so they pass whatever the numbers are. A change here is a product
// decision (each guest turn is unpaid model spend): change the number and this line together.
test('the guest allowance is 20 turns, with 4 more to finish an open question card', () => {
	assert.equal(guestTurnLimit, 20);
	assert.equal(guestCardGrace, 4);
});
