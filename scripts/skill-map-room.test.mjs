import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { drawMap } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { RoomDetails, roomLabel } from '../src/ui/skill-map.tsx';

const drawn = drawMap({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [
		{ from: 'base-case', to: 'recursive-step' },
		{ from: 'call-stack', to: 'recursive-step' },
		{ from: 'recursive-step', to: 'write-recursion' },
	],
});
assert.equal(drawn.ok, true, JSON.stringify(drawn.problems));
const plain = mapView(drawn.value, []);
const later = plain.rooms.find((room) => room.id === 'recursive-step');
assert.equal(later.state, 'later');

function details(map, room) {
	const html = renderToStaticMarkup(createElement(RoomDetails, { map, room, onPractice: async () => true }));
	return new JSDOM(`<body>${html}</body>`).window.document;
}

// UX dogfood item 8: the room the tutor had moved the learner into read "you are here, suggested later",
// and its details said to come back after rooms the learner had not cleared.
test('the room you are in is never also suggested for later', () => {
	const here = { ...later, here: true };
	const map = { ...plain, rooms: plain.rooms.map((room) => room.id === here.id ? here : { ...room, here: false }) };
	assert.equal(roomLabel(here), 'Recursive step, you are here, no answers here yet');
	assert.ok(!details(map, here).body.textContent.includes('Comes after'));
});

test('a room suggested later, away from the learner, still says what comes first', () => {
	assert.equal(roomLabel(later), 'Recursive step, suggested later, no answers here yet');
	assert.match(details(plain, later).body.textContent, /Comes afterBase case and Call stack/u);
});

test('practice names where it goes: a new conversation', () => {
	const button = details(plain, later).querySelector('#skill-map-practice');
	assert.equal(button?.textContent, 'Practice this room');
	assert.match(details(plain, later).body.textContent, /New conversation\. It counts on this map\./u);
});
