import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { appConfig } from '../src/config/app.config.ts';
import {
	chatConversationIdFromPath,
	conversationBelongsToUser,
	encodeSessionCookieValue,
	generateSessionNonce,
	guestSessionMaxAge,
	isSessionUserId,
	namespacedConversationId,
	parseSessionCookieValue,
	resolveSessionSecret,
	sessionCookieName,
	sessionUsesSecureCookie,
	userIdFromConversationId,
} from '../src/config/session.ts';
import { nextCheckAt } from '../src/learning/check-schedule.ts';
import { createSqliteAuthDb } from '../src/server/auth-db.ts';
import {
	forbiddenChatError,
	rateLimitedChatError,
	requireChatSession,
	requireSignedSession,
} from '../src/server/chat-access.ts';
import { createRateLimiter } from '../src/server/rate-limit.ts';
import {
	mintSessionUserId,
	unauthorizedSessionError,
	readSession,
	writeSessionCookie,
} from '../src/server/session.ts';
import { withAuthDb } from './auth-db-fixture.mjs';
import { cookiePairFromResponse } from './session-fixture.mjs';
import { mountSessionRoutes } from '../src/server/session.ts';

const testSecret = 'test-session-secret-for-hmac-sha256';

function createTestApp(options = {}) {
	const authDb = options.authDb ?? createSqliteAuthDb(':memory:');
	const limiter = createRateLimiter({
		windowMs: options.windowMs ?? 1_000,
		max: options.max ?? 120,
		clock: options.clock,
	});
	const app = new Hono();
	app.post(appConfig.sessionPath, async (context) => {
		const userId = await mintSessionUserId(context, testSecret, {}, authDb);
		return context.json({ userId });
	});
	app.use(
		`${appConfig.chatAgentPath}/*`,
		requireChatSession({ secret: testSecret, rateLimiter: limiter, authDb }),
	);
	app.all(`${appConfig.chatAgentPath}/*`, (context) => context.json({ ok: true }));
	app.use('/signed', requireSignedSession({ secret: testSecret, rateLimiter: limiter, authDb }));
	app.get('/signed', (context) => context.json({ ok: true }));
	return app;
}

async function mintCookie(app) {
	const response = await app.request(appConfig.sessionPath, { method: 'POST' });
	assert.equal(response.status, 200);
	const body = await response.json();
	return { userId: body.userId, cookie: cookiePairFromResponse(response) };
}

// The Set-Cookie pair is `name=payload.signature`; Hono signs at the last dot.
function decodedPayload(cookiePair) {
	const encoded = cookiePair.slice(cookiePair.indexOf('=') + 1);
	return parseSessionCookieValue(encoded.slice(0, encoded.lastIndexOf('.')));
}

test('fails closed in production or Vercel when SESSION_SECRET is missing', () => {
	for (const environment of [
		{ NODE_ENV: 'production' },
		{ VERCEL: '1' },
	]) {
		assert.throws(
			() => resolveSessionSecret(environment),
			/SESSION_SECRET is required for hosted learner sessions/,
		);
	}
});

test('uses SESSION_SECRET when configured and a local secret otherwise', () => {
	assert.equal(resolveSessionSecret({ SESSION_SECRET: ' hosted-secret ' }), 'hosted-secret');
	assert.equal(resolveSessionSecret({}), 'socratink-local-session-secret');
});

