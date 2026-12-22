// Serves the built app (dist/client) for browser tests. A page loads in milliseconds, where the Vite dev
// server transforms every module again for each new server. Unknown paths get index.html, like the app.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { staleDist } from './dist-freshness.mjs';

const root = fileURLToPath(new URL('../dist/client/', import.meta.url));
const types = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

/** Refuses a stale build, so a test never passes on old code: `pnpm check` builds before these tests run. */
export async function startStaticServer() {
	const stale = staleDist(fileURLToPath(new URL('..', import.meta.url)));
	if (stale) throw new Error(stale);
	const server = createServer(async (request, response) => {
		const path = normalize(decodeURIComponent(new URL(request.url, 'http://x').pathname)).replace(/^(\.\.[/\\])+/, '');
		for (const file of [path.endsWith('/') ? join(path, 'index.html') : path, '/index.html']) {
			try {
				const body = await readFile(join(root, file));
				response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' });
				return response.end(body);
			} catch {}
		}
		response.writeHead(404).end();
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	// The same shape as a listening Vite server, so a test swaps one line: listen() is done, httpServer has the port.
	return { origin: `http://127.0.0.1:${server.address().port}`, httpServer: server, listen: async () => {},
		close: () => new Promise((resolve) => { server.closeAllConnections(); server.close(resolve); }) };
}
