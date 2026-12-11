import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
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

// Retro 2026-12-08: axe label-content-name-mismatch on the goal room the learner stood in. The node shows
// "Title / You are here", so its name must say those words first, or a voice user saying them misses the button.
test('a room name starts with the words the node shows', () => {
	assert.equal(roomLabel({ ...later, here: true, goal: true }), 'Recursive step, you are here, goal, no answers here yet');
	assert.match(roomLabel({ ...later, goal: true }, true), /^Recursive step, ready to check, goal/u);
});

// Mastery scope, 2026-12-11 ("the mastery level needs to be able to be seen by the user", founder; option A):
// room details say what is left to clear the room as the rules that clear it, and never print a level.
test('room details list what is left to clear the room, each rule marked done or not yet', () => {
	const result = recordCheck({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free' },
		{ map: drawn.value, checks: [], reveals: [], submissionId: 's0', callId: 'c0', turn: 0, at: new Date(Date.UTC(2026, 10, 30)).toISOString() });
	assert.equal(result.ok, true, JSON.stringify(result.problems));
	const answered = mapView(drawn.value, [result.value]);
	const doc = details(answered, answered.rooms.find((room) => room.id === 'base-case'));
	const row = doc.getElementById('skill-map-to-clear');
	assert.ok(row, 'the details have a To clear row');
	assert.deepEqual([...row.querySelectorAll('li')].map((item) => [item.textContent, item.hasAttribute('data-done')]), [
		['Right on your own, done', true], ['Recalled with no prompt, done', true], ['Right again on a later day, not yet', false]]);
	assert.match(row.textContent, /Answers with help do not count\.$/u);
	assert.ok(!/level/iu.test(doc.body.textContent), 'no level is shown');
	assert.equal(details(plain, plain.rooms.find((room) => room.id === 'write-recursion')).getElementById('skill-map-to-clear'), null,
		'the goal room shows no checklist until it is open');
});
