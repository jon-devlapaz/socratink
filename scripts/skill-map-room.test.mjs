import assert from 'node:assert/strict';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { JSDOM } from 'jsdom';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { MapRail } from '../src/ui/map-rail.tsx';
import { legendKeys } from '../src/ui/skill-map-layout.ts';
import { RoomDetails, roomLabel } from '../src/ui/skill-map.tsx';
import { pageMap } from './page-room-fixture.mjs';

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

// Fable audit, 2026-12-19: a placement "I don't know yet" sat in the Answers line as "not there yet", beside answers the
// learner gave in the room, and a room placement called solid showed every step to clear undone with no reason given.
test('placement answers say where they were given, and that placement does not count', () => {
	const at = new Date(Date.UTC(2026, 10, 30)).toISOString();
	const placement = (roomId, result, extra = {}) => recordCheck({ roomId, kind: 'placement', unprompted: true, aided: false, result, response: 'free', ...extra },
		{ map: drawn.value, checks: [], reveals: [], submissionId: `p-${roomId}`, callId: `c-${roomId}`, turn: 0, at });
	const checks = [placement('base-case', 'correct'), placement('call-stack', 'wrong', { dontKnow: true }), placement('recursive-step', 'partial')]
		.map((made) => { assert.equal(made.ok, true, JSON.stringify(made.problems)); return made.value; });
	const view = mapView(drawn.value, checks);
	const answers = (id) => details(view, view.rooms.find((room) => room.id === id));
	assert.equal(answers('base-case').getElementById('skill-map-answers').textContent, '1 right at the start');
	assert.equal(answers('call-stack').getElementById('skill-map-answers').textContent, '1 new at the start');
	assert.equal(answers('recursive-step').getElementById('skill-map-answers').textContent, '1 partly there at the start');
	assert.equal(answers('base-case').getElementById('skill-map-placement')?.textContent, 'Your first answers show where to start. They don\'t count.');
	assert.equal(details(plain, plain.rooms.find((room) => room.id === 'base-case')).getElementById('skill-map-placement'), null, 'no placement, no line');
});

test('a right pick that earns no credit says so, and says what would count', () => {
	const pick = (extra = {}) => {
		const made = recordCheck({ roomId: 'base-case', kind: 'recall', unprompted: false, aided: false, result: 'correct', response: 'card', ...extra },
			{ map: drawn.value, checks: [], reveals: [], submissionId: 's', callId: 'c', turn: 1, at: new Date(Date.UTC(2026, 10, 30)).toISOString() });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		const view = mapView(drawn.value, [made.value]);
		return details(view, view.rooms.find((room) => room.id === 'base-case'));
	};
	assert.equal(pick().getElementById('skill-map-answers').textContent, '1 picked right');
	assert.equal(pick().getElementById('skill-map-picked').textContent, 'A right pick counts only with a sound reason.');
	assert.equal(pick({ reasoned: true }).getElementById('skill-map-answers').textContent, '1 on your own');
	assert.equal(pick({ reasoned: true }).getElementById('skill-map-picked'), null);
});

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
	assert.match(details(plain, later).body.textContent, /Comes after Base case and Call stack\./u);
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
		['Right on your own, done', true], ['Written from memory, no hint, done', true], ['Right again on a later day, not yet', false]]);
	// The help rule shows once, where help happened (map page redesign, 2026-12-17), not under every checklist.
	assert.ok(!/Only a later check from memory counts/u.test(doc.body.textContent), 'no help rule in a room with no help');
	const helped = { ...answered.rooms.find((room) => room.id === 'base-case'), helped: true };
	assert.match(details(answered, helped).querySelector('.skill-map-helped').textContent, /^You practiced here with the tutor\. Only a later check from memory counts\.$/u);
	assert.ok(!/level/iu.test(doc.body.textContent), 'no level is shown');
	assert.equal(details(plain, plain.rooms.find((room) => room.id === 'write-recursion')).getElementById('skill-map-to-clear'), null,
		'the goal room shows no checklist until it is open');
});

