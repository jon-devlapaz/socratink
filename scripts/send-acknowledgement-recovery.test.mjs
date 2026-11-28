import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { chromium } from 'playwright';
import { appFactory, clientFor, gate, startFixture, until, userMessages } from './durable-smoke-support.mjs';
import { startDisposablePostgres } from './durable-postgres-fixture.mjs';
import { mergeCookies, mintSessionFixture } from './session-fixture.mjs';
import { guestTurnLimit } from '../src/config/guest-turns.ts';

const allowanceCookie = 'socratink-guest-turns';
const pathFor = (id) => `/api/agents/chat/${encodeURIComponent(id)}`;
const input = (body, sendId = randomUUID()) => ({ kind: 'user', body, sendId });
const recover = (sendId) => ({ kind: 'recover_send', sendId });
const signal = () => AbortSignal.timeout(15_000);
const count = (response) => response.headers.get('x-socratink-guest-turns');
const allowed = (response, expected) => assert.equal(count(response), String(expected));

function post(app, cookie, id, message, suffix = '') {
	return fetch(app.origin + pathFor(id) + suffix, { method: 'POST', signal: signal(),
		headers: { cookie, 'content-type': 'application/json' }, body: JSON.stringify(message) });
}

async function receipt(response, status) {
	assert.equal(typeof response.status === 'function' ? response.status() : response.status, status, `expected HTTP ${status} from chat`);
	const value = await response.json();
	assert.match(value.submissionId, /^\d+$/);
	return value.submissionId;
}

async function suite(postgres, run) {
	const database = postgres ? await startDisposablePostgres().catch((error) => {
		throw new Error(error.code === 'ENOENT' ? 'Docker is required for the PostgreSQL cases.'
			: 'The disposable PostgreSQL fixture did not start. Check the Docker daemon and postgres:17-alpine image.');
	}) : undefined;
	try {
		const fixture = await startFixture();
		const apps = appFactory(fixture, { databaseUrl: database?.connectionString });
		try {
			const app = await apps.start();
			const peer = postgres ? await apps.start() : app;
			const session = await mintSessionFixture(app.origin);
			await run({ fixture, app, peer, session });
			assert.deepEqual(fixture.errors, []);
		} finally { await apps.stop(); await fixture.stop(); }
	} finally { await database?.stop(); }
}

async function openPage(context, app, id) {
	const page = await context.newPage();
	page.setDefaultTimeout(10_000);
	await page.addInitScript((id) => localStorage.setItem('socratink-chat-conversation-id', id), id);
	return page;
}

async function browserContext(app, cookie, run) {
	const browser = await chromium.launch({ headless: true });
	try {
		const context = await browser.newContext({ reducedMotion: 'reduce' });
		await context.addCookies(cookie.split('; ').map((pair) => {
			const equals = pair.indexOf('=');
			return { name: pair.slice(0, equals), value: pair.slice(equals + 1), url: app.origin };
		}));
		await context.route('**/*', (route) => new URL(route.request().url()).origin === app.origin ? route.continue() : route.abort());
		await run(context);
	} finally { await browser.close(); }
}

const typeSend = async (page, text) => {
	await page.locator('#message').fill(text);
	await page.getByRole('button', { name: 'Send message', exact: true }).click();
};
const follow = (client, id) => client.read(id, { signal: signal() });
const storedSend = (page, id) => page.evaluate((id) => sessionStorage.getItem(`socratink-pending-send:${id}`), id);

