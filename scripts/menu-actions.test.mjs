import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { MenuActions } from '../src/ui/menu-sheet.tsx';

const base = { open: true, pullDistance: 0, onClose() {}, onCloseFocus() {}, startOverDisabled: false, onStartOver() {}, onHistory() {} };
const orbs = (props) => {
	const doc = new JSDOM(`<body>${renderToStaticMarkup(createElement(MenuActions, { ...base, ...props }))}</body>`).window.document;
	return [...doc.querySelectorAll('.menu-orbs > :is(button, a)')].map((button) => button.textContent.trim());
};

// UX dogfood item 5: "Map" and "Your maps" sat side by side, and Map came and went, so the orbs moved.
test('maps on: one Map orb, in the same place with or without a map here', () => {
	const withMap = orbs({ onMap() {}, onMaps() {}, onFeedback() {} });
	const withoutMap = orbs({ onMaps() {}, onFeedback() {} });
	assert.deepEqual(withMap, ['History', 'Map', 'Feedback', 'New topic']);
	assert.deepEqual(withoutMap, withMap);
});

test('maps off: no Map orb', () => {
	assert.deepEqual(orbs({ onFeedback() {} }), ['History', 'Feedback', 'New topic']);
});

test('a map here adds Your words last, so the other orbs keep their places', () => {
	assert.deepEqual(orbs({ onMap() {}, onMaps() {}, onJournal() {}, onFeedback() {} }), ['History', 'Map', 'Feedback', 'New topic', 'Your words']);
});

// Impeccable critique fix 4: Start over came first, so opening the menu put focus on the one orb that closes
// the conversation. Learner journey: a learner opens the menu mid-conversation to reach History or the map.
test('New topic comes after every everyday orb, never first', () => {
	const names = orbs({ onMap() {}, onMaps() {}, onFeedback() {} });
	assert.notEqual(names[0], 'New topic');
	assert.equal(names.indexOf('New topic'), names.length - 1);
	assert.equal(names.includes('Start over'), false);
});

test('maps on: every orb keeps its place', () => {
	const props = { onMap() {}, onMaps() {}, onFeedback() {} };
	assert.deepEqual(orbs(props), ['History', 'Map', 'Feedback', 'New topic']);
	assert.deepEqual(orbs({ ...props, onJournal() {} }), ['History', 'Map', 'Feedback', 'New topic', 'Your words']);
});
