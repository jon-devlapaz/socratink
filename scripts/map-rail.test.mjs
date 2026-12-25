import assert from 'node:assert/strict';
import test from 'node:test';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { mapNews, mapView } from '../src/learning/skill-map-view.ts';
import { MapRail } from '../src/ui/map-rail.tsx';
import { pageGoal, pageMap } from './page-room-fixture.mjs';

const drawn = drawMap({
	goal: 'Explain why tides happen',
	rooms: [
		{ id: 'gravity', title: 'Gravity', canDo: 'Say what gravity does between two bodies' },
		{ id: 'moon', title: "The Moon's pull", canDo: 'Say what pulls on the ocean' },
		{ id: 'bulge', title: 'Two bulges', canDo: 'Explain why the ocean bulges on both sides' },
		{ id: 'tides', title: 'Explain tides', canDo: 'Explain two high tides a day', goal: true },
	],
	doors: [{ from: 'gravity', to: 'moon' }, { from: 'moon', to: 'bulge' }, { from: 'bulge', to: 'tides' }],
});
assert.equal(drawn.ok, true);
const view = mapView(drawn.value, []);

function render(props) {
	const html = renderToStaticMarkup(createElement(MapRail, { map: view, onOpen() {}, ...props }));
	return new JSDOM(`<body>${html}</body>`).window.document;
}

// UX dogfood item 7: the map arrived mid-conversation with only a ring on the ink dot to say so.
test('a map the learner has not opened says it is ready, on the rail, the strip and to a screen reader', () => {
	const doc = render({ ready: true });
	assert.equal(doc.querySelector('.map-rail-ready')?.textContent, 'Your map is ready');
	assert.equal(doc.querySelector('.map-strip-ready')?.textContent, 'Your map is ready');
	assert.equal(doc.querySelector('.map-strip-room'), null, 'the strip gives the ready note its whole line');
	for (const button of doc.querySelectorAll('button')) {
		assert.match(button.getAttribute('aria-label'), /^Your map is ready\. Open your full map\./u);
	}
});

test('once opened, the rail and strip go back to the room', () => {
	const doc = render({ ready: false });
	assert.equal(doc.querySelector('.map-rail-ready'), null);
	assert.equal(doc.querySelector('.map-strip-ready'), null);
	assert.ok(doc.querySelector('.map-strip-room')?.textContent);
	for (const button of doc.querySelectorAll('button')) {
		assert.match(button.getAttribute('aria-label'), /^Open your full map\./u);
	}
});

test('room news takes the strip back from the ready note, and the rail keeps both', () => {
	const doc = render({ ready: true, news: { roomId: 'moon', text: 'Last answer: with help' } });
	assert.equal(doc.querySelector('.map-strip-ready'), null);
	assert.equal(doc.querySelector('.map-strip-room')?.textContent, "The Moon's pull");
	assert.equal(doc.querySelector('.map-strip-news')?.textContent, 'with help');
	assert.equal(doc.querySelector('.map-rail-ready')?.textContent, 'Your map is ready');
});

// Fable dogfood 2026-12-06: the strip read "Write a recursion with help" (the last room) while the learner
// was in Recursive step, because the grader filed one answer there.
test('the strip names the room in work, and news from another room stays on the rail', () => {
	const inGravity = mapView(drawn.value, [], 'gravity');
	const html = renderToStaticMarkup(createElement(MapRail, { map: inGravity, onOpen() {}, news: { roomId: 'bulge', text: 'Last answer: with help' } }));
	const doc = new JSDOM(`<body>${html}</body>`).window.document;
	assert.equal(doc.querySelector('.map-strip-room')?.textContent, 'Gravity');
	assert.equal(doc.querySelector('.map-strip-news'), null);
	const here = renderToStaticMarkup(createElement(MapRail, { map: inGravity, onOpen() {}, news: { roomId: 'gravity', text: 'Last answer: on your own' } }));
	assert.equal(new JSDOM(`<body>${here}</body>`).window.document.querySelector('.map-strip-news')?.textContent, 'on your own');
});

const past = '2020-01-01T00:00:00Z';
const future = '2100-01-01T00:00:00Z';
function scheduled(...dates) {
	const map = mapView(drawn.value, [], 'gravity');
	return { ...map, rooms: map.rooms.map((room, i) => ({ ...room, nextCheckAt: dates[i] })) };
}

function checkCue(doc, words) {
	for (const selector of ['.map-rail', '.map-strip']) {
		const button = doc.querySelector(selector);
		assert.ok(button.textContent.includes(words), selector);
		assert.ok(button.getAttribute('aria-label').includes(words), `${selector} accessible name`);
	}
}

test('the map button counts only due rooms, including when the map is new', () => {
	checkCue(render({ map: scheduled(past, future) }), '1 room ready to check');
	checkCue(render({ map: scheduled(past, past), ready: true }), '2 rooms ready to check');
	const doc = render({ map: scheduled('bad date', future) });
	assert.doesNotMatch(doc.body.innerHTML, /ready to check/i);
	assert.equal(doc.querySelector('.map-strip-room').textContent, 'Gravity');
});

