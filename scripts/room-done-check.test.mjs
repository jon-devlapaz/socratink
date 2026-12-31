import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { OpenSkillMap } from '../src/ui/chat-markdown.tsx';
import { visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';
import { ActiveTurn, PageRoom, RoomCheck } from '../src/ui/turn-view.tsx';

// Onboarding, 2026-12-18: a room ended on "That was the last written question" and the map key, and nothing said when
// the learner should come back. Under the ending, one line names the room's own check time; a guest is told the map
// lives only in this browser until they sign in.
const item = { role: 'Assistant', text: 'Yes, that holds.\n\nThat was the last written question for now.', submissionId: 's1' };
function render(check, roomDone = true, ...room) {
	room = room.length ? room[0] : 'Recursive step';
	const turn = createElement(ActiveTurn, { item, roomDone, room, onQuestionnaireSubmit() {} });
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
	assert.equal(guest.textContent, 'Sign in to keep this map. Until then it is only in this browser, and clearing cookies loses it.');
	assert.equal(guest.querySelector('a').getAttribute('href'), '/login.html');
});

test('no schedule, a check already due, or a reply that did not end the room: no line', () => {
	assert.equal(render(undefined).querySelector('.turn-room-check'), null);
	assert.equal(render({ title: 'Recursive step', at: new Date(Date.now() - 60_000).toISOString(), guest: true }).querySelector('.turn-room-check'), null);
	assert.equal(render({ title: 'Recursive step', at, guest: false }, false).querySelector('.turn-room-check'), null);
});

// Audit thread, 2026-12-18: the map's "here" room can be another room than the one this conversation is on (a graded
// free-tutor answer can move it). The line names only the room that just ended, never another room's time.
test('the line shows only when the map\'s room is the room this conversation ended', () => {
	assert.equal(render({ title: 'Recursive step', at, guest: false }, true, 'Base case').querySelector('.turn-room-check'), null);
	assert.equal(render({ title: 'Recursive step', at, guest: false }, true, undefined).querySelector('.turn-room-check'), null);
});

// One room, 2026-12-24: the first chat of a room from the learner's own page carries no room mark. Its map has that one
// room and was drawn here (endingCheck marks it `own`), so its ending says when the check opens too.
test('a page chat with no room mark shows its own room\'s check', () => {
	const own = { title: 'Explain why a cell swells in fresh water', at, guest: false, own: true };
	const document = render(own, true, undefined);
	assert.match(document.querySelector('.turn-room-check')?.textContent ?? '',
		/^Explain why a cell swells in fresh water · Check from memory (tomorrow|[A-Z][a-z]+day) at .+, on Home\.$/u);
	assert.ok(document.querySelector('.turn-room-check + .turn-map-link #room-done-map'), 'the line sits above the map key');
	assert.equal(render({ ...own, guest: true }, true, undefined).querySelector('.turn-room-guest')?.textContent,
		'Sign in to keep this map. Until then it is only in this browser, and clearing cookies loses it.');
	assert.equal(render(own, false, undefined).querySelector('.turn-room-check'), null, 'once the learner writes again the line goes');
	assert.equal(render({ ...own, at: new Date(Date.now() - 60_000).toISOString() }, true, undefined).querySelector('.turn-room-check'), null);
});

// One room, 2026-12-24: on a phone "Open your map" fell behind the answer box, under the guest's sign-in line. In a room from
// the learner's own page the key comes before that line; every other room keeps its order.
test('in a page room the map key comes before the guest line, and only there', () => {
	const order = (page, practice) => {
		const turn = createElement(ActiveTurn, { item, roomDone: true, room: 'Recursive step', practice, onQuestionnaireSubmit() {} });
		const html = renderToStaticMarkup(createElement(OpenSkillMap.Provider, { value: () => {} }, createElement(PageRoom.Provider, { value: page },
			createElement(RoomCheck.Provider, { value: { title: 'Recursive step', at, guest: true } }, turn))));
		return [...new JSDOM(`<body>${html}</body>`).window.document.querySelectorAll('.turn > p')].map((line) => line.className);
	};
	assert.deepEqual(order(true), ['turn-room-check', 'turn-map-link', 'turn-room-guest']);
	assert.deepEqual(order(true, true), ['turn-practice', 'turn-room-check', 'turn-map-link', 'turn-room-guest']);
	assert.deepEqual(order(false), ['turn-room-check', 'turn-room-guest', 'turn-map-link']);
});

