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
	await withFetch(async (url) => { asked.push(String(url)); return Response.json({ userId: 'guest-a', aliases: [], kind: 'guest', renewed: true }); }, async () => {
		await readOrCreateSession();
		await readSession();
	});
	assert.deepEqual(asked, ['/api/session?visit=1', '/api/session']);
});

test('a page left open keeps its guest: once a week, asking who is signed in counts as a visit', async (t) => {
	const day = 24 * 60 * 60 * 1000;
	t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
	const asked = [];
	let up = true;
	await withFetch(async (url) => {
		asked.push(String(url).includes('visit=1'));
		return up ? Response.json({ userId: 'guest-a', aliases: [], kind: 'guest', renewed: true }) : new Response('down', { status: 503 });
	}, async () => {
		await readOrCreateSession();
		t.mock.timers.tick(6 * day);
		await readSession();
		t.mock.timers.tick(2 * day);
		up = false;
		await readSession();
		up = true;
		await readSession();
		await readSession();
	});
	assert.deepEqual(asked, [true, false, true, true, false], 'a visit that failed is tried again');
});

test('a page counts its guest as renewed only when the server says so, and asks an account once', async () => {
	const asks = async (...answers) => {
		const asked = [];
		await withFetch(async (url, init) => {
			asked.push(init?.method ?? (String(url).includes('visit=1') ? 'visit' : 'ask'));
			const [status, body] = answers.shift();
			return Response.json(body, { status });
		}, async () => {
			await readOrCreateSession();
			while (answers.length > 0) await readSession();
		});
		return asked;
	};
	const guest = { userId: 'guest-a', aliases: [], kind: 'guest' };
	const renewed = { ...guest, renewed: true };
	// Opened during a sign-in in another tab, which holds the renewal back.
	assert.deepEqual(await asks([200, guest], [200, renewed], [200, guest]), ['visit', 'visit', 'ask']);
	// The first read failed, and the server found the same guest again.
	assert.deepEqual(await asks([503, {}], [200, guest], [200, renewed], [200, guest]), ['visit', 'POST', 'visit', 'ask']);
	assert.deepEqual(await asks([401, {}], [200, renewed], [200, guest]), ['visit', 'POST', 'ask'], 'a new guest');
	// Nothing to renew. Asking as a visit each time could renew a guest who came after, over the next sign-in.
	assert.deepEqual(await asks([200, { ...guest, kind: 'registered' }], [200, guest]), ['visit', 'ask'], 'an account');
});
