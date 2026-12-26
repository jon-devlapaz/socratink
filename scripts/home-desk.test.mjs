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

function render(maps, more = {}) {
	const html = renderToStaticMarkup(createElement(HomeDesk, { maps, now, onCheck: async () => true, onContinue: async () => true, onOpen() {}, onAllMaps() {}, ...more }));
	return new JSDOM(`<body>${html}</body>`).window.document;
}
const texts = (document, selector) => [...document.querySelectorAll(selector)].map((element) => element.textContent);

// Home desk (Jon 2026-12-13): "when u press home i kind of want to see like a learning dashboard". UX review the same day:
// one key into the next step, no map shown twice, the heading names the step, not the backlog.
test('the room that has waited longest is the top card, asked as a question, with one key to start its check', () => {
	const document = render([
		map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z', 'Name the case where a recursion stops')], lastActiveAt: '2026-12-10T00:00:00.000Z' }),
		map('Base rates', { due: [due('Counts', '2026-12-11T12:00:00.000Z'), due('Hit rate', '2026-12-12T12:00:00.000Z'), due('Odds', '2026-12-12T13:00:00.000Z')] }),
	]);
	assert.equal(document.querySelector('h1').textContent, 'Ready to check', 'no count in the heading');
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'Recursion · Ready since Tuesday');
	assert.equal(document.querySelector('.home-desk-room').textContent, 'Base case');
	// The room opens on this same question (due-check.ts), so Home's promise holds (PR 507 review, Dec 13).
	assert.equal(document.querySelector('.home-desk-question').textContent, 'Can you name the case where a recursion stops?');
	assert.match(document.querySelector('.home-desk-action').textContent, /Start the check/, 'a short key: the heading carries the name');
	assert.deepEqual(texts(document, '.home-desk-row-title'), ['Counts', 'Hit rate'], 'two more, longest waiting first');
	assert.deepEqual(texts(document, '.home-desk-row-map'), ['Base rates · Ready since Friday', 'Base rates · Ready since yesterday']);
	assert.ok(texts(document, '.home-desk-waiting button').includes('See all 4'), 'the count shows once');
	assert.deepEqual(texts(document, '.home-desk-map-title'), ['Base rates'], 'the lead map is not listed again');
	assert.deepEqual(texts(document, '.home-desk-map-due'), ['Ready to check']);
});

test('a due room of a library map shows the written question its check opens on, not its goal as a question', () => {
	const room = { ...due('Base case', '2026-12-08T12:00:00.000Z', 'Name the case where a recursion stops'), question: 'A function counts down from n. What must it check first?' };
	const document = render([map('Recursion', { due: [room] })]);
	assert.equal(document.querySelector('.home-desk-question').textContent, 'A function counts down from n. What must it check first?');
});

test('a room with no goal words shows no question; one map shows no other maps and no "See all"', () => {
	const document = render([map('Mine', { due: [due('Loops', '2026-12-13T08:00:00.000Z')] })]);
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'Mine · Ready today');
	assert.equal(document.querySelector('.home-desk-question'), null);
	assert.equal(document.querySelector('.home-desk-waiting'), null);
	assert.equal(document.querySelector('.home-desk-maps'), null);
});

test('nothing due: the latest map with a room open leads, with one key into that room', () => {
	const next = { id: 'a', title: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const document = render([
		map('Older', { lastActiveAt: '2026-12-01T00:00:00.000Z', next }),
		map('Waiting', { lastActiveAt: '2026-12-12T00:00:00.000Z', nextCheckAt: '2026-12-14T12:00:00.000Z' }),
	]);
	assert.equal(document.querySelector('h1').textContent, 'Pick up where you left off');
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'Older · 2 rooms');
	assert.equal(document.querySelector('.home-desk-room').textContent, 'Call stack');
	assert.equal(document.querySelector('.home-desk-question').textContent, 'Can you trace the calls a recursion makes?');
	assert.match(document.querySelector('.home-desk-action').textContent, /Continue/);
	assert.deepEqual(texts(document, '.home-desk-map-title'), ['Waiting']);
	assert.equal(document.querySelectorAll('.home-desk-map-due').length, 0, 'no marker where nothing waits');
	const fresh = render([map('Fresh', { start: next, next })]);
	assert.match(fresh.querySelector('.home-desk-action').textContent, /Start the room/, 'a map not begun yet starts its room');
});

