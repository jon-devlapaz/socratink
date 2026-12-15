import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { JSDOM, VirtualConsole } from 'jsdom';
import { InkKey } from '../src/ui/ink-key.tsx';

// The ink key replaced Liquid Glass's action button (2026-12-14). It must keep that button's promise to the
// screens that use it: one action per press, its labels, "Try again" after a failure, and flat ink without WebGL.
function mount(t, onAction) {
	const { window } = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
	Object.assign(globalThis, { window, document: window.document, IS_REACT_ACT_ENVIRONMENT: true });
	const root = createRoot(window.document.querySelector('#root'));
	t.after(() => {
		act(() => root.unmount());
		window.close();
		delete globalThis.window;
		delete globalThis.document;
		delete globalThis.IS_REACT_ACT_ENVIRONMENT;
	});
	act(() => root.render(createElement(InkKey, { pendingLabel: 'Opening…', successLabel: 'Opened', onAction }, 'Start the check')));
	const key = window.document.querySelector('button.ink-key');
	const seen = () => key.querySelector('.ink-key-label').textContent;
	const said = () => key.querySelector('[role=status]').textContent;
	return { key, seen, said };
}

test('a press runs the action once, says Opening…, then Opened, and keeps its name', async (t) => {
	let calls = 0, finish;
	const { key, seen, said } = mount(t, () => { calls += 1; return new Promise((done) => { finish = done; }); });
	assert.equal(seen(), 'Start the check');
	assert.equal(key.hasAttribute('data-ink-ready'), false, 'no WebGL: the key stays flat ink');
	await act(async () => { key.click(); });
	assert.equal(seen(), 'Opening…');
	assert.equal(said(), 'Opening…');
	assert.equal(key.getAttribute('aria-busy'), 'true');
	await act(async () => { key.click(); });
	assert.equal(calls, 1, 'a second press while it opens does not run the action again');
	await act(async () => { finish(); });
	assert.equal(seen(), 'Opened');
	assert.equal(key.getAttribute('aria-busy'), 'false');
	assert.match(key.textContent, /Start the check/, 'the name a screen reader hears stays the same');
});

test('a failed action says Try again, and the next press tries again', async (t) => {
	let calls = 0;
	const { key, seen, said } = mount(t, async () => { calls += 1; if (calls === 1) throw new Error('not opened'); });
	await act(async () => { key.click(); });
	assert.equal(seen(), 'Try again');
	assert.equal(said(), 'Try again');
	assert.equal(key.hasAttribute('aria-disabled'), false);
	await act(async () => { key.click(); });
	assert.equal(calls, 2);
	assert.equal(seen(), 'Opened');
});

// Final dogfood of the map cards (2026-12-15): a press opens a new conversation by reloading the page while the pool
// still blooms, and Safari's engine drew the pool as a square black box for a frame or two as the page went. The pool
// gives its WebGL context back as the page goes; a page kept for Back (persisted) keeps its pool.
test('the pool gives its WebGL context back as the page goes, but not when Back keeps the page', async (t) => {
	// The pool reads the page's paper and ink; JSDOM resolves them from a rule, not from an ancestor.
	const { window } = new JSDOM('<style>* { --paper: #fffcf0; --ink: #100f0f; }</style><div id="root"></div>',
		{ pretendToBeVisual: true, virtualConsole: new VirtualConsole() });
	let lost = 0;
	// A stand-in WebGL context: every call does nothing, a link succeeds, and losing the context is counted.
	const gl = new Proxy({}, { get: (_, name) => name === 'getProgramParameter' ? () => true
		: name === 'getExtension' ? (extension) => extension === 'WEBGL_lose_context' ? { loseContext: () => { lost += 1; } } : null
			: typeof name === 'string' && /^[A-Z_]+$/.test(name) ? 0 : () => ({}) });
	window.HTMLCanvasElement.prototype.getContext = (type) => type === 'webgl' ? gl : null;
	window.ResizeObserver = class { observe() {} disconnect() {} };
	const globals = { window, document: window.document, getComputedStyle: window.getComputedStyle.bind(window),
		requestAnimationFrame: window.requestAnimationFrame.bind(window), cancelAnimationFrame: window.cancelAnimationFrame.bind(window),
		ResizeObserver: window.ResizeObserver, MutationObserver: window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true };
	Object.assign(globalThis, globals);
	const root = createRoot(window.document.querySelector('#root'));
	t.after(() => {
		act(() => root.unmount());
		window.close();
		for (const name of Object.keys(globals)) delete globalThis[name];
	});
	act(() => root.render(createElement(InkKey, { pendingLabel: 'Opening…', successLabel: 'Opened', onAction: async () => {} }, 'Start the check')));
	assert.equal(window.document.querySelector('button.ink-key').hasAttribute('data-ink-ready'), true, 'the pool is drawn');
	const hide = (persisted) => window.dispatchEvent(Object.assign(new window.Event('pagehide'), { persisted }));
	hide(true);
	assert.equal(lost, 0, 'a page kept for Back keeps its pool');
	hide(false);
	assert.equal(lost, 1, 'a page that goes gives its context back');
});