async function lostAcknowledgement({ fixture, app, peer, session }) {
	let cookie = session.cookie;
	fixture.plan('DURABLE_WARMUP', ...Array.from({ length: guestTurnLimit - 1 }, () => ({ text: 'Synthetic warmup reply.' })));
	for (let i = 1; i < guestTurnLimit; i++) {
		const warmup = `${session.userId}:allowance-${i}`;
		const response = await post(app, cookie, warmup, input('DURABLE_WARMUP: Practice.'));
		allowed(response, i);
		cookie = mergeCookies(response, cookie);
		await follow(clientFor(app, session, warmup), await receipt(response, 202));
	}
	const id = `${session.userId}:lost-ack`;
	const client = clientFor(peer, session, id);
	const held = gate();
	const body = 'DURABLE_LOST_ACK: Why do tides happen?';
	const answer = 'The original synthetic reply.';
	fixture.plan('DURABLE_LOST_ACK', { before: held, text: answer });
	try {
		await browserContext(app, cookie, async (context) => {
			const page = await openPage(context, app, id);
			await page.addInitScript(({ path, id, body }) => {
				const fetch = window.fetch;
				window.fetch = (url, options) => {
					if (url === path && options?.method === 'POST' && JSON.parse(options.body).body === body) {
						window.retainedAtDispatch = sessionStorage.getItem(`socratink-pending-send:${id}`);
					}
					return fetch(url, options);
				};
			}, { path: pathFor(id), id, body });
			const lost = Promise.withResolvers();
			const joined = Promise.withResolvers();
			const requests = [];
			await page.route(`**${pathFor(id)}`, async (route) => {
				if (route.request().method() !== 'POST') return route.continue();
				const message = route.request().postDataJSON();
				if (message.kind === 'recover_send') {
					requests.push(message);
					try {
						const response = await post(peer, (await route.request().allHeaders()).cookie, id, message);
						const admission = await response.json();
						await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), json: admission });
						joined.resolve({ admission, status: response.status, count: count(response) });
					} catch (error) { joined.reject(error); await route.abort(); }
					return;
				}
				if (message.body !== body) return route.continue();
				try {
					requests.push(message);
					const retained = await page.evaluate(() => window.retainedAtDispatch);
					const response = await post(app, cookie, id, message);
					assert.ok(response.headers.getSetCookie().some((value) => value.startsWith(`${allowanceCookie}=`)));
					allowed(response, guestTurnLimit);
					const submissionId = await receipt(response, 202);
					await route.abort('connectionreset');
					lost.resolve({ retained, sendId: message.sendId, submissionId });
				} catch (error) { lost.reject(error); await route.abort(); }
			});
			await page.goto(app.origin);
			let original;
			void lost.promise.then((value) => { original = value; }, (error) => { original = error; });
			await typeSend(page, body);
			await until(() => original, 'the intercepted acknowledgement');
			if (original instanceof Error) throw original;
			assert.match(original.sendId ?? '', /^[0-9a-f-]{36}$/, 'the outgoing send needs an ID');
			assert.equal(original.retained, original.sendId, 'the browser retained the ID before dispatch');
			assert.equal((await context.cookies()).find((c) => c.name === allowanceCookie)?.value,
				cookie.split('; ').find((pair) => pair.startsWith(`${allowanceCookie}=`)).slice(allowanceCookie.length + 1));
			await until(() => fixture.count('DURABLE_LOST_ACK') === 1, 'original model call is held');
			await page.reload();
			const recheck = page.getByRole('button', { name: 'Recheck', exact: true });
			let recovered;
			void joined.promise.then((value) => { recovered = value; }, (error) => { recovered = error; });
			await recheck.click();
			await until(() => recovered, 'the recovery acknowledgement');
			if (recovered instanceof Error) throw recovered;
			assert.deepEqual(recovered, { admission: { submissionId: original.submissionId }, status: 200, count: String(guestTurnLimit) });
			assert.deepEqual(requests, [input(body, original.sendId), recover(original.sendId)]);
			held.release();
			await page.getByText(answer, { exact: true }).waitFor();
			assert.equal(await page.getByText(body, { exact: true }).count(), 1);
			assert.equal(await page.getByText(answer, { exact: true }).count(), 1);
			assert.equal(await storedSend(page, id), null);
			const snapshot = await client.history();
			assert.deepEqual(userMessages(snapshot).map((message) => message.submissionId), [original.submissionId]);
			assert.deepEqual(snapshot.settlements, [{ submissionId: original.submissionId, outcome: 'completed' }]);
			assert.equal(fixture.count('DURABLE_LOST_ACK'), 1);
			const refused = page.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(pathFor(id)));
			await typeSend(page, 'DURABLE_NEW: May I continue?');
			assert.equal((await refused).status(), 403);
			assert.equal(fixture.count('DURABLE_NEW'), 0);
		});
	} finally { held.release(); }
}

async function historyIndex(app, session) {
	const response = await fetch(`${app.origin}/api/conversations`, { headers: { cookie: session.cookie }, signal: signal() });
	assert.equal(response.status, 200);
	return response.json();
}