// Failure case: a learner passed a later check in their page's room, and the ending said only when the next one opens.
test('the ending says what a pass earned above the check time, never in practice or before the grade', async () => {
	const words = 'Right on your own. 2 more checks like this clear this room.';
	const check = { title: 'Recursive step', at, guest: false, earned: words, lastTried: '2026-12-24T12:00:00.000Z' };
	const ending = render(check, true);
	assert.equal(ending.querySelector('.turn-room-earned')?.textContent, words);
	assert.ok(ending.querySelector('.turn-room-earned + .turn-room-check + .turn-map-link'));
	assert.equal(render({ ...check, earned: undefined }).querySelector('.turn-room-earned'), null);
	assert.equal(render(check, true, 'Base case').querySelector('.turn-room-earned'), null, 'another room');
	const once = (props) => new JSDOM(renderToStaticMarkup(createElement(RoomCheck.Provider, { value: check },
		createElement(ActiveTurn, { item, roomDone: true, room: 'Recursive step', onQuestionnaireSubmit() {}, ...props })))).window.document;
	const practice = once({ practice: true });
	assert.ok(practice.querySelector('.turn-room-check'));
	assert.equal(practice.querySelector('.turn-room-earned'), null, 'practice earns nothing');
	assert.equal(once({ dealt: true }).querySelector('.turn-room-earned'), null, 'a live ending waits for its grade');
});

// Swarm walk, 2026-12-26: a room's ending named the next check but not that the room was still to clear, so a learner could
// leave thinking they were done. The status comes from the map (endingCheck), and is said once.
test('the ending says a room is not cleared yet, until it is, and never beside what a pass earned', () => {
	const words = (check, roomDone = true) => render({ title: 'Recursive step', at, guest: false, ...check }, roomDone).querySelector('.turn-room-check').textContent;
	const open = /^Recursive step · Not cleared yet\. Check from memory (tomorrow|[A-Z][a-z]+day) at .+, on Home\.$/u;
	assert.match(words({ uncleared: true }), open);
	assert.match(words({}), /^Recursive step · Check from memory /u, 'a cleared room');
	const earned = 'Right on your own. 2 more checks like this clear this room.';
	assert.match(words({ uncleared: true, earned }), /^Recursive step · Check from memory /u, 'the line above already says what is left');
});

// Jon's first real chat, 2026-12-30: "the map button... it keeps popping up". The ending's lines came again under every later reply.
test('a reply after the ending says none of its lines again', () => {
	const later = render({ title: 'Recursive step', at, guest: true, uncleared: true, earned: 'Right on your own.' }, 'earlier');
	for (const line of ['.turn-room-earned', '.turn-room-check', '.turn-room-guest', '#room-done-map']) assert.equal(later.querySelector(line), null, line);
});

test('own never overrides a named room', () => {
	assert.equal(render({ title: 'Recursive step', at, guest: false, own: true }, true, 'Base case').querySelector('.turn-room-check'), null);
});

