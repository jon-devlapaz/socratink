import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { drawMap } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { MapRail } from '../src/ui/map-rail.tsx';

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
