import assert from 'node:assert/strict';
import test from 'node:test';
import { loadAuthProviders, loginErrorCopy, readOrCreateSession, readSession } from '../src/ui/session.ts';

async function withFetch(handler, run) {
	const original = globalThis.fetch;
	globalThis.fetch = handler;
	try {
		return await run();
	} finally {
		globalThis.fetch = original;
	}
}

test('loadAuthProviders returns server flags and fails closed without providers', async () => {
	await withFetch(async () => Response.json({ google: true, github: false }), async () => {
		assert.deepEqual(await loadAuthProviders(), { google: true, github: false });
	});
	await withFetch(async () => new Response('not found', { status: 404 }), async () => {
		assert.deepEqual(await loadAuthProviders(), { google: false, github: false });
	});
	await withFetch(async () => Response.json({ google: 'yes' }), async () => {
		assert.deepEqual(await loadAuthProviders(), { google: false, github: false });
	});
	await withFetch(
		async () => {
			throw new Error('offline');
		},
		async () => {
			assert.deepEqual(await loadAuthProviders(), { google: false, github: false });
		},
	);
});

test('readOrCreateSession mints a guest session when none exists', async () => {
	const calls = [];
	await withFetch(
		async (url, init) => {
			calls.push(init?.method ?? 'GET');
			if (calls.length === 1) return new Response('unauthorized', { status: 401 });
			return Response.json({ userId: 'guest-a', aliases: [], kind: 'guest' });
		},
		async () => {
			// Minted just now: Home need not ask for this guest's maps (slow-4G audit, 2026-12-14).
			assert.deepEqual(await readOrCreateSession(), { userId: 'guest-a', aliases: [], kind: 'guest', fresh: true });
		},
	);
	assert.deepEqual(calls, ['GET', 'POST']);
	// A read that failed is not a refusal: the session the server finds may be an old one, with maps.
	await withFetch(
		async (url, init) => init?.method === 'POST' ? Response.json({ userId: 'learner-b', aliases: [], kind: 'guest' })
			: new Response('busy', { status: 503 }),
		async () => {
			assert.deepEqual(await readOrCreateSession(), { userId: 'learner-b', aliases: [], kind: 'guest' });
		},
	);
	await withFetch(
		async () => new Response('down', { status: 500 }),
		async () => {
			assert.equal(await readOrCreateSession(), undefined);
		},
	);
});

test('loginErrorCopy explains known OAuth failures and ignores unknown codes', () => {
	assert.equal(loginErrorCopy('auth_failed'), "Sign-in didn't complete. Please try again.");
	assert.equal(
		loginErrorCopy('unverified_email'),
		"That account's email isn't verified. Verify it with the provider, then try again.",
	);
	assert.equal(loginErrorCopy('<script>'), undefined);
	assert.equal(loginErrorCopy(''), undefined);
	assert.equal(loginErrorCopy(null), undefined);
});

test('only opening a page counts as a visit; asking again who is signed in does not', async () => {
	const asked = [];
	await withFetch(async (url) => { asked.push(String(url)); return Response.json({ userId: 'guest-a', aliases: [], kind: 'guest' }); }, async () => {
		await readOrCreateSession();
		await readSession();
	});
	assert.deepEqual(asked, ['/api/session?visit=1', '/api/session']);
});