// Failure case: a learner opened a room, left before answering, and Home offered to start it again.
test('a room opened but not answered says Continue; a map never opened still says Start the room', () => {
	const start = { id: 'a', title: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const key = (next) => render([map('Recursion', { start, next })]).querySelector('.home-desk-action button').textContent;
	assert.match(key({ ...start, here: true }), /Continue/, 'a library room the learner is in');
	assert.match(key({ id: 'b', title: 'Base case', canDo: 'Name the stop', here: true }), /Continue/, 'also when it is not the first room');
	assert.match(key({ ...start, id: 'page-1' }), /Continue/, 'a page room is drawn when its question is asked');
	assert.match(key(start), /Start the room/);
});

test('nothing due and no room open: the card says when the next check opens, or that the map is cleared', () => {
	const waiting = render([map('Waiting', { nextCheckAt: '2026-12-14T12:00:00.000Z' })]);
	assert.equal(waiting.querySelector('h1').textContent, 'Nothing to check right now');
	assert.equal(waiting.querySelector('.home-desk-question').textContent, 'Your next check opens tomorrow.');
	assert.equal(waiting.querySelector('.home-desk-action').textContent, 'Open the map');
	assert.equal(render([map('Done', { cleared: 2 })]).querySelector('.home-desk-question').textContent, 'Every room on this map is cleared.');
});

// Onboarding, 2026-12-18 (Astra, run in code): back before the room's check opened, a learner pressed Continue, saw the
// lesson again, answered with help, and pushed the check a day later. Before the check, the card says when it opens,
// and the key says it is practice, not the check.
test('a room whose check is still to come: the card says when it opens, and the key is practice', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const next = { id: 'a', title: 'Recursive step', canDo: 'Shrink a problem', here: true, checkAt };
	const document = render([map('Recursion', { next, nextCheckAt: checkAt })]);
	// Fable audit, 2026-12-19: "Pick up where you left off" over a key that starts practice promised a resume. And a
	// guest, who has no menu on a touch phone, had no way from Home to the rooms whose answers still count.
	assert.equal(document.querySelector('h1').textContent, 'Practice before your check');
	assert.equal(document.querySelector('.home-desk-open')?.textContent, 'Open the map', 'a guest can reach the map from here');
	assert.equal(document.querySelector('.home-desk-check').textContent, 'Check from memory tomorrow at 8\u00a0PM.');
	assert.match(document.querySelector('.home-desk-action').textContent, /Practice now/);
	assert.doesNotMatch(document.querySelector('.home-desk-action').textContent, /Continue/);
	assert.equal(document.querySelector('.home-desk-hint').textContent, 'Practice won\'t move your check or change your progress.');
	const unchecked = render([map('Recursion', { next: { id: 'a', title: 'Call stack', canDo: 'Trace the calls' } })]);
	assert.equal(unchecked.querySelector('.home-desk-check'), null, 'no schedule, no time');
	assert.equal(unchecked.querySelector('h1').textContent, 'Pick up where you left off', 'unfinished work with no check still picks up');
	assert.equal(unchecked.querySelector('.home-desk-open'), null, 'with no check, a guest\'s one key is the room');
	assert.match(unchecked.querySelector('.home-desk-action').textContent, /Continue/, 'unfinished work still continues');
});

test('the not-due card shows the room\'s written question when the listing has one', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const question = 'Give it your best try, in your own words: Explain why a cell swells in fresh water.';
	const next = { id: 'page-1', title: 'Explain why a cell swells', canDo: 'Explain why a cell swells in fresh water', here: true, checkAt, question };
	const document = render([map('Osmosis', { next, nextCheckAt: checkAt })]);
	assert.deepEqual(texts(document, '.home-desk-question'), [question]);
	assert.equal(document.querySelector('h1').textContent, 'Practice before your check');
	assert.match(document.querySelector('.home-desk-action').textContent, /Practice now/);
});

// Failure case: a learner passed a later check in a page room, and Home said only when the next one opens.
test('the not-due card says what a pass earned before the check time, only for the map that leads', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const page = (fields) => map('Osmosis', { rooms: 1, nextCheckAt: checkAt,
		next: { id: 'page-1', title: 'Explain why a cell swells', canDo: 'Explain why a cell swells', here: true, checkAt, ...fields } });
	for (const earned of ['Right on your own. 2 more checks like this clear this room.', 'Right on your own. 1 more check like this clears this room.']) {
		assert.deepEqual(texts(render([page({ earned })]), '.home-desk-check'), [`${earned} Check from memory tomorrow at 8\u00a0PM.`]);
		const due1 = map('Recursion', { due: [due('Base case', '2026-12-08T12:00:00.000Z')] });
		assert.ok(!render([page({ earned }), due1]).body.textContent.includes('Right on your own'), 'a check that is due leads');
		const newer = map('Recursion', { lastActiveAt: '2026-12-12T00:00:00.000Z', next: { id: 'a', title: 'Call stack', canDo: 'Trace the calls' } });
		assert.ok(!render([page({ earned }), newer]).body.textContent.includes('Right on your own'), 'a newer map leads');
	}
	assert.deepEqual(texts(render([page({})]), '.home-desk-check'), ['Check from memory tomorrow at 8\u00a0PM.']);
});