// Failure case: the rail says "First answer saved. Comes back tomorrow." and the map page, one tap away, says only that the
// answer does not count.
test('a page room\'s day-one line is the event, and its rule moves to To clear', (t) => {
	const day = (n) => new Date(2026, 11, n, 15);
	const lines = (now, ...answers) => {
		t.mock.method(Date, 'now', () => now.getTime());
		const checks = answers.map((fields, turn) => {
			const made = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: false, aided: true, result: 'correct', response: 'free', ...fields },
				{ map: pageMap(), checks: [], reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn, at: day(1 + turn).toISOString() });
			assert.equal(made.ok, true, JSON.stringify(made.problems));
			return made.value;
		});
		const view = mapView(pageMap(), checks, 'page-1');
		const doc = details(view, view.rooms[0]);
		assert.ok(!/Only a later check from memory counts/u.test(details(view, { ...view.rooms[0], helped: false }).body.textContent), 'no help rule in a room with no help');
		return [doc.querySelector('.skill-map-first, .skill-map-helped').textContent, doc.querySelector('#skill-map-to-clear .skill-map-quiet')?.textContent];
	};
	for (const answer of [{}, { result: 'partial' }, { result: 'wrong' }, { result: 'wrong', dontKnow: true }]) {
		assert.deepEqual(lines(day(1), answer), ['First answer saved. Comes back tomorrow.', 'Your first answer does not count. Checks from memory do.'], JSON.stringify(answer));
	}
	assert.deepEqual(lines(day(2), {}), ['Your first answer does not count. Checks from memory do.', undefined], 'the check opens today');
	assert.deepEqual(lines(day(2), {}, {}), ['You practiced here with the tutor. Only a later check from memory counts.', undefined], 'a later check with help');
});

/** A page room after these answers, each in its own chat and a day apart, the first stored as helped, as day one always is. */
function pageAfter(...answers) {
	const checks = answers.map((fields, turn) => {
		const made = recordCheck({ roomId: 'page-1', kind: 'explain', unprompted: false, aided: true, result: 'correct', response: 'free', ...fields },
			{ map: pageMap(), checks: [], reveals: [], submissionId: `s${turn}`, callId: `c${turn}`, turn: turn * 10, at: new Date(2026, 11, 1 + turn, 15).toISOString() });
		assert.equal(made.ok, true, JSON.stringify(made.problems));
		return made.value;
	});
	return mapView(pageMap(), checks, 'page-1');
}
const own = { aided: false, unprompted: true };

// Failure case: a learner passed a later check on their own, and the card, the map and the rail still said they had help.
test('after an answer on their own, no place on the map says the room had help, and later help brings it back', () => {
	const places = (view) => {
		const rail = new JSDOM(renderToStaticMarkup(createElement(MapRail, { map: view, onOpen() {} }))).window.document;
		return [details(view, view.rooms[0]).querySelector('.skill-map-helped')?.textContent, /had help/u.test(roomLabel(view.rooms[0])),
			legendKeys(view, new Set()).includes('help'), rail.querySelector('.skill-map-help') !== null];
	};
	const passed = pageAfter({}, own);
	assert.deepEqual(places(passed), [undefined, false, false, false]);
	assert.equal(details(passed, passed.rooms[0]).getElementById('skill-map-answers').textContent, '1 on your own, 1 first answer', 'the count stays');
	const told = pageAfter({}, own, { result: 'wrong', dontKnow: true });
	assert.deepEqual(places(told), ['You practiced here with the tutor. Only a later check from memory counts.', true, true, true]);
	const left = (view) => details(view, view.rooms[0]).querySelector('#skill-map-to-clear .skill-map-quiet')?.textContent;
	assert.deepEqual([left(passed), left(told)], Array(2).fill('Up to 2 more right answers on your own clear it.'));
	assert.equal(left(pageAfter({}, own, own)), '1 more right answer on your own clears it.');
});

