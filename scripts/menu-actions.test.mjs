import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { MenuActions } from '../src/ui/menu-sheet.tsx';

const base = { open: true, pullDistance: 0, onClose() {}, onCloseFocus() {}, startOverDisabled: false, onStartOver() {}, onHistory() {} };
const orbs = (props) => {
	const doc = new JSDOM(`<body>${renderToStaticMarkup(createElement(MenuActions, { ...base, ...props }))}</body>`).window.document;
	return [...doc.querySelectorAll('.menu-orbs > button')].map((button) => button.textContent.trim());
};

// UX dogfood item 5: "Map" and "Your maps" sat side by side, and Map came and went, so the orbs moved.
test('maps on: one Map orb, in the same place with or without a map here', () => {
	const withMap = orbs({ onMap() {}, onMaps() {}, onFeedback() {} });
	const withoutMap = orbs({ onMaps() {}, onFeedback() {} });
	assert.deepEqual(withMap, ['Start over', 'History', 'Map', 'Feedback']);
	assert.deepEqual(withoutMap, withMap);
});

test('maps off: no Map orb', () => {
	assert.deepEqual(orbs({ onFeedback() {} }), ['Start over', 'History', 'Feedback']);
});

test('a map here adds Journal last, so the other orbs keep their places', () => {
	assert.deepEqual(orbs({ onMap() {}, onMaps() {}, onJournal() {}, onFeedback() {} }), ['Start over', 'History', 'Map', 'Feedback', 'Journal']);
});