// Dogfood, 2026-12-24: Home warned under its own main key that practice could spoil a check a day away. Practice is help
// for 12 hours in every room, so a one-room map says what any map says.
test('a one-room map and a map of more rooms warn under Practice now only when the check is close', () => {
	const line = 'Practice won\'t move your check or change your progress.';
	const warned = `${line} Practicing now can make that check count as with help.`;
	const hint = (rooms, hours) => {
		const checkAt = new Date(now + hours * 3_600_000).toISOString();
		const next = { id: 'a', title: 'Why a cell swells', canDo: 'Explain why a cell swells', here: true, checkAt };
		return texts(render([map('Osmosis', { rooms, next, nextCheckAt: checkAt })]), '.home-desk-hint');
	};
	for (const rooms of [1, 4]) {
		assert.deepEqual(hint(rooms, 26), [line], `${rooms} rooms`);
		assert.deepEqual(hint(rooms, 5), [warned], `${rooms} rooms`);
	}
});

// Failure case: a learner left a goal from their page before its written question, so it had no map, and Home showed nothing.
const open = { id: 'learner:goal', goal: 'Explain why water moves toward the side with more dissolved in it', at: '2026-12-12T09:00:00.000Z' };
const goalRow = (document) => texts(document, '.home-desk-goal .home-desk-row > span');

test('an unfinished page goal is the top card for a learner with no maps, in their own words, with one key back', () => {
	const document = render([], { open });
	assert.equal(document.querySelector('h1').textContent, 'Pick up where you left off');
	assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'From your page');
	assert.equal(document.querySelector('.home-desk-room').textContent, open.goal);
	assert.deepEqual(texts(document, '.home-desk-action button .ink-key-label'), ['Continue']);
	assert.equal(document.querySelectorAll('.home-desk-card').length, 1);
	assert.equal(document.querySelector('.home-desk-goal'), null, 'the goal shows once');
	assert.equal(document.querySelector('.home-desk-maps'), null);
});

// Jon, 2026-12-25: "let the goal take the top card when no check is due".
test('with no check due the goal leads, whenever the map was last answered, and the map moves below without its earned line', () => {
	const checkAt = new Date(2026, 11, 14, 20).toISOString();
	const earnedAt = (lastActiveAt) => map('Osmosis', { lastActiveAt, nextCheckAt: checkAt, next: { id: 'page-1', title: 'Why a cell swells', canDo: 'Explain why a cell swells',
		here: true, checkAt, earned: 'Right on your own. 2 more checks like this clear this room.' } });
	for (const lastActiveAt of ['2026-12-11T00:00:00.000Z', open.at, '2026-12-12T10:00:00.000Z']) {
		const document = render([earnedAt(lastActiveAt)], { open });
		assert.equal(document.querySelector('h1').textContent, 'Pick up where you left off');
		assert.equal(document.querySelector('.home-desk-room').textContent, open.goal);
		assert.ok(!document.body.textContent.includes('Right on your own'), 'the earned line belongs to a map that leads');
		assert.equal(document.querySelector('.home-desk-check'), null);
		assert.equal(document.querySelector('.home-desk-eyebrow').textContent, 'From your page');
		assert.deepEqual(texts(document, '.home-desk-action button .ink-key-label'), ['Continue']);
		assert.equal(document.querySelector('.home-desk-goal'), null, 'the goal shows once');
		assert.deepEqual(texts(document, '.home-desk-map-title'), ['Osmosis']);
		assert.equal(document.querySelector('#home-desk-maps').textContent, 'Maps you started', 'not the words on the key below it');
	}
	assert.deepEqual(texts(render([earnedAt(open.at)]), '.home-desk-check'), ['Right on your own. 2 more checks like this clear this room. Check from memory tomorrow at 8\u00a0PM.']);
});

test('a check that is due stays on top: the goal is one row under it, however new it is', () => {
	const rooms = [due('Base case', '2026-12-08T12:00:00.000Z'), due('Counts', '2026-12-09T12:00:00.000Z')];
	const maps = [map('Recursion', { due: rooms })];
	const document = render(maps, { open });
	assert.equal(document.querySelector('.home-desk-room').textContent, 'Base case');
	assert.equal(document.querySelector('h1').textContent, render(maps).querySelector('h1').textContent, 'the heading is the card\'s');
	assert.deepEqual(texts(document, '#home-desk-goal'), ['Not finished yet']);
	assert.deepEqual(goalRow(document), [open.goal, 'From your page']);
	assert.deepEqual(texts(render([map('Recursion', { due: rooms }), map('Older')], { open }), '#home-desk-maps'), ['Your other maps'], 'a map leads, so the others are other maps');
	assert.equal(render([map('Recursion', { due: rooms })]).querySelector('.home-desk-goal'), null, 'no goal, no row');
});
