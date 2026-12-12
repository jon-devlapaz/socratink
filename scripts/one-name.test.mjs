// One name per thing (phone fix plan PR 5): a learner finds a page by one name, and every sheet closes the same way.
// Before this, the words page was Journal in the menu, All your words on the map and Your words as its title;
// the maps shelf was All your maps on a map and Your maps as its title; and sheets closed with Done,
// Back to conversation or Close.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { MenuActions } from '../src/ui/menu-sheet.tsx';

const ui = new URL('../src/ui/', import.meta.url);
const sources = readdirSync(ui).filter((name) => name.endsWith('.tsx')).map((name) => [name, readFileSync(new URL(name, ui), 'utf8')]);

test('no retired name is left on screen', () => {
	const retired = ['Back to conversation', 'All your maps', 'All your words', 'Your journal'];
	const found = sources.flatMap(([name, text]) => retired.filter((label) => text.includes(label)).map((label) => `${name}: ${label}`));
	assert.deepEqual(found, []);
});

// Feedback's Close sits beside Send at the foot of a form, where Done would read as "sent", so it stays.
test('every sheet closes with Done', () => {
	const closes = sources.flatMap(([name, text]) =>
		[...text.matchAll(/<Button id="([\w-]+-close)"[^>]*>([\s\S]*?)<\/Button>/g)].map((match) => [`${name} #${match[1]}`, match[2].trim()]))
		.filter(([where]) => !where.endsWith('#feedback-close'));
	assert.equal(closes.length, 5, `expected the five sheet closes, found ${closes.map(([where]) => where).join(', ')}`);
	assert.deepEqual(closes.filter(([, label]) => label !== 'Done'), []);
});

test('the menu names the words page Your words, as its title does', () => {
	const base = { open: true, pullDistance: 0, onClose() {}, onCloseFocus() {}, startOverDisabled: false, onStartOver() {}, onHistory() {} };
	const doc = new JSDOM(`<body>${renderToStaticMarkup(createElement(MenuActions, { ...base, onMap() {}, onJournal() {} }))}</body>`).window.document;
	assert.equal(doc.querySelector('#journal-trigger').textContent.trim(), 'Your words');
	assert.match(readFileSync(new URL('journal.tsx', ui), 'utf8'), /'Your words'\}<\/DialogTitle>/);
});
