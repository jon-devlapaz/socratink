import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { MenuActions } from '../src/ui/menu-sheet.tsx';

const base = { open: true, pullDistance: 0, onClose() {}, onCloseFocus() {}, startOverDisabled: false, onHistory() {} };
const orbs = (props) => {
	const doc = new JSDOM(`<body>${renderToStaticMarkup(createElement(MenuActions, { ...base, ...props }))}</body>`).window.document;
	return [...doc.querySelectorAll('.menu-orbs > :is(button, a)')].map((button) => button.textContent.trim());
};

// Jon, 2027-01-02: strip Socratink to its core. The drawer holds History and Feedback; the logo starts a new topic,
// and a map opens from its strip or from Home.
test('the drawer holds History, then Feedback when it is built in', () => {
	assert.deepEqual(orbs({ onFeedback() {} }), ['History', 'Feedback']);
	assert.deepEqual(orbs({}), ['History']);
});

test('no Map, New topic or Your words in the drawer', () => {
	const names = orbs({ onFeedback() {} });
	for (const gone of ['Map', 'New topic', 'Start over', 'Your words']) assert.equal(names.includes(gone), false, gone);
});