// Failure case: on day one the learner had just written from memory with no hint, beside an empty box that said so.
test('a page room\'s memory step says it is met at a later check; a library room\'s keeps its words', () => {
	const steps = (view) => [...details(view, view.rooms[0]).querySelectorAll('#skill-map-to-clear li')].map((item) => item.textContent);
	assert.deepEqual(steps(pageAfter({})), ['Right on your own, not yet', 'From memory at a later check, no hint, not yet', 'Right again on a later day, not yet']);
	assert.deepEqual(steps(plain), ['Right on your own, not yet', 'Written from memory, no hint, not yet', 'Right again on a later day, not yet']);
});

test('a due opening stays in the room and asks for a request, not a fixed answer', async (t) => {
	const { fetchOpening } = await import('../src/ui/client/discovery.ts');
	const { RoomOpening } = await import('../src/ui/room-opening.tsx');
	const opening = { move: 'due', roomTitle: 'Base case' };
	t.mock.method(globalThis, 'fetch', async () => Response.json({ opening }));
	assert.deepEqual(await fetchOpening('learner:practice'), opening);
	const html = renderToStaticMarkup(createElement(RoomOpening, { room: opening, opening, said: 'Old answer' }));
	const doc = new JSDOM(html).window.document;
	assert.match(doc.body.textContent, /send.*check/i);
	assert.doesNotMatch(doc.body.textContent, /Old answer|By the end/);
	assert.equal(doc.querySelector('#room-opening-question'), null);
});

test('Check this room seeds an editable request without the goal and keeps Home hidden while loading', async (t) => {
	const { seedRoomPractice, mountChatDraft, roomStart } = await import('../src/ui/client/chat-draft.ts');
	const { window } = new JSDOM('<textarea></textarea>', { url: 'https://example.test' });
	for (const key of ['sessionStorage', 'localStorage']) {
		const before = Object.getOwnPropertyDescriptor(globalThis, key);
		Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
		t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
	}
	t.mock.method(performance, 'getEntriesByType', () => [{ type: 'reload' }]);
	const room = { ...plain.rooms[0], visited: true, nextCheckAt: '2026-12-10T00:00:00Z' };
	const view = { ...plain, rooms: [room] };
	const input = window.document.querySelector('textarea');
	seedRoomPractice('due', view, room, Date.parse(room.nextCheckAt));
	assert.deepEqual(roomStart('due'), { roomTitle: room.title, canDo: '' });
	mountChatDraft(input, 'due');
	assert.equal(input.value, '', 'the room asks its question, so nothing is written for the learner');
	input.value = 'It stops at the base case.';
	input.dispatchEvent(new window.Event('input'));
	assert.equal(window.sessionStorage.getItem('socratink-chat-draft:due'), input.value);
	seedRoomPractice('ordinary', view, room, Date.parse(room.nextCheckAt) - 1);
	mountChatDraft(input, 'ordinary');
	assert.match(input.value, /By the end I want to name when a recursion stops/);
	assert.equal(roomStart('ordinary'), undefined);
});

// Preview, 2026-12-14: on a drafted map with answers, Practice and Home's Continue opened Home again. A drafted
// room has no authored opening, so the new conversation looked empty; the opener sat under the fold.
test('Practice and Continue on a room with no authored opening keep that room on screen, not Home', async (t) => {
	const { seedRoomPractice, seedNextRoom, practiceStart, roomStart } = await import('../src/ui/client/chat-draft.ts');
	const { window } = new JSDOM('', { url: 'https://example.test' });
	for (const key of ['sessionStorage', 'localStorage']) {
		const before = Object.getOwnPropertyDescriptor(globalThis, key);
		Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
		t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
	}
	const room = { ...plain.rooms[0], visited: true };
	const view = { ...plain, rooms: [room, ...plain.rooms.slice(1)] };
	seedRoomPractice('practice', view, room, 0);
	assert.deepEqual(practiceStart('practice'), { roomTitle: room.title, canDo: room.canDo });
	assert.equal(roomStart('practice'), undefined, 'no authored opening is promised');
	seedNextRoom('continue', { title: 'Write recursive functions' }, { id: room.id, title: room.title, canDo: room.canDo });
	assert.deepEqual(practiceStart('continue'), { roomTitle: room.title, canDo: room.canDo });
	const due = { ...room, nextCheckAt: '2026-12-10T00:00:00Z' };
	seedRoomPractice('due', { ...view, rooms: [due] }, due, Date.parse(due.nextCheckAt));
	assert.equal(practiceStart('due'), undefined, 'a check opens on its own room opening');
	assert.equal(practiceStart('nothing'), undefined);
});

