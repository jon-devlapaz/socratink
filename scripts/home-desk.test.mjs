import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { HomeDesk } from '../src/ui/home-desk.tsx';

const shape = { rooms: [{ id: 'a', state: 'open', goal: false, due: true }, { id: 'g', state: 'later', goal: true, due: false }], doors: [{ from: 'a', to: 'g' }] };
const map = (id, fields = {}) => ({ id, title: id, cleared: 0, rooms: 2, due: [], lastActiveAt: '2026-12-01T00:00:00.000Z', shape, ...fields });
const due = (id, at, canDo) => ({ id, title: id, at, ...(canDo && { canDo }) });
const now = Date.UTC(2026, 11, 13, 12);

function render(maps) {
	const html = renderToStaticMarkup(createElement(HomeDesk, { maps, now, onCheck: async () => true, onOpen() {}, onAllMaps() {} }));
	return new JSDOM(`<body>${html}</body>`).window.document;
}
const texts = (document, selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

// Home desk (Jon 2026-12-13): "when u press home i kind of want to see like a learning dashboard".
test('the room that has waited longest is the top card, asked as a question, with one key to start its check', () => {
	const document = render([
		map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z', 'Name the case where a recursion stops')], lastActiveAt: '2026-12-10T00:00:00.000Z' }),
		map('Base rates', { due: [due('Counts', '2026-12-11T12:00:00.000Z'), due('Hit rate', '2026-12-12T12:00:00.000Z'), due('Odds', '2026-12-12T13:00:00.000Z')] }),
	]);
	assert.equal(document.querySelector('h1').textContent, 'Four rooms are ready to check.');
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'Recursion · Ready since Tuesday');
	assert.equal(document.querySelector('.home-desk-room').textContent, 'Base case');
	assert.equal(document.querySelector('.home-desk-question').textContent, 'Can you name the case where a recursion stops?');
	assert.match(document.querySelector('.home-desk-action').textContent, /Check Base case/);
	assert.deepEqual(texts(document, '.home-desk-row-title'), ['Counts', 'Hit rate'], 'two more, longest waiting first');
	assert.ok(texts(document, '.home-desk-waiting button').includes('See all 4'));
	assert.deepEqual(texts(document, '.home-desk-map-title'), ['Recursion', 'Base rates'], 'the map worked on last comes first');
	assert.deepEqual(texts(document, '.home-desk-map-due'), ['1 ready', '3 ready']);
});

test('a room with no goal words shows no question, and a short list shows no "See all"', () => {
	const document = render([map('Mine', { due: [due('Loops', '2026-12-13T08:00:00.000Z')] })]);
	assert.equal(document.querySelector('h1').textContent, 'One room is ready to check.');
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'Mine · Ready today');
	assert.equal(document.querySelector('.home-desk-question'), null);
	assert.equal(document.querySelector('.home-desk-waiting'), null);
});

test('nothing due: the map last worked on takes the top card, and a fresh map names where to begin', () => {
	const document = render([
		map('Older', { lastActiveAt: '2026-12-01T00:00:00.000Z' }),
		map('Fresh', { lastActiveAt: '2026-12-12T00:00:00.000Z', start: { id: 'a', title: 'Base case', canDo: 'Name it' } }),
	]);
	assert.equal(document.querySelector('h1').textContent, 'Pick up where you left off.');
	assert.equal(document.querySelector('.home-desk-room').textContent, 'Fresh');
	assert.equal(document.querySelector('.home-desk-question').textContent, 'Begin with Base case.');
	assert.equal(document.querySelector('.home-desk-action').textContent, 'Open the map');
	assert.equal(document.querySelectorAll('.home-desk-map-due').length, 0, 'no count where nothing waits');
});
