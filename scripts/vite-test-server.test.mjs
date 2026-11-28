import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { createServer } from 'vite';
import { listenOnFreePort } from './vite-test-server.mjs';

// Vite 8 given port 0 asks the system for a free port, closes it, then binds that number.
// A test file running beside it can take the port in between, and the server fails with
// "Port N is already in use" (main CI, 2026-11-28, cross-tab). This takes the port the
// time the HTTP server binds it, the way that neighbour did.
function takeTheFirstPickedPort(t) {
	const listen = net.Server.prototype.listen;
	let taken = false;
	net.Server.prototype.listen = function (...args) {
		const port = typeof args[0] === 'object' ? args[0]?.port : args[0];
		if (!taken && port > 0 && this instanceof http.Server) {
			taken = true;
			const error = Object.assign(new Error(`listen EADDRINUSE: address already in use 127.0.0.1:${port}`), { code: 'EADDRINUSE', port });
			queueMicrotask(() => this.emit('error', error));
			return this;
		}
		return listen.apply(this, args);
	};
	t.after(() => { net.Server.prototype.listen = listen; });
}

async function viteServer(t) {
	const server = await createServer({
		configFile: new URL('../vite.config.ui.ts', import.meta.url).pathname,
		logLevel: 'silent',
		server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
	});
	t.after(() => server.close());
	return server;
}

test('a plain listen fails when another process takes the picked port', async (t) => {
	takeTheFirstPickedPort(t);
	const server = await viteServer(t);
	await assert.rejects(server.listen(), /already in use/);
});

test('listenOnFreePort picks another port when the first is taken', async (t) => {
	takeTheFirstPickedPort(t);
	const server = await viteServer(t);
	await listenOnFreePort(server);
	const { port } = server.httpServer.address();
	const response = await fetch(`http://127.0.0.1:${port}/`);
	assert.equal(response.status, 200);
});
