import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { OpenSkillMap } from '../src/ui/chat-markdown.tsx';
import { ActiveTurn, RoomCheck } from '../src/ui/turn-view.tsx';

// Onboarding, 2026-12-18: a room ended on "That was the last written question" and the map key, and nothing said when
// the learner should come back. Under the ending, one line names the room's own check time; a guest is told the map
// lives only in this browser session until they sign in.
const item = { role: 'Assistant', text: 'Yes, that holds.\n\nThat was the last written question.', submissionId: 's1' };
function render(check, roomDone = true) {
	const turn = createElement(ActiveTurn, { item, roomDone, onQuestionnaireSubmit() {} });
	const html = renderToStaticMarkup(createElement(OpenSkillMap.Provider, { value: () => {} },
		createElement(RoomCheck.Provider, { value: check }, turn)));
	return new JSDOM(`<body>${html}</body>`).window.document;
}
const at = new Date(Date.now() + 26 * 3_600_000).toISOString();

test('a room that ended says when its check from memory opens, beside the map key', () => {
	const document = render({ title: 'Recursive step', at, guest: false });
	assert.match(document.querySelector('.turn-room-check').textContent,
		/^Recursive step · Check from memory (tomorrow|[A-Z][a-z]+day) at .+, on Home\.$/u);
	assert.ok(document.querySelector('#room-done-map'), 'the map key stays');
	assert.equal(document.querySelector('.turn-room-guest'), null, 'a signed-in learner is not asked to sign in');
});

test('a guest also gets a quiet way to keep the map, never a filled key', () => {
	const document = render({ title: 'Recursive step', at, guest: true });
	const guest = document.querySelector('.turn-room-guest');
	assert.equal(guest.textContent, 'Sign in to keep this map. You may lose it when this browser session ends.');
	assert.equal(guest.querySelector('a').getAttribute('href'), '/login.html');
});

test('no schedule, a check already due, or a reply that did not end the room: no line', () => {
	assert.equal(render(undefined).querySelector('.turn-room-check'), null);
	assert.equal(render({ title: 'Recursive step', at: new Date(Date.now() - 60_000).toISOString(), guest: true }).querySelector('.turn-room-check'), null);
	assert.equal(render({ title: 'Recursive step', at, guest: false }, false).querySelector('.turn-room-check'), null);
});
