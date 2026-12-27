import assert from 'node:assert/strict';
import test from 'node:test';
import { resolve } from 'node:path';
import { JSDOM } from 'jsdom';
import { createServer } from 'vite';

// Google's sign-in branding rules ask for its mark in its own four colours. Failure case: a mark in the key's one ink
// colour, as the page first shipped (#512).
test('the Google key on the sign-in page carries Google\'s mark in its own four colours', async (t) => {
	const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/login.html' });
	Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage, location: dom.window.location,
		addEventListener() {}, removeEventListener() {}, fetch: async () => Response.json({ google: true, github: true }), IS_REACT_ACT_ENVIRONMENT: true });
	const server = await createServer({ root: resolve('src/ui'), configFile: false, cacheDir: new URL('../.cache/vite-login-page', import.meta.url).pathname, resolve: { alias: { '@': resolve('src/ui') } },
		server: { middlewareMode: true, watch: null, hmr: false }, appType: 'custom' });
	t.after(async () => { await server.close(); dom.window.close(); });
	const { act, createElement } = await import('react');
	const { createRoot } = await import('react-dom/client');
	const { LoginPage } = await server.ssrLoadModule('/login-page.tsx');
	const root = createRoot(document.querySelector('#root'));
	await act(async () => root.render(createElement(LoginPage)));
	await act(async () => {});
	const fills = [...document.querySelectorAll('[data-provider="google"] svg, [data-provider="google"] svg *')].map((part) => part.getAttribute('fill')?.toUpperCase()).filter(Boolean);
	assert.deepEqual(fills.sort(), ['#34A853', '#4285F4', '#EA4335', '#FBBC05']);
	await act(async () => root.unmount());
});
