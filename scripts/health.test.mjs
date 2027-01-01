import assert from 'node:assert/strict';
import test from 'node:test';
import { Hono } from 'hono';
import { createApp } from '../src/app-factory.ts';

test('/healthz fails while the operator model is unconfigured, so the monitor alerts before a learner does', async () => {
	const health = (status) => createApp(new Hono(), { operatorStatus: () => status }).request('/healthz');
	const unconfigured = await health({ state: 'unconfigured' });
	assert.equal(unconfigured.status, 503);
	assert.deepEqual(await unconfigured.json(), { status: 'unconfigured', inference: 'unconfigured' });
	const ready = await health({ state: 'ready', route: 'gateway' });
	assert.equal(ready.status, 200);
	assert.deepEqual(await ready.json(), { status: 'ok', inference: 'gateway' });
});

test('the /login alias keeps the query, and the pages that went with the library lead Home', async () => {
	const app = createApp(new Hono(), { operatorStatus: () => ({ state: 'ready', route: 'gateway' }) });
	for (const [alias, page] of [['/gauntlet', '/'], ['/gauntlet.html', '/'], ['/room-lab', '/'], ['/room-lab.html', '/'], ['/login', '/login.html']]) {
		const response = await app.request(`${alias}?topic=agent-loop`);
		assert.equal(response.status, 302);
		assert.equal(response.headers.get('location'), `${page}?topic=agent-loop`);
		assert.equal((await app.request(alias)).headers.get('location'), page);
	}
});

// #291: identity and learner data are never kept by a shared cache or the browser's back-forward store.
test('every API response is private and unstored unless its route says otherwise, the session 401 included', async () => {
	const app = createApp(new Hono(), { operatorStatus: () => ({ state: 'ready', route: 'gateway' }) });
	const minted = await app.request('/api/session', { method: 'POST' });
	assert.equal(minted.status, 200);
	assert.equal(minted.headers.get('cache-control'), 'private, no-store');
	const cookie = minted.headers.get('set-cookie').split(';')[0];
	const read = await app.request('/api/session', { headers: { cookie } });
	assert.equal(read.status, 200);
	assert.equal(read.headers.get('cache-control'), 'private, no-store');
	const signedOut = await app.request('/api/session');
	assert.equal(signedOut.status, 401);
	assert.equal(signedOut.headers.get('cache-control'), 'private, no-store');
	assert.equal((await app.request('/api/nothing-here')).headers.get('cache-control'), 'private, no-store');
});

test('an API address nobody owns answers with an error in JSON, whatever the method, never the web page', async () => {
	const app = createApp(new Hono(), { operatorStatus: () => ({ state: 'ready', route: 'gateway' }) });
	for (const method of ['GET', 'POST', 'PATCH', 'DELETE']) for (const path of ['/api', '/api/nothing-here', '/api/session/nothing/here']) {
		const response = await app.request(path, { method });
		assert.equal(response.status, 404, `${method} ${path}`);
		assert.equal((await response.json()).error.type, 'not_found', `${method} ${path}`);
	}
});
