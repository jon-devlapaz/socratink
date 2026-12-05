import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { appConfig } from '../src/config/app.config.ts';

// UX dogfood item 9: appearance was a dark on/off switch, and once pressed there was no way back
// to following the device. Light, Dark and System are now three picks, and System is one of them.
const dom = new JSDOM('<!doctype html><meta id="theme-color" content="#fffcf0"><body>', { url: 'https://socratink.test/' });
let systemDark = true;
Object.assign(globalThis, { window: dom.window, document: dom.window.document, localStorage: dom.window.localStorage,
	requestAnimationFrame: (run) => setTimeout(run, 0) });
dom.window.matchMedia = (query) => ({ matches: query.includes('dark') ? systemDark : false, addEventListener() {}, removeEventListener() {} });
const { chosenAppearance, setAppearance } = await import('../src/ui/theme.ts');
const root = dom.window.document.documentElement;
const color = () => dom.window.document.querySelector('#theme-color').getAttribute('content');
const button = dom.window.document.body;

test('with nothing picked, appearance follows the system', () => {
	assert.equal(chosenAppearance(), 'system');
});

test('a pinned pick holds, and System lets go of it', async () => {
	await setAppearance('light', button);
	assert.equal(root.dataset.theme, 'light');
	assert.equal(chosenAppearance(), 'light');
	assert.equal(color(), '#fffcf0');

	await setAppearance('system', button);
	assert.equal(root.dataset.theme, undefined, 'no pinned theme, so the device setting shows');
	assert.equal(localStorage.getItem(appConfig.themeStorageKey), 'system');
	assert.equal(chosenAppearance(), 'system');
	assert.equal(color(), '#100f0f', 'the browser bar follows the device too');
});