test('conversation ids are userId:nonce and reject foreign prefixes', () => {
	assert.equal(isSessionUserId('user-a'), true);
	assert.equal(isSessionUserId('user-a:nonce'), false);
	assert.equal(isSessionUserId(''), false);
	assert.equal(namespacedConversationId('user-a', 'nonce-1'), 'user-a:nonce-1');
	assert.equal(userIdFromConversationId('user-a:nonce-1'), 'user-a');
	assert.equal(userIdFromConversationId('user-ab:nonce-1'), 'user-ab');
	assert.equal(userIdFromConversationId('user-a:'), undefined);
	assert.equal(userIdFromConversationId('user-a'), undefined);
	assert.equal(userIdFromConversationId(undefined), undefined);
	assert.equal(conversationBelongsToUser('user-a:nonce-1', 'user-a'), true);
	assert.equal(conversationBelongsToUser('user-a:', 'user-a'), false);
	assert.equal(conversationBelongsToUser('user-a', 'user-a'), false);
	assert.equal(conversationBelongsToUser('user-ab:nonce-1', 'user-a'), false);
	assert.equal(conversationBelongsToUser('user-b:nonce-1', 'user-a'), false);
	assert.equal(
		chatConversationIdFromPath(`${appConfig.chatAgentPath}/b8a5dac1-943b-4f16-b1b7-5216ac87d6eb/stream`),
		'b8a5dac1-943b-4f16-b1b7-5216ac87d6eb',
	);
	assert.equal(
		chatConversationIdFromPath(
			`${appConfig.chatAgentPath}/${encodeURIComponent('user-a:nonce')}/stream`,
		),
		'user-a:nonce',
	);
	assert.equal(chatConversationIdFromPath(`${appConfig.chatAgentPath}/`), undefined);
});

test('conversation ids honor aliases and ignore malformed alias entries', () => {
	assert.equal(conversationBelongsToUser('guest-a:nonce-1', 'durable-b', ['guest-a']), true);
	assert.equal(conversationBelongsToUser('durable-b:nonce-1', 'durable-b', ['guest-a']), true);
	assert.equal(conversationBelongsToUser('guest-a:nonce-1', 'durable-b', ['other-guest']), false);
	assert.equal(conversationBelongsToUser('guest-a:nonce-1', 'durable-b', []), false);
	assert.equal(conversationBelongsToUser('a:b:c', 'user-x', ['a:b']), false);
	assert.equal(conversationBelongsToUser(':x', 'user-x', ['']), false);
});

test('rate limiter uses the injected clock and counter', () => {
	let now = 0;
	const limiter = createRateLimiter({
		windowMs: 1_000,
		max: 2,
		clock: { now: () => now },
	});
	assert.equal(limiter.consume('user-a').ok, true);
	assert.equal(limiter.consume('user-a').ok, true);
	const limited = limiter.consume('user-a');
	assert.equal(limited.ok, false);
	if (!limited.ok) assert.equal(limited.retryAfterMs, 1_000);
	assert.equal(limiter.consume('user-b').ok, true);
	now = 1_000;
	assert.equal(limiter.consume('user-a').ok, true);
});

test('chat routes reject a foreign conversation id with 403', async () => {
	const app = createTestApp();
	const { cookie, userId } = await mintCookie(app);
	const foreign = await app.request(
		`${appConfig.chatAgentPath}/${encodeURIComponent('other-user:nonce')}`,
		{ headers: { cookie } },
	);
	assert.equal(foreign.status, 403);
	assert.deepEqual(await foreign.json(), { error: forbiddenChatError });

	const owned = await app.request(
		`${appConfig.chatAgentPath}/${encodeURIComponent(`${userId}:nonce`)}`,
		{ headers: { cookie } },
	);
	assert.equal(owned.status, 200);
	assert.deepEqual(await owned.json(), { ok: true });

	const missingId = await app.request(`${appConfig.chatAgentPath}/`, { headers: { cookie } });
	assert.equal(missingId.status, 403);
	assert.deepEqual(await missingId.json(), { error: forbiddenChatError });

	const unnamespaced = await app.request(`${appConfig.chatAgentPath}/bare-id`, {
		headers: { cookie },
	});
	assert.equal(unnamespaced.status, 403);
	assert.deepEqual(await unnamespaced.json(), { error: forbiddenChatError });
});