// Phone dogfood, 2026-12-17: Home's Continue on a library room showed the room's written question with the machine
// sentence 'I want to practice "Call stack" from my map for Recursion. …' in the answer box, ready to send as the answer.
test('Practice and Continue on a room with an authored opening leave the answer box empty', async (t) => {
	const { seedRoomPractice, seedNextRoom, mountChatDraft, practiceStart, roomStart } = await import('../src/ui/client/chat-draft.ts');
	const { window } = new JSDOM('<textarea></textarea>', { url: 'https://example.test' });
	for (const key of ['sessionStorage', 'localStorage']) {
		const before = Object.getOwnPropertyDescriptor(globalThis, key);
		Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
		t.after(() => { if (before) Object.defineProperty(globalThis, key, before); else delete globalThis[key]; });
	}
	t.mock.method(performance, 'getEntriesByType', () => [{ type: 'reload' }]);
	const room = { ...plain.rooms[0], visited: true };
	const view = { ...plain, rooms: [room, ...plain.rooms.slice(1)] };
	const input = window.document.querySelector('textarea');
	seedNextRoom('continue', { title: 'Recursion' }, { id: room.id, title: room.title, canDo: room.canDo }, true);
	seedRoomPractice('practice', view, room, 0, true);
	for (const id of ['continue', 'practice']) {
		input.value = '';
		mountChatDraft(input, id);
		assert.equal(input.value, '', `${id}: the room shows its written question, so nothing is written for the learner`);
		assert.deepEqual(roomStart(id), { roomTitle: room.title, canDo: room.canDo }, `${id}: the room shows while its question loads`);
		assert.equal(practiceStart(id), undefined);
	}
});

// Phone dogfood, 2026-12-17: a room opened on its lesson, the learner answered right, and only the map said later that
// the answer was "with help". The room says the rule under the question, before the answer (PEDAGOGY.md rule 5).
// It shows before the learner can have read a word, so it says why the mark comes, never that they read (swarm, 2026-12-26).
test('a room that opens on its lesson or reading says that answers after it count as with help', async () => {
	const { RoomOpening } = await import('../src/ui/room-opening.tsx');
	const room = { roomTitle: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const hint = (opening, props = {}) => new JSDOM(renderToStaticMarkup(createElement(RoomOpening, { room, opening, ...props })))
		.window.document.querySelector('.room-opening-hint')?.textContent;
	const question = 'What does f(2) print, and why?';
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }), 'With help. Your answer is marked this way because the lesson comes first. Later, try without it.');
	assert.equal(hint({ ...room, move: 'finish', lesson: 'Each call waits.', question }), 'With help. Your answer is marked this way because the lesson comes first. Later, try without it.');
	const reading = { title: 'Utilitarianism', author: 'J. S. Mill', section: 'Chapter 2', url: 'https://example.test/mill', minutes: 5 };
	assert.equal(hint({ ...room, move: 'teach', reading, question }), 'With help. Your answer is marked this way because the reading comes first. Later, try without it.');
	assert.equal(hint({ ...room, move: 'ask', question }), undefined, 'a room that opens on its question had no help');
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }, { earlier: true }), undefined, 'not again once it is an earlier step');
});