test('the own line waits for the grade', async () => {
	const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true });
	const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
	const saved = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
	try {
		const { act } = await import('react');
		const { createRoot } = await import('react-dom/client');
		const line = () => dom.window.document.querySelector('.turn-room-check');
		const view = (check) => createElement(RoomCheck.Provider, { value: check },
			createElement(ActiveTurn, { item, roomDone: true, dealt: true, onQuestionnaireSubmit() {} }));
		const graded = { title: 'Page room', at, guest: false, lastTried: '2026-12-24T12:05:00.000Z', own: true };
		// Day one: the map holds no time at all until the grade lands. Later: it holds the time the answer before set.
		for (const before of [undefined, { ...graded, lastTried: '2026-12-24T12:00:00.000Z' }]) {
			const root = createRoot(dom.window.document.getElementById('root'));
			await act(async () => root.render(view(before)));
			assert.equal(line(), null, 'no time before the grade');
			await act(async () => root.render(view(graded)));
			assert.ok(line(), 'the grade brings the time');
			await act(async () => root.unmount());
		}
	} finally {
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
		}
	}
});

// Audit thread, 2026-12-18: the ending lands before its answer is graded, so the map still holds the old check time.
// On a live reply the line waits until the room's latest answer changes, then shows the new time.
test('on a live ending, the line waits for the answer\'s grade and then shows the new time', async () => {
	const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true });
	const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
	const saved = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
	try {
		const { act } = await import('react');
		const { createRoot } = await import('react-dom/client');
		const root = createRoot(dom.window.document.getElementById('root'));
		const view = (check) => createElement(OpenSkillMap.Provider, { value: () => {} },
			createElement(RoomCheck.Provider, { value: check }, createElement(ActiveTurn, { item, roomDone: true, room: 'Base case', dealt: true, onQuestionnaireSubmit() {} })));
		const old = { title: 'Base case', at, guest: false, lastTried: '2026-12-18T06:00:00.000Z' };
		await act(async () => root.render(view(old)));
		assert.equal(dom.window.document.querySelector('.turn-room-check'), null, 'the old time is not shown');
		const later = new Date(Date.now() + 48 * 3_600_000).toISOString();
		await act(async () => root.render(view({ ...old, at: later, lastTried: '2026-12-18T06:05:00.000Z' })));
		assert.ok(dom.window.document.querySelector('.turn-room-check'), 'the graded answer brings the new time');
		await act(async () => root.unmount());
	} finally {
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
		}
	}
});

test('a reply after the ending never brings the line or the key back, also when the ending\'s grade lands late', async () => {
	const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true });
	const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
	const saved = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
	try {
		const { act } = await import('react');
		const { createRoot } = await import('react-dom/client');
		const line = () => dom.window.document.querySelector('.turn-room-check');
		const check = { title: 'Base case', at, guest: false, lastTried: '2026-12-18T06:00:00.000Z' };
		const view = (now, roomDone) => createElement(OpenSkillMap.Provider, { value: () => {} }, createElement(RoomCheck.Provider, { value: now },
			createElement(ActiveTurn, { key: String(roomDone), item: { role: 'Assistant', text: 'You are welcome.' }, roomDone, room: 'Base case', dealt: true, onQuestionnaireSubmit() {} })));
		const root = createRoot(dom.window.document.getElementById('root'));
		const key = () => dom.window.document.querySelector('#room-done-map');
		await act(async () => root.render(view(check, true)));
		assert.ok(key(), 'the ending offers the map');
		assert.equal(line(), null, 'the ending is not graded yet, so the old time stays back');
		await act(async () => root.render(view(check, 'earlier')));
		assert.equal(key(), null, 'a later reply');
		await act(async () => root.render(view({ ...check, lastTried: '2026-12-18T06:05:00.000Z' }, 'earlier')));
		assert.equal(line(), null, 'the grade lands under a later reply');
		assert.equal(key(), null);
		await act(async () => root.unmount());
	} finally {
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
		}
	}
});