test('chat routes rate-limit a session with a fake clock', async () => {
	let now = 0;
	const app = createTestApp({ max: 2, clock: { now: () => now } });
	const { cookie, userId } = await mintCookie(app);
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${userId}:nonce`)}`;
	assert.equal((await app.request(path, { headers: { cookie } })).status, 200);
	assert.equal((await app.request(path, { headers: { cookie } })).status, 200);
	const limited = await app.request(path, { headers: { cookie } });
	assert.equal(limited.status, 429);
	assert.equal(limited.headers.get('Retry-After'), '1');
	assert.deepEqual(await limited.json(), { error: rateLimitedChatError });
	now = 1_000;
	assert.equal((await app.request(path, { headers: { cookie } })).status, 200);
});

test('signed session cookie is HttpOnly and named socratink-session', async () => {
	const app = createTestApp();
	const response = await app.request(appConfig.sessionPath, { method: 'POST' });
	const header =
		(typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie()[0] : undefined) ??
		response.headers.get('set-cookie');
	assert.ok(header);
	assert.match(header, new RegExp(`^${sessionCookieName}=`));
	assert.match(header, /HttpOnly/i);
	assert.doesNotMatch(header, /Secure/i);
});

test('session cookie payload is a versioned userId plus random nonce', () => {
	const nonce = generateSessionNonce();
	assert.match(nonce, /^[0-9a-f]{32}$/);
	assert.notEqual(generateSessionNonce(), nonce);

	const guest = { userId: 'user-a', kind: 'guest', nonce };
	assert.deepEqual(parseSessionCookieValue(encodeSessionCookieValue(guest)), guest);
	const registered = { userId: 'user-a', kind: 'registered', nonce };
	assert.deepEqual(parseSessionCookieValue(encodeSessionCookieValue(registered)), registered);

	const dotted = { userId: 'a.b', kind: 'guest', nonce };
	assert.deepEqual(parseSessionCookieValue(encodeSessionCookieValue(dotted)), dotted);

	assert.equal(parseSessionCookieValue(undefined), undefined);
	assert.equal(parseSessionCookieValue(false), undefined);
	assert.equal(parseSessionCookieValue(''), undefined);
	assert.equal(parseSessionCookieValue('user-a'), undefined);
	assert.equal(parseSessionCookieValue('1.g.user-a'), undefined);
	assert.equal(parseSessionCookieValue('2.g.user-a.' + nonce), undefined);
	assert.equal(parseSessionCookieValue('1.x.user-a.' + nonce), undefined);
	assert.equal(parseSessionCookieValue('1.g.user-a:nonce.' + nonce), undefined);
	assert.equal(parseSessionCookieValue('1.g.user-a.short'), undefined);
	assert.equal(parseSessionCookieValue('1.g..' + nonce), undefined);
});

test('minted guest cookie carries a guest payload and reuses the session id', async () => {
	await withAuthDb(async (authDb) => {
		const app = createTestApp({ authDb });
		const first = await mintCookie(app);
		assert.deepEqual(decodedPayload(first.cookie), {
			userId: first.userId,
			kind: 'guest',
			nonce: decodedPayload(first.cookie).nonce,
		});
		assert.match(decodedPayload(first.cookie).nonce, /^[0-9a-f]{32}$/);

		const second = await app.request(appConfig.sessionPath, {
			method: 'POST',
			headers: { cookie: first.cookie },
		});
		assert.equal(second.status, 200);
		assert.equal((await second.json()).userId, first.userId);
	});
});

