import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { HomeNext } from '../src/ui/home-next.tsx';

const shape = { rooms: [{ id: 'a', state: 'open', goal: false, due: true }, { id: 'g', state: 'later', goal: true, due: false }], doors: [{ from: 'a', to: 'g' }] };
const map = (id, fields = {}) => ({ id, title: id, cleared: 0, rooms: 2, due: [], lastActiveAt: '2026-12-01T00:00:00.000Z', shape, ...fields });
const due = (id, at, canDo) => ({ id, title: id, at, ...(canDo && { canDo }) });
const now = Date.UTC(2026, 11, 13, 12);

function render(maps, more = {}) {
	const html = renderToStaticMarkup(createElement(HomeNext, { maps, now, onCheck: async () => true, onContinue: async () => true, onOpenGoal: () => true, ...more }));
	return new JSDOM(`<body>${html}</body>`).window.document;
}
const texts = (document, selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

const lines = (document) => texts(document, 'button').map((line) => line.trim());
const notes = (document) => texts(document, '.home-next-note');

// Jon, 2026-12-27: "Our North Star ui is the first encounter". The big card is one quiet line, the room's name and no more.
test('the room that has waited longest is the one line, and the map it is in is said for a screen reader only', () => {
	const document = render([
		map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z', 'Name the case where a recursion stops')] }),
		map('Base rates', { due: [due('Counts', '2026-12-11T12:00:00.000Z')], next: { id: 'a', title: 'Odds' }, lastActiveAt: '2026-12-12T00:00:00.000Z' }),
	]);
	assert.deepEqual(lines(document), ['Ready to check: Base case in Recursion']);
	assert.equal(document.querySelector('.sr-only').textContent, ' in Recursion');
	assert.ok(document.querySelector('button').hasAttribute('data-due'));
	assert.deepEqual(notes(document), []);
	assert.equal(document.querySelector('h1, h2'), null, 'the page has one heading, the writing box\'s');
});

test('nothing due: the latest map with a room open is the line', () => {
	const next = { id: 'a', title: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const document = render([
		map('Oldest', { lastActiveAt: '2026-11-01T00:00:00.000Z', next: { ...next, title: 'Elsewhere' } }),
		map('Older', { next }),
		map('Waiting', { lastActiveAt: '2026-12-12T00:00:00.000Z', nextCheckAt: '2026-12-14T12:00:00.000Z' }),
	]);
	assert.deepEqual(lines(document), ['Continue Call stack in Older']);
	assert.equal(document.querySelector('[data-due]'), null, 'no colour where nothing waits');
});

// Failure case: a learner opened a room, left before answering, and Home offered to start it again.
test('a room opened but not answered says Continue; a map never opened still says Start', () => {
	const start = { id: 'a', title: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const line = (next) => lines(render([map('Recursion', { start, next })]))[0];
	assert.match(line({ ...start, here: true }), /^Continue Call stack/, 'a library room the learner is in');
	assert.match(line({ id: 'b', title: 'Base case', here: true }), /^Continue Base case/, 'also when it is not the first room');
	assert.match(line({ ...start, id: 'page-1' }), /^Continue/, 'a page room is drawn when its question is asked');
	assert.match(line(start), /^Start Call stack/);
});

test('nothing due and no room open: a plain line says when the next check opens, or that the map is cleared', () => {
	const waiting = render([map('Waiting', { nextCheckAt: '2026-12-14T12:00:00.000Z' })]);
	assert.deepEqual([lines(waiting), notes(waiting)], [[], ['Your next check opens tomorrow.']]);
	assert.deepEqual(notes(render([map('Done', { cleared: 2 })])), ['Every room on your last map is cleared.']);
});

// Onboarding, 2026-12-18 (Astra, run in code): back before the room's check opened, a learner pressed Continue, saw the
// lesson again, answered with help, and pushed the check a day later. The line says it is practice, and when the check is.
test('a room whose check is still to come: the line is practice, and says when the check opens', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const next = { id: 'a', title: 'Recursive step', canDo: 'Shrink a problem', here: true, checkAt };
	const document = render([map('Recursion', { next, nextCheckAt: checkAt })]);
	assert.deepEqual(lines(document), ['Practice Recursive step in Recursion']);
	assert.deepEqual(notes(document), ['Check from memory tomorrow at 8\u00a0PM.']);
	const unchecked = render([map('Recursion', { next: { ...next, checkAt: undefined } })]);
	assert.deepEqual([lines(unchecked), notes(unchecked)], [['Continue Recursive step in Recursion'], []], 'no schedule, no time');
});

// Failure case: a learner passed a later check in a page room, and Home said only when the next one opens.
test('the line says what a pass earned before the check time, only for the map that leads', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const earned = 'Right on your own. 2 more checks like this clear this room.';
	const page = map('Osmosis', { rooms: 1, nextCheckAt: checkAt, next: { id: 'page-1', title: 'Why a cell swells', here: true, checkAt, earned } });
	assert.deepEqual(notes(render([page])), [`${earned} Check from memory tomorrow at 8\u00a0PM.`]);
	const ready = map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z')] });
	const newer = map('Recursion', { lastActiveAt: '2026-12-12T00:00:00.000Z', next: { id: 'a', title: 'Call stack' } });
	for (const document of [render([page, ready]), render([page, newer]), render([page], { open })]) assert.ok(!document.body.textContent.includes('Right on your own'));
});

// Dogfood, 2026-12-24: practice is help for 12 hours in every room, so Home warns only when the check is that close.
test('practice warns that it can cost the check only when the check is close, in a map of any size', () => {
	const warning = 'Practicing now can make that check count as with help.';
	const warned = (rooms, hours) => {
		const checkAt = new Date(now + hours * 3_600_000).toISOString();
		return notes(render([map('Osmosis', { rooms, nextCheckAt: checkAt, next: { id: 'a', title: 'Why a cell swells', here: true, checkAt } })]))[0].endsWith(` ${warning}`);
	};
	for (const rooms of [1, 4]) assert.deepEqual([warned(rooms, 26), warned(rooms, 5)], [false, true], `${rooms} rooms`);
});

// Failure case: a learner left a goal from their page before its written question, so it had no map, and Home showed nothing.
const open = { id: 'learner:goal', goal: 'Explain why water moves toward the side with more dissolved in it', at: '2026-12-12T09:00:00.000Z' };

// Jon, 2026-12-25: "let the goal take the top card when no check is due".
test('with no check due an unfinished page goal is the one line, in the learner\'s own words, with or without maps', () => {
	const next = { id: 'a', title: 'Call stack' };
	for (const maps of [[], [map('Newer', { lastActiveAt: '2026-12-13T00:00:00.000Z', next })], [map('Older', { next })]]) {
		assert.deepEqual(lines(render(maps, { open })), [`Continue: ${open.goal}`]);
	}
});

test('a check that is due stays first, and the goal keeps a line under it', () => {
	const document = render([map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z')] })], { open });
	assert.deepEqual(lines(document), ['Ready to check: Base case in Recursion', `Continue: ${open.goal}`]);
});