async function replayAndScope({ fixture, app, peer, session }) {
	const id = `${session.userId}:replays`;
	const client = clientFor(peer, session, id);
	const held = gate();
	const question = 'DURABLE_REPLAY: Why do tides happen?';
	const original = input(question);
	fixture.plan('DURABLE_REPLAY', { before: held, text: 'The replayed turn reply.' }, { text: 'A deliberate second reply.' });
	let cookie;
	try {
		const barrier = gate();
		let ready = 0;
		const attempts = [app, peer, app].map(async (server) => {
			if (++ready === 3) barrier.release();
			await barrier.promise;
			return post(server, session.cookie, id, original);
		});
		const responses = await Promise.all(attempts);
		assert.deepEqual(responses.map((response) => response.status).sort(), [200, 200, 202]);
		for (const response of responses) allowed(response, 1);
		const admitted = responses.find((response) => response.status === 202);
		const originalId = await receipt(admitted, 202);
		const chargedCookies = responses.map((response) => mergeCookies(response, session.cookie));
		assert.deepEqual(chargedCookies, Array(3).fill(chargedCookies[0]), 'all overlaps restore the same charge');
		cookie = chargedCookies[0];
		for (const response of responses.filter((response) => response !== admitted)) assert.equal(await receipt(response, 200), originalId);
		await until(() => fixture.count('DURABLE_REPLAY') === 1, 'exactly one held model call for the overlapping sends');
		assert.deepEqual(userMessages(await client.history()).map((message) => message.submissionId), [originalId]);
		held.release();
		assert.equal((await follow(client, originalId)).text, 'The replayed turn reply.');
		const beforeReplay = await historyIndex(app, session);
		const replay = await post(peer, cookie, id, original);
		allowed(replay, 1);
		assert.deepEqual(replay.headers.getSetCookie(), []);
		assert.equal(await receipt(replay, 200), originalId);
		assert.deepEqual(await historyIndex(app, session), beforeReplay, 'a replay does not change History recency');
		assert.equal(fixture.count('DURABLE_REPLAY'), 1);
		const deliberate = await post(app, cookie, id, input(question));
		allowed(deliberate, 2);
		cookie = mergeCookies(deliberate, cookie);
		const deliberateId = await receipt(deliberate, 202);
		assert.notEqual(deliberateId, originalId);
		assert.equal((await follow(client, deliberateId)).text, 'A deliberate second reply.');
		assert.deepEqual(userMessages(await client.history()).map((message) => message.submissionId), [originalId, deliberateId]);
		assert.equal(fixture.count('DURABLE_REPLAY'), 2);
	} finally { held.release(); }

	const otherSession = await mintSessionFixture(peer.origin);
	const foreign = await post(peer, otherSession.cookie, id, recover(original.sendId));
	assert.equal(foreign.status, 403);
	assert.equal((await foreign.json()).error.type, 'forbidden');
	assert.equal((await post(peer, otherSession.cookie, id, original)).status, 403);
	fixture.plan('DURABLE_SCOPE', { text: 'A separate scoped reply.' }, { text: 'A separate learner reply.' });
	for (const [owner, ownerCookie, suffix, spent, answer] of [
		[session, cookie, 'another', 3, 'A separate scoped reply.'],
		[otherSession, otherSession.cookie, 'replays', 1, 'A separate learner reply.'],
	]) {
		const scoped = `${owner.userId}:${suffix}`;
		assert.equal((await post(peer, ownerCookie, scoped, recover(original.sendId))).status, 404);
		const response = await post(peer, ownerCookie, scoped, input('DURABLE_SCOPE: Is this separate?', original.sendId));
		allowed(response, spent);
		assert.equal((await follow(clientFor(app, owner, scoped), await receipt(response, 202))).text, answer);
	}
	assert.equal(fixture.count('DURABLE_SCOPE'), 2);
	fixture.plan('DURABLE_RESET', { text: 'The allowance started again.' });
	const reset = await post(peer, session.cookie, id, input('DURABLE_RESET: Can I ask again?'));
	allowed(reset, 1);
	assert.equal((await follow(client, await receipt(reset, 202))).text, 'The allowance started again.');
}