test('a guest cookie outlives the browser, and each visit starts its time again without changing it', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		const attributes = (response) => response.headers.getSetCookie().map((header) => header.split('; ').slice(1).sort());
		const lasting = [['HttpOnly', `Max-Age=${guestSessionMaxAge}`, 'Path=/', 'SameSite=Lax']];

		const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
		assert.deepEqual(attributes(minted), lasting);

		// The request carries no lifetime, so this is also the visit of a guest whose cookie was set before there was one.
		const cookie = cookiePairFromResponse(minted);
		const visit = await app.request(`${appConfig.sessionPath}?visit=1`, { headers: { cookie } });
		assert.deepEqual(attributes(visit), lasting);
		assert.equal((await visit.clone().json()).renewed, true);
		assert.equal(cookiePairFromResponse(visit), cookie, 'same guest, same nonce');

		// An open page that only asks who is signed in sets nothing: its answer can land after another tab signed in or out,
		// and would put this guest back.
		const asked = await app.request(appConfig.sessionPath, { headers: { cookie } });
		assert.equal(asked.status, 200);
		assert.deepEqual(asked.headers.getSetCookie(), []);
		assert.equal('renewed' in await asked.json(), false);
		// The page only counts a renewal the server says it made.
		const found = await app.request(appConfig.sessionPath, { method: 'POST', headers: { cookie } });
		assert.deepEqual(found.headers.getSetCookie(), []);
		assert.equal('renewed' in await found.json(), false);
		assert.equal((await minted.clone().json()).renewed, true);

		await authDb.createUser((await minted.json()).userId, 'guest@example.com');
		const revoked = await app.request(`${appConfig.sessionPath}?visit=1`, { headers: { cookie } });
		assert.equal(revoked.status, 401);
		assert.deepEqual(revoked.headers.getSetCookie(), [], 'a revoked guest cookie is not renewed');
	});
});

test('a guest who logs out leaves this browser: only the session cookie goes, and the next visit is a new guest', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
		const { userId } = await minted.json();
		// The used guest turns are their own cookie. Clearing them here would make this a way round the limit.
		const cookie = `${cookiePairFromResponse(minted)}; socratink-guest-turns=20.synthetic`;
		const left = await app.request(`${appConfig.sessionPath}/logout`, { headers: { cookie } });
		assert.equal(left.status, 302);
		const cleared = left.headers.getSetCookie();
		assert.equal(cleared.length, 1, 'no other cookie changes');
		assert.match(cleared[0], new RegExp(`^${sessionCookieName}=; Max-Age=0; Path=/`));
		const next = await (await app.request(appConfig.sessionPath, { method: 'POST' })).json();
		assert.equal(next.kind, 'guest');
		assert.notEqual(next.userId, userId);
	});
});

test('a guest cookie outlasts the longest wait for a check from memory', () => {
	const day = 24 * 60 * 60 * 1000;
	const start = Date.UTC(2026, 0, 1);
	const answers = [0, 2, 10, 45, 90].map((days) => ({ at: new Date(start + days * day).toISOString(), result: 'correct', aided: false,
		kind: 'explain', response: 'free' }));
	const waits = answers.map((answer, index) => Date.parse(nextCheckAt(answers.slice(0, index + 1))) - Date.parse(answer.at));
	assert.equal(Math.max(...waits), 30 * day, 'the longest gap');
	assert.ok(guestSessionMaxAge * 1000 >= Math.max(...waits) + 7 * day);
});

test('a registered cookie still ends with the browser and is not renewed', async () => {
	await withAuthDb(async (authDb) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb });
		app.post('/test/register', async (context) => {
			await writeSessionCookie(context, 'user-a', testSecret, {}, 'registered');
			return context.body(null, 204);
		});
		const signedIn = await app.request('/test/register', { method: 'POST' });
		assert.doesNotMatch(signedIn.headers.getSetCookie()[0], /Max-Age|Expires/i);
		const visit = await app.request(appConfig.sessionPath, { headers: { cookie: cookiePairFromResponse(signedIn) } });
		assert.equal(visit.status, 200);
		assert.deepEqual(visit.headers.getSetCookie(), []);
	});
});

