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
