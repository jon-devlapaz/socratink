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
		{ id: 'moon', title: "The Moon's pull", canDo: 'Say what pulls on the ocean' },
		{ id: 'tides', title: 'Explain tides', canDo: 'Explain two high tides a day', goal: true },
	],
	doors: [{ from: 'moon', to: 'tides' }],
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
	assert.equal(doc.querySelector('.map-strip-room'), null, 'the strip gives the news its whole line');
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