test('privilege change kills the previous cookie bytes and keeps the owned id', async () => {
	await withAuthDb(async (authDb) => {
		const app = createTestApp({ authDb });
		// Test-only stand-in for the OAuth callback's new-signup path: the guest
		// UUID becomes users.id and the cookie is rewritten as registered.
		app.post('/test/privilege-change', async (context) => {
			const guestUserId = (await readSession(context, testSecret, authDb))?.userId;
			if (!guestUserId) return context.json({ error: unauthorizedSessionError }, 401);
			await authDb.createUser(guestUserId, `${guestUserId}@example.com`);
			await writeSessionCookie(context, guestUserId, testSecret, {}, 'registered');
			return context.json({ userId: guestUserId });
		});

		const guest = await mintCookie(app);
		const guestPayload = decodedPayload(guest.cookie);
		assert.equal(guestPayload.kind, 'guest');
		const owned = `${appConfig.chatAgentPath}/${guest.userId}:nonce`;
		assert.equal((await app.request(owned, { headers: { cookie: guest.cookie } })).status, 200);

		const rotated = await app.request('/test/privilege-change', {
			method: 'POST',
			headers: { cookie: guest.cookie },
		});
		assert.equal(rotated.status, 200);
		const rotatedCookie = cookiePairFromResponse(rotated);
		assert.notEqual(rotatedCookie, guest.cookie);
		const rotatedPayload = decodedPayload(rotatedCookie);
		assert.equal(rotatedPayload.userId, guest.userId);
		assert.equal(rotatedPayload.kind, 'registered');
		assert.notEqual(rotatedPayload.nonce, guestPayload.nonce);

		const stale = await app.request(owned, { headers: { cookie: guest.cookie } });
		assert.equal(stale.status, 401);
		assert.deepEqual(await stale.json(), { error: unauthorizedSessionError });

		const fresh = await app.request(owned, { headers: { cookie: rotatedCookie } });
		assert.equal(fresh.status, 200);

		const remint = await app.request(appConfig.sessionPath, {
			method: 'POST',
			headers: { cookie: guest.cookie },
		});
		assert.equal(remint.status, 200);
		assert.notEqual((await remint.json()).userId, guest.userId);
	});
});

test('signed and Chat admission each consume exactly one shared allowance', async () => {
	const app = createTestApp({ max: 2 });
	const { cookie, userId } = await mintCookie(app);
	const path = `${appConfig.chatAgentPath}/${encodeURIComponent(`${userId}:nonce`)}`;
	assert.equal((await app.request('/signed')).status, 401);
	assert.equal((await app.request('/signed', { headers: { cookie } })).status, 200);
	assert.equal((await app.request(path, { headers: { cookie } })).status, 200);
	assert.equal((await app.request('/signed', { headers: { cookie } })).status, 429);
});

test('secure cookies follow only the hosted security environment', () => {
	for (const environment of [{ NODE_ENV: 'production' }, { VERCEL: '1' }]) {
		assert.equal(sessionUsesSecureCookie(environment), true);
	}
	for (const environment of [{}, { NODE_ENV: 'test' }, { VERCEL: '0' }]) {
		assert.equal(sessionUsesSecureCookie(environment), false);
	}
});

test('the session names both tutors only when two are set up, so Settings can offer the pick', async () => {
	const session = async (tutorModels) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb: createSqliteAuthDb(':memory:'), ...(tutorModels && { tutorModels }) });
		const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
		const read = await app.request(appConfig.sessionPath, { headers: { cookie: cookiePairFromResponse(minted) } });
		return [await minted.json(), await read.json()];
	};
	for (const body of await session(() => ['claude-sonnet-5-5', 'gpt-6.2-sol'])) assert.deepEqual(body.tutorModels, ['claude-sonnet-5-5', 'gpt-6.2-sol']);
	for (const body of [...await session(() => undefined), ...await session()]) assert.equal('tutorModels' in body, false);
});

test('the session says the curated map library is on only when it is, so Home asks for it only then', async () => {
	const session = async (library) => {
		const app = new Hono();
		mountSessionRoutes(app, { secret: testSecret, authDb: createSqliteAuthDb(':memory:'), ...(library !== undefined && { library }) });
		const minted = await app.request(appConfig.sessionPath, { method: 'POST' });
		const read = await app.request(appConfig.sessionPath, { headers: { cookie: cookiePairFromResponse(minted) } });
		return [await minted.json(), await read.json()];
	};
	for (const body of await session(true)) assert.equal(body.library, true);
	for (const body of [...await session(false), ...await session()]) assert.equal('library' in body, false);
});