// Practice rule 2 (PR 587): a practice answer stores no check, so the room's latest answer never changes and the line
// would wait forever. A visit the server stored as practice (PR 588) shows the stored time at once: it cannot move.
test('on a practice visit the line shows the stored time at once, because practice does not move it', async () => {
	const dom = new JSDOM('<!doctype html><body><div id="root"></div></body>', { pretendToBeVisual: true });
	const globals = { window: dom.window, document: dom.window.document, navigator: dom.window.navigator, IS_REACT_ACT_ENVIRONMENT: true };
	const saved = Object.fromEntries(Object.keys(globals).map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
	for (const [key, value] of Object.entries(globals)) Object.defineProperty(globalThis, key, { value, configurable: true, writable: true });
	try {
		const { act } = await import('react');
		const { createRoot } = await import('react-dom/client');
		const root = createRoot(dom.window.document.getElementById('root'));
		const check = { title: 'Base case', at, guest: false, lastTried: '2026-12-18T06:00:00.000Z' };
		const view = (practice) => createElement(OpenSkillMap.Provider, { value: () => {} },
			createElement(RoomCheck.Provider, { value: check }, createElement(ActiveTurn, { item, roomDone: true, room: 'Base case', practice, dealt: true, onQuestionnaireSubmit() {} })));
		await act(async () => root.render(view(true)));
		assert.ok(dom.window.document.querySelector('.turn-room-check'), 'practice: the stored time shows');
		await act(async () => root.unmount());
		const study = createRoot(dom.window.document.getElementById('root'));
		await act(async () => study.render(view(false)));
		assert.equal(dom.window.document.querySelector('.turn-room-check'), null, 'study: still waits for the grade');
		await act(async () => study.unmount());
	} finally {
		for (const [key, descriptor] of Object.entries(saved)) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor); else delete globalThis[key];
		}
	}
});

// Fable audit, 2026-12-19: practice said so only in its opening. After one answer the opening folded into "1 earlier
// step", the tutor said "Yes, that holds.", and nothing on screen said the answer did not count.
test('in a practice visit every tutor reply says it is practice; a study visit says nothing', () => {
	const line = (practice, roomDone = false) => new JSDOM(`<body>${renderToStaticMarkup(createElement(ActiveTurn,
		{ item: { role: 'Assistant', text: 'Yes, that holds.', submissionId: 's2' }, roomDone, room: 'Base case', practice, onQuestionnaireSubmit() {} }))}</body>`)
		.window.document.querySelector('.turn-practice')?.textContent;
	assert.equal(line(true), 'Practice. Answers here don\u2019t count.');
	assert.equal(line(true, true), 'Practice. Answers here don\u2019t count.');
	assert.equal(line(false), undefined);
	const learner = new JSDOM(`<body>${renderToStaticMarkup(createElement(ActiveTurn,
		{ item: { role: 'You', text: 'you stop at n equals zero', submissionId: 's3' }, room: 'Base case', practice: true, onQuestionnaireSubmit() {} }))}</body>`).window.document;
	assert.equal(learner.querySelector('.turn-practice'), null, 'the learner\'s own words carry no line');
});

// First-encounter walk, 2026-12-30: a typed goal with no line on the page lost its written question, its Keep and its check, and nothing said so.
test('the reply to a goal the page has no line for says the chat ends without a question to keep', () => {
	const line = (item) => new JSDOM(`<body>${renderToStaticMarkup(createElement(ActiveTurn, { item, onQuestionnaireSubmit() {} }))}</body>`)
		.window.document.querySelector('.turn-practice')?.textContent;
	const say = (role, text, metadata) => ({ role, display: 'visible', submissionId: '1', parts: [{ type: 'text', text, state: 'done' }], ...(metadata && { metadata }) });
	const reply = (metadata) => visibleTurnsFromHistory({ settlements: [{ submissionId: '1', outcome: 'completed' }],
		messages: [say('user', 'Say why tides come twice a day'), say('assistant', 'What do you think pulls the water?', metadata)] }).at(-1);
	assert.match(line(reply({ noLine: true })), /won\u2019t end with a question to keep/u);
	assert.equal(line(reply()), undefined);
});