async function receiptAndCancel({ fixture, app, peer, session }) {
	const id = `${session.userId}:two-tabs`;
	const path = pathFor(id);
	const earlier = gate();
	const later = gate();
	fixture.plan('DURABLE_KNOWN', { before: earlier, text: 'The known synthetic reply.' });
	fixture.plan('DURABLE_LATER', { before: later, text: 'The second tab reply finished.' });
	try {
		await browserContext(app, session.cookie, async (context) => {
			const first = await openPage(context, app, id);
			const second = await openPage(context, app, id);
			let streamAttempts = 0;
			await first.route(`**${path}/events`, (route) => ++streamAttempts === 1 ? route.abort('connectionreset') : route.continue());
			await first.goto(app.origin);
			const sent = first.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(path));
			await typeSend(first, 'DURABLE_KNOWN: Can I rejoin?');
			const knownId = await receipt(await sent, 202);
			await until(async () => fixture.count('DURABLE_KNOWN') === 1 && streamAttempts >= 2 && await storedSend(first, id) === null,
				'the known receipt reconnects after losing the first events connection');
			earlier.release();
			await first.getByText('The known synthetic reply.', { exact: true }).waitFor();
			const known = await clientFor(app, session, id).history();
			assert.deepEqual(known.settlements, [{ submissionId: knownId, outcome: 'completed' }]);
			assert.equal(fixture.count('DURABLE_KNOWN'), 1);

			const sentNowhere = 'DURABLE_UNCONFIRMED: Did this arrive?';
			await first.route(`**${path}`, (route) => route.request().method() === 'POST' && route.request().postDataJSON()?.body === sentNowhere
				? route.abort('connectionreset') : route.continue());
			await typeSend(first, sentNowhere);
			await first.getByRole('button', { name: 'Recheck', exact: true }).waitFor();
			const unresolved = await storedSend(first, id);
			assert.match(unresolved, /^[0-9a-f-]{36}$/);

			await second.goto(app.origin);
			const laterSent = second.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(path));
			await typeSend(second, 'DURABLE_LATER: Second tab.');
			const laterId = await receipt(await laterSent, 202);
			await until(() => fixture.count('DURABLE_LATER') === 1, 'the second tab model call is held');
			const streamsBeforeReload = streamAttempts;
			await first.reload();
			const checked = first.waitForResponse((res) => res.request().method() === 'POST' && res.url().endsWith(path));
			await first.getByRole('button', { name: 'Recheck', exact: true }).click();
			const lookup = await checked;
			assert.deepEqual(lookup.request().postDataJSON(), recover(unresolved));
			assert.equal(lookup.status(), 404);
			await first.getByText('The server has not confirmed this send. Recheck or start over.', { exact: true }).waitFor();
			assert.equal(streamAttempts, streamsBeforeReload, 'the unrelated pending turn is not followed as this send');
			assert.equal(await storedSend(first, id), unresolved);
			const cancel = await post(peer, session.cookie, id, { submissionId: knownId }, '/abort');
			assert.deepEqual(await cancel.json(), { aborted: false });
			later.release();
			await second.getByText('The second tab reply finished.', { exact: true }).waitFor();
			const snapshot = await clientFor(peer, session, id).history();
			assert.deepEqual(snapshot.settlements, [knownId, laterId].map((submissionId) => ({ submissionId, outcome: 'completed' })));
			assert.equal(fixture.count('DURABLE_UNCONFIRMED'), 0);
		});
	} finally { earlier.release(); later.release(); }
}

for (const postgres of [false, true]) {
	if (postgres && process.env.DURABLE_TEST_POSTGRES !== '1') continue;
	const backend = postgres ? 'PostgreSQL' : 'SQLite';
	const timeout = 60_000;
	test(`${backend}: lose the full acknowledgement and recover the original Send`, { timeout }, () => suite(postgres, lostAcknowledgement));
	test(`${backend}: overlap same-ID sends and charge once; keep deliberate sends and scopes distinct`, { timeout }, () => suite(postgres, replayAndScope));
	test(`${backend}: keep known-receipt recovery and target Cancel; never join an unrelated pending turn`, { timeout }, () => suite(postgres, receiptAndCancel));
}