// Prod dogfood, 2026-12-18: "Practice now" on Home reopened the finished room on the same lesson and question, saying
// only "Later, try from memory", and nothing said it was practice or when the check opens. A room whose own check is
// still ahead says so under the question; another room's time never shows.
test('a room opened for practice before its check says it is practice and when the check opens', async () => {
	const { RoomOpening } = await import('../src/ui/room-opening.tsx');
	const { RoomCheck } = await import('../src/ui/turn-view.tsx');
	const { checkTimeWords } = await import('../src/learning/skill-map-view.ts');
	const room = { roomTitle: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const at = new Date(Date.now() + 26 * 3_600_000).toISOString();
	const hint = (opening, check, props = {}) => new JSDOM(renderToStaticMarkup(createElement(RoomCheck.Provider, { value: check },
		createElement(RoomOpening, { room, opening, ...props })))).window.document.querySelector('.room-opening-hint')?.textContent;
	const question = 'What does f(2) print, and why?';
	const check = { title: 'Call stack', at, guest: false };
	const when = checkTimeWords(at, Date.now());
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }, check),
		`Practice, with help. Your answer is marked this way because the lesson comes first. Your check from memory still opens ${when}, on Home.`);
	// No lesson on screen: say only what is always true (audit thread, 2026-12-18: an answer here can count as unaided).
	assert.equal(hint({ ...room, move: 'ask', question }, check), `Practice. Your check from memory still opens ${when}, on Home.`);
	const soon = new Date(Date.now() + 5 * 3_600_000).toISOString();
	assert.equal(hint({ ...room, move: 'ask', question }, { ...check, at: soon }),
		`Practice. Your check from memory still opens ${checkTimeWords(soon, Date.now())}, on Home. Practicing now can make that check count as with help.`);
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }, { ...check, title: 'Base case' }),
		'With help. Your answer is marked this way because the lesson comes first. Later, try without it.', 'another room\'s check is not this room\'s');
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }, { ...check, at: new Date(Date.now() - 60_000).toISOString() }),
		'With help. Your answer is marked this way because the lesson comes first. Later, try without it.', 'a check already open is not ahead');
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question }, check, { earlier: true }), undefined);
});

// Dogfood, 2026-12-24: practice is help for 12 hours in every room, so a room from the learner's own page warns only when
// its check is that close, in a library room's words.
test('practice in a room from the learner\'s page warns about the check only when it is close, as a library room does', async () => {
	const { RoomOpening } = await import('../src/ui/room-opening.tsx');
	const { RoomCheck } = await import('../src/ui/turn-view.tsx');
	const { checkTimeWords } = await import('../src/learning/skill-map-view.ts');
	const goal = 'Explain why a cell swells in fresh water';
	const room = { roomTitle: goal, canDo: goal };
	const library = { ...room, move: 'ask', question: `Give it your best try, in your own words: ${goal}.`, mode: 'practice' };
	const hint = (opening, check) => new JSDOM(renderToStaticMarkup(createElement(RoomCheck.Provider, { value: check },
		createElement(RoomOpening, { room, opening })))).window.document.querySelector('.room-opening-hint')?.textContent;
	for (const opening of [{ ...library, page: true }, library]) {
		for (const [hours, warning] of [[72, ''], [26, ''], [5, ' Practicing now can make that check count as with help.']]) {
			const at = new Date(Date.now() + hours * 3_600_000).toISOString();
			assert.equal(hint(opening, { title: goal, at, guest: false }), `Practice. Your check from memory still opens ${checkTimeWords(at, Date.now())}, on Home.${warning}`);
		}
		assert.equal(hint(opening, undefined), 'Practice. This won\'t move your check.', 'its time is not known');
	}
});