test('current feedback keeps the phone line while the rail and both labels give the count', () => {
	const doc = render({ map: scheduled(future, past), news: { roomId: 'gravity', text: 'Last answer: with help' } });
	assert.equal(doc.querySelector('.map-strip-news').textContent, 'with help');
	assert.doesNotMatch(doc.querySelector('.map-strip').textContent, /ready to check/);
	assert.match(doc.querySelector('.map-rail').textContent, /1 room ready to check/);
	for (const button of doc.querySelectorAll('button')) assert.match(button.ariaLabel, /1 room ready to check/);
});

test('returning to an unchanged map replaces old phone news with newly due checks until fresh feedback', (t) => {
	const { window } = new JSDOM('<div id="root"></div>', { pretendToBeVisual: true });
	const { document } = window;
	Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
	const root = createRoot(document.querySelector('#root'));
	t.after(() => {
		act(() => root.unmount());
		window.close();
		delete globalThis.window;
		delete globalThis.document;
		delete globalThis.IS_REACT_ACT_ENVIRONMENT;
	});
	const map = scheduled(future, past);
	const update = (text) => act(() => root.render(createElement(MapRail, { map, news: { roomId: 'gravity', text }, onOpen: assert.fail })));
	const clock = t.mock.method(Date, 'now', () => Date.parse(past) - 86400000);
	update('Last answer: with help');
	assert.doesNotMatch(document.body.innerHTML, /ready to check/);
	clock.mock.mockImplementation(() => Date.parse(past));
	const visibility = (state) => {
		Object.defineProperty(document, 'visibilityState', { configurable: true, value: state });
		act(() => { document.dispatchEvent(new window.Event('visibilitychange')); });
	};
	visibility('hidden');
	assert.doesNotMatch(document.body.innerHTML, /ready to check/);
	visibility('visible');
	checkCue(document, '1 room ready to check');
	update('Last answer: on your own');
	assert.equal(document.querySelector('.map-strip-news').textContent, 'on your own');
});

// Failure case: a room from the learner's own page was announced as "Your map is ready", and the rail said its name twice.
const lone = mapView(pageMap(), [], 'page-1');

test('a one-room map is named, not announced', () => {
	const doc = render({ map: lone, ready: true });
	assert.equal(doc.querySelector('.map-strip-ready, .map-rail-ready, .map-rail-title'), null);
	assert.equal(doc.querySelector('.map-strip-room')?.textContent, pageGoal);
	assert.equal(doc.querySelector('.map-rail').textContent, pageGoal, 'the rail says the name once');
	for (const button of doc.querySelectorAll('button')) {
		assert.equal(button.getAttribute('aria-label'), `Open your full map. You are in ${pageGoal}.`);
	}
});

/** A page room whose explain question was answered right, with help, on 1 December, and the news of that answer. */
const answeredAt = new Date(2026, 11, 1, 15);
function answeredPageRoom() {
	const made = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: false, aided: true, result: 'correct', response: 'free' },
		{ map: pageMap(), checks: [], reveals: [], submissionId: 's', callId: 'c', turn: 3, at: answeredAt.toISOString() });
	assert.equal(made.ok, true, JSON.stringify(made.problems));
	const map = mapView(pageMap(), [made.value], 'page-1');
	return { map, news: mapNews(lone, map) };
}
const eventLine = 'Answered with help. Comes back tomorrow.';

test('a one-room map\'s news sits beside its name, and says what happened and when it comes back', (t) => {
	t.mock.method(Date, 'now', () => answeredAt.getTime() + 60_000);
	const doc = render({ ...answeredPageRoom(), ready: true });
	assert.equal(doc.querySelector('.map-strip-text').textContent, `${pageGoal}${eventLine}`);
	assert.equal(doc.querySelector('.map-rail').textContent, `${pageGoal}${eventLine}`);
	for (const button of doc.querySelectorAll('button')) {
		assert.ok(button.getAttribute('aria-label').endsWith(`${pageGoal}: ${eventLine}`), 'the spoken label ends on one full stop');
	}
});

// Failure case: a tab left open past midnight, or a check on another day, still says "Comes back tomorrow."
test('a page room\'s news makes no promise it cannot keep', (t) => {
	t.mock.method(Date, 'now', () => answeredAt.getTime() + 60_000);
	const { map, news } = answeredPageRoom();
	for (const nextCheckAt of [new Date(2026, 11, 1, 20).toISOString(), new Date(2026, 11, 3, 0, 5).toISOString(), undefined]) {
		const doc = render({ map: { ...map, rooms: [{ ...map.rooms[0], nextCheckAt }] }, news });
		assert.equal(doc.querySelector('.map-strip-text').textContent, `${pageGoal}with help`);
		assert.equal(doc.querySelector('.map-rail').textContent, `${pageGoal}Last answer: with help`);
		assert.ok(doc.querySelector('.map-strip').getAttribute('aria-label').endsWith(`${pageGoal}: Last answer: with help.`));
	}
});

test('a one-room map still says when its check is ready', () => {
	checkCue(render({ map: { ...lone, rooms: [{ ...lone.rooms[0], nextCheckAt: past }] }, ready: true }), '1 room ready to check');
});