// Audit thread, 2026-12-18: the server stores each visit's mode once. The page reads it, so a practice visit says it is
// practice even when the map's room is another one, a study visit never does, and an old placement answer stays hidden
// in practice (Astra: hide stale placement quotes on return).
test('the stored visit mode decides whether a room opening is practice', async () => {
	const { RoomOpening } = await import('../src/ui/room-opening.tsx');
	const { RoomCheck } = await import('../src/ui/turn-view.tsx');
	const { checkTimeWords } = await import('../src/learning/skill-map-view.ts');
	const room = { roomTitle: 'Call stack', canDo: 'Trace the calls a recursion makes' };
	const at = new Date(Date.now() + 26 * 3_600_000).toISOString();
	const page = (opening, check, props = {}) => new JSDOM(renderToStaticMarkup(createElement(RoomCheck.Provider, { value: check },
		createElement(RoomOpening, { room, opening, ...props })))).window.document;
	const hint = (...args) => page(...args).querySelector('.room-opening-hint')?.textContent;
	const question = 'What does f(2) print, and why?';
	const check = { title: 'Call stack', at, guest: false };
	assert.equal(hint({ ...room, move: 'ask', question, mode: 'practice' }, check),
		`Practice. Your check from memory still opens ${checkTimeWords(at, Date.now())}, on Home.`);
	assert.equal(hint({ ...room, move: 'ask', question, mode: 'practice' }, { ...check, title: 'Base case' }),
		'Practice. This won\'t move your check.', 'practice with no time for this room still says it is practice');
	assert.equal(hint({ ...room, move: 'ask', question, mode: 'practice' }, undefined), 'Practice. This won\'t move your check.');
	assert.equal(hint({ ...room, move: 'teach', lesson: 'Each call waits.', question, mode: 'study' }, check),
		'With help. Your answer is marked this way because the lesson comes first. Later, try without it.', 'a study visit is never called practice');
	assert.equal(page({ ...room, move: 'ask', question, mode: 'practice' }, check, { said: 'It loops.' }).querySelector('.room-opening-said'), null,
		'no old placement answer in practice');
	assert.equal(page({ ...room, move: 'ask', question, mode: 'practice' }, check, { skipped: true }).querySelector('.room-opening-said'), null);
	assert.ok(page({ ...room, move: 'ask', question, mode: 'study' }, check, { said: 'It loops.' }).querySelector('.room-opening-said'),
		'a study visit still shows it');
});

// Onboarding, 2026-12-18 (Astra, run in code): before a room's check opens, "Practice this room" reads like the next step
// and a helped answer there moves the check. The key says it is practice, with the check's own time beside it.
test('before a room\'s check opens, its key is practice and says when the check is', async () => {
	const { RoomKey } = await import('../src/ui/skill-map.tsx');
	const checkAt = new Date(Date.now() + 26 * 3_600_000).toISOString();
	const room = { ...plain.rooms.find((each) => each.id === 'base-case'), here: true, nextCheckAt: checkAt };
	const map = { ...plain, rooms: plain.rooms.map((each) => each.id === room.id ? room : each) };
	const key = (shown) => new JSDOM(`<body>${renderToStaticMarkup(createElement(RoomKey, { map, room: shown, named: false, onPractice: async () => true }))}</body>`).window.document;
	const waiting = key(room);
	assert.equal(waiting.querySelector('#skill-map-practice').textContent, 'Practice now');
	assert.match(waiting.querySelector('#skill-map-check-time').textContent, /^Check from memory (tomorrow|[A-Z][a-z]+day) at .+\. Practice won't move your check or change your progress\.$/u);
	const fresh = key({ ...room, nextCheckAt: undefined });
	// Dogfood thread, 2026-12-18: with no check yet, the visit counts (a first sitting), so it is not called practice.
	assert.equal(fresh.querySelector('#skill-map-practice').textContent, 'Study this room', 'no check yet: the visit counts, so it is study');
	assert.equal(fresh.querySelector('#skill-map-check-time'), null);
});

// Dogfood, 2026-12-24: the map page of a one-room map says what any map page says about practice before a check.
test('the key of a one-room map warns about the check only when it is close, as on a map of more rooms', async () => {
	const { RoomKey } = await import('../src/ui/skill-map.tsx');
	const line = (hours, more = []) => {
		const room = { ...plain.rooms.find((each) => each.id === 'base-case'), here: true, nextCheckAt: new Date(Date.now() + hours * 3_600_000).toISOString() };
		const map = { ...plain, rooms: [room, ...more], doors: [] };
		const html = renderToStaticMarkup(createElement(RoomKey, { map, room, named: false, onPractice: async () => true }));
		return new JSDOM(`<body>${html}</body>`).window.document.querySelector('#skill-map-check-time').textContent;
	};
	const warned = /\. Practice won't move your check or change your progress\. Practicing now can make that check count as with help\.$/u;
	for (const others of [[], plain.rooms.filter((each) => each.id !== 'base-case')]) {
		assert.match(line(26, others), /\. Practice won't move your check or change your progress\.$/u, `${others.length + 1} rooms`);
		assert.match(line(5, others), warned, `${others.length + 1} rooms`);
	}
});
