import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Hono } from 'hono';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { journalView, roomWords } from '../src/learning/journal-view.ts';
import { shareDraft, shareLinks } from '../src/learning/share.ts';
import { learnerWordsFromHistory } from '../src/ui/chat-turns.ts';
import { mountJournalRoute } from '../src/server/journal-route.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { formatSteeringMessage } from '../src/ui/steering.ts';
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
assert.equal(drawn.ok, true);
const map = drawn.value;
const hour = 60 * 60 * 1000;
const start = Date.UTC(2026, 11, 1, 9);

/** Each answer: its fields, the submission it judges (default s<turn>) and hours after the start. */
function checksFor(answers) {
	const checks = [];
	answers.forEach(({ submission, hours, call, ...fields }, index) => {
		const turn = submission ? Number(submission.replace(/\D/gu, '')) : index;
		const result = recordCheck({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct', response: 'free', ...fields },
			{ map, checks, reveals: [], submissionId: submission ?? `s${turn}`, callId: call ?? `c${index}`, turn,
				at: new Date(start + (hours ?? index) * hour).toISOString() });
		assert.equal(result.ok, true, JSON.stringify(result.problems));
		checks.push(result.value);
	});
	return checks;
}

const said = (count) => Array.from({ length: count }, (_, turn) => ({ submissionId: `s${turn}`, words: `answer ${turn}`, question: `question ${turn}` }));
const journal = (checks, words, now = start) => journalView(mapView(map, checks), checks, words, now);
const room = (view, id) => view.rooms.find((each) => each.id === id);

test('each judged answer sits in its room with the map\'s own words, and unjudged turns are kept bare', () => {
	const checks = checksFor([{ result: 'correct' }, { result: 'partial', misconception: 'The base case must be reachable' }, { result: 'wrong', aided: true }]);
	const view = journal(checks, [...said(3), { submissionId: 's3', words: 'Can you say that again?' }]);
	assert.equal(view.title, 'Write a recursion');
	assert.deepEqual(room(view, 'base-case').entries.map((entry) => [entry.words, entry.note]), [
		['answer 0', { mark: 'own' }],
		['answer 1', { mark: 'partly', missing: 'The base case must be reachable' }],
		['answer 2', { mark: 'notYetHelped' }],
	]);
	assert.equal(room(view, 'base-case').entries[0].question, 'question 0', 'the question it answered comes along');
	assert.equal(room(view, 'base-case').entries[0].at, new Date(start).toISOString());
	assert.deepEqual(view.other, [{ submissionId: 's3', words: 'Can you say that again?' }], 'no check, no note');
	assert.equal(room(view, 'call-stack'), undefined, 'a room with nothing written in it stays out');
});

test('a right card pick with no sound reason is noted as a pick, as the map counts it', () => {
	const checks = checksFor([{ result: 'correct', response: 'card', unprompted: false }]);
	assert.deepEqual(room(journal(checks, said(1)), 'base-case').entries.map((entry) => entry.note), [{ mark: 'picked' }]);
});

test('a pick with no sound reason is never shown as the learner\'s own words, their growth or their fix', () => {
	const pick = { response: 'card', reasoned: false, unprompted: false };
	const cleared = checksFor([{ hours: 0 }, { hours: 1 }, { hours: 2 }, { hours: 22 }, { hours: 23, ...pick }]);
	const base = room(journal(cleared, said(5)), 'base-case');
	assert.equal(base.share, 'answer 3', 'the option it picked is not theirs to share');
	assert.equal(base.growth.latest.words, 'answer 3');
	assert.equal(base.entries.at(-1).words, 'answer 4', 'the pick stays in the history');
	const sure = { result: 'wrong', confidence: 'sure' };
	const fixedAt = (later) => room(journal(checksFor([sure, { hours: 13, ...later }]), said(2)), 'base-case').entries[0].note.fixedAt;
	assert.equal(fixedAt(pick), undefined, 'a pick alone does not fix a sure mistake');
	assert.ok(fixedAt({ ...pick, reasoned: true }), 'a pick with a sound reason does');
});

test('a correction changes the note, as it changes the map', () => {
	const checks = checksFor([{ result: 'wrong', misconception: 'Stops too late' }, { submission: 's0', call: 'fix', result: 'correct' }]);
	assert.deepEqual(room(journal(checks, said(1)), 'base-case').entries.map((entry) => entry.note), [{ mark: 'own' }]);
});

test('"I don\'t know" stays in its room with no mark against it', () => {
	const checks = checksFor([{ result: 'wrong', dontKnow: true }]);
	const [entry] = room(journal(checks, said(1)), 'base-case').entries;
	assert.equal(entry.words, 'answer 0');
	assert.equal(entry.note, undefined);
});

test('what was missing shows on an answer that was not there yet, with help or without', () => {
	const checks = checksFor([{ result: 'wrong', misconception: 'Mixes up the step and the stop' }, { result: 'partial', aided: true, misconception: 'Forgets the stop' }]);
	assert.deepEqual(room(journal(checks, said(2)), 'base-case').entries.map((entry) => entry.note), [
		{ mark: 'notYet', missing: 'Mixes up the step and the stop' }, { mark: 'partlyHelped', missing: 'Forgets the stop' },
	]);
});

test('sure and wrong, then right on their own later: the note says when it was fixed', () => {
	// The later answer comes in a later sitting and well past the help: turn 9, so the help no longer reaches it (`helpInForce`).
	const checks = checksFor([{ result: 'wrong', confidence: 'sure' }, { result: 'correct', aided: true }, { submission: 's9', result: 'correct', hours: 30 }]);
	const [sure, helped] = room(journal(checks, said(10)), 'base-case').entries;
	assert.equal(sure.note.fixedAt, new Date(start + 30 * hour).toISOString(), 'a helped right answer does not count as the fix');
	assert.equal(helped.note.fixedAt, undefined);
	const unsure = checksFor([{ result: 'wrong', confidence: 'unsure' }, { result: 'correct' }]);
	assert.equal(room(journal(unsure, said(2)), 'base-case').entries[0].note.fixedAt, undefined, 'only a confident error is called out');
});

test('the growth pair needs two answers without help at least 12 hours apart', () => {
	const sameSitting = checksFor([{ result: 'partial' }, { result: 'correct', hours: 6 }]);
	assert.equal(room(journal(sameSitting, said(2)), 'base-case').growth, undefined);
	// The last answer is a later sitting than the help (16 hours on, turn 9), so the help no longer reaches it (`helpInForce`).
	const spaced = checksFor([{ result: 'partial' }, { result: 'correct', aided: true, hours: 10 }, { submission: 's9', result: 'correct', hours: 26 }]);
	const growth = room(journal(spaced, said(10)), 'base-case').growth;
	assert.deepEqual([growth.first.words, growth.latest.words], ['answer 0', 'answer 9'], 'a helped answer is never one of the pair');
	const reached = checksFor([{ result: 'partial' }, { result: 'correct', aided: true, hours: 20 }, { result: 'correct', hours: 26 }]);
	assert.equal(room(journal(reached, said(3)), 'base-case').growth, undefined, 'an answer the help still reaches is not one of the pair either');
	const placed = checksFor([{ kind: 'placement', unprompted: false, result: 'partial' }, { result: 'correct', hours: 26 }]);
	assert.equal(room(journal(placed, said(2)), 'base-case').growth, undefined, 'a placement from the opener is not an answer');
	assert.equal(room(journal(placed, said(2)), 'base-case').entries[0].at, undefined, 'a placement is stamped when the map is drawn, so it shows no time');
});

test('a room is due once its next check has come', () => {
	const checks = checksFor([{ result: 'correct' }]);
	assert.equal(room(journal(checks, said(1), start + 2 * hour), 'base-case').due, false);
	assert.equal(room(journal(checks, said(1), start + 25 * hour), 'base-case').due, true);
});

test('a due room holds back its earlier words, growth pair and share until the fresh attempt (ALPHA step 4, PEDAGOGY rule 6)', () => {
	// Cleared on their own, 26 hours apart, so the room has a growth pair and words to share before its next check comes.
	const checks = checksFor([{ result: 'correct' }, { result: 'correct', hours: 26 }]);
	const before = room(journal(checks, said(2), start + 27 * hour), 'base-case');
	assert.equal(before.due, false);
	assert.equal(before.entries.length, 2);
	assert.ok(before.growth, 'the pair shows while no check is due');
	const due = room(journal(checks, said(2), start + 26 * hour + 400 * 24 * hour), 'base-case');
	assert.equal(due.due, true);
	assert.deepEqual(due.entries, [], 'no earlier answer reaches the page while the check is due');
	assert.equal(due.growth, undefined);
	assert.equal(due.share, undefined);
	assert.equal(due.held, 2, 'the page can say how many answers wait for after the attempt');
	assert.equal(JSON.stringify(due).includes('answer'), false, 'none of the earlier words is sent at all');
});

test('practice turns from a linked conversation join on their prefixed ids', () => {
	const checks = checksFor([{ submission: 'conv-b/s4', result: 'correct' }]);
	const view = journal(checks, [{ submissionId: 's4', words: 'home turn' }, { submissionId: 'conv-b/s4', words: 'practice turn' }]);
	assert.deepEqual(room(view, 'base-case').entries.map((entry) => entry.words), ['practice turn']);
	assert.deepEqual(view.other.map((entry) => entry.words), ['home turn']);
});

test('learner words keep what the learner saw, leave out help presses and steering, and keep only the asking part of the question, as plain text', () => {
	const card = { kind: 'question', submitLabel: 'Continue', items: [{ name: 'pick', prompt: 'Which call stops?', required: true, multiple: false,
		choices: [{ value: 'zero', label: 'n equals 0' }, { value: 'one', label: 'n equals 1' }] }] };
	const user = (submissionId, text, metadata) => ({ display: 'visible', role: 'user', submissionId, parts: [{ type: 'text', text }], ...(metadata ? { metadata } : {}) });
	const tutor = (submissionId, text, data) => ({ display: 'visible', role: 'assistant', submissionId,
		parts: [{ type: 'text', text }, ...(data ? [{ type: 'data-questionnaire', data }] : [])] });
	const words = learnerWordsFromHistory({ settlements: [], messages: [
		user('1', 'Teach me recursion'), tutor('1', 'When should a recursion stop?'),
		user('2', 'Can I get a hint?', { cardHelp: { kind: 'hint', sourceId: '1' } }), tutor('2', 'Think about the smallest input.', card),
		user('3', 'Questionnaire answers:\nWhich call stops?: n equals 0', { cardAnswer: { sourceId: '2', values: ['zero'] } }), tutor('3', 'Why?'),
		user('4', formatSteeringMessage('smaller-step')), tutor('4', 'Smaller step.'),
		user('5', 'Because nothing smaller is left'), tutor('5', 'Right.\n\n```\nBase case  3/5\nCall stack 1/5\n```\n\n```python\ndef f(n):\n    return f(n - 1)\n```\n\nIf I call `f(3)`, **which** call *waits* on\n`n * f(n - 1)`?'),
		user('6', 'The recursive one'), tutor('6', 'The recursive call is right, and that part alone explains why the stack grows with every call you make. But now apply it to the return: when the base case finally answers, which call gets its value first?'),
		user('7', 'The last one that was called'), tutor('7', 'Good. Before we move on, check the other half: **which call returns last, once every value is known?**'),
		user('8', 'The first one'),
	] });
	assert.deepEqual(words, [
		{ submissionId: '1', words: 'Teach me recursion' },
		{ submissionId: '3', words: 'n equals 0', question: 'Which call stops?' },
		{ submissionId: '5', words: 'Because nothing smaller is left', question: 'Smaller step.' },
		{ submissionId: '6', words: 'The recursive one', question: 'If I call f(3), which call waits on n * f(n - 1)?' },
		{ submissionId: '7', words: 'The last one that was called', question: 'But now apply it to the return: when the base case finally answers, which call gets its value first?' },
		{ submissionId: '8', words: 'The first one', question: 'Which call returns last, once every value is known?' },
	]);
});

test('a free-text Hint press is not the learner\'s words', () => {
	const user = (submissionId, text) => ({ display: 'visible', role: 'user', submissionId, parts: [{ type: 'text', text }] });
	const tutor = (submissionId, text) => ({ display: 'visible', role: 'assistant', submissionId, parts: [{ type: 'text', text }] });
	const words = learnerWordsFromHistory({ settlements: [], messages: [
		user('1', 'Teach me recursion'), tutor('1', 'When should a recursion stop?'),
		user('2', 'Can I get a hint?'), tutor('2', 'Think about the smallest input. When should it stop?'),
		user('3', 'At zero'),
	] });
	assert.deepEqual(words.map((entry) => entry.words), ['Teach me recursion', 'At zero']);
});

test('GET :id/journal reads the words of the map\'s own and linked conversations, and returns null before a map', async () => {
	const owner = 'guest_11111111-1111-4111-8111-111111111111';
	const home = `${owner}:home`;
	const practice = `${owner}:practice`;
	const words = (id, said) => ({ revision: 1, submissions: said.map((_, index) => ({ id: String(index + 1), text: said[index], outcome: 'completed' })),
		messages: said.flatMap((text, index) => [{ role: 'user', submissionId: String(index + 1), text }, { role: 'assistant', submissionId: String(index + 1), text: `${id} asks ${index + 1}` }]) });
	const logs = { [home]: words('home', ['Teach me recursion', 'It stops at zero']), [practice]: words('practice', ['I want to practice', 'The stack unwinds']) };
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => start);
	const get = async (id) => {
		const response = await app.request(`/${encodeURIComponent(id)}/journal`);
		assert.equal(response.headers.get('Cache-Control'), 'no-store');
		return (await response.json()).journal;
	};
	try {
		assert.equal(await get(home), null, 'no map yet');
		await store.saveMap(home, map);
		const [stops] = checksFor([{ submission: '2', result: 'correct' }]);
		await store.recordCheck(home, stops);
		await store.linkMap(practice, home, 'call-stack');
		const [unwinds] = checksFor([{ submission: '2', roomId: 'call-stack', result: 'partial', misconception: 'Forgets the return path' }]);
		await store.recordCheck(practice, unwinds);
		const journal = await get(practice);
		assert.deepEqual(journal.rooms.map((each) => [each.id, each.entries.map((entry) => [entry.words, entry.question, entry.note])]), [
			['base-case', [['It stops at zero', 'home asks 1', { mark: 'own' }]]],
			['call-stack', [['The stack unwinds', 'practice asks 1', { mark: 'partly', missing: 'Forgets the return path' }]]],
		]);
		assert.deepEqual(journal.other.map((entry) => entry.words), ['Teach me recursion', 'I want to practice']);
		assert.deepEqual(await get(home), journal, 'both conversations show one journal');
		// Your words named the map by its goal room while Home, the map page and Your maps used the shelf name (learner audit, 2026-12-14).
		await store.saveMapName(home, { title: 'My recursion' });
		assert.equal((await get(practice)).title, 'My recursion', 'Your words calls the map what the shelf calls it');
	} finally {
		await store.close();
	}
	const off = new Hono();
	mountJournalRoute(off, undefined, engine);
	assert.deepEqual(await (await off.request(`/${encodeURIComponent(home)}/journal`)).json(), { journal: null, off: true });
});

test('GET :id/journal holds back the words of a due room\'s linked visits too, which no check placed in the room (Astra, PR 625)', async () => {
	const owner = 'guest_22222222-2222-4222-8222-222222222222';
	const home = `${owner}:home`;
	const practice = `${owner}:practice`;
	const other = `${owner}:other-room`;
	const words = (said) => ({ revision: 1, submissions: said.map((text, index) => ({ id: String(index + 1), text, outcome: 'completed' })),
		messages: said.flatMap((text, index) => [{ role: 'user', submissionId: String(index + 1), text }, { role: 'assistant', submissionId: String(index + 1), text: `asks ${index + 1}` }]) });
	const logs = { [home]: words(['Teach me recursion', 'It stops at zero']), [practice]: words(['PRACTICE ANSWER stops when n is 0']), [other]: words(['The stack keeps each call']) };
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	// Base case was answered at the start; a day and more later its next check has come.
	mountJournalRoute(app, store, engine, () => start + 400 * 24 * hour);
	try {
		await store.saveMap(home, map);
		const [stops] = checksFor([{ submission: '2', result: 'correct' }]);
		await store.recordCheck(home, stops);
		// Practice stores no check, so its words are unjudged; so are the words of a visit to a room with nothing due.
		await store.linkMap(practice, home, 'base-case', new Date(start + hour), 'practice');
		await store.linkMap(other, home, 'call-stack', new Date(start + 2 * hour), 'practice');
		const response = await app.request(`/${encodeURIComponent(home)}/journal`);
		const body = await response.text();
		const { journal } = JSON.parse(body);
		assert.equal(journal.rooms.find((each) => each.id === 'base-case').due, true);
		assert.equal(body.includes('PRACTICE ANSWER'), false, 'a practice answer in the due room is not sent anywhere in the journal');
		assert.equal(body.includes('It stops at zero'), false);
		assert.deepEqual(journal.other.map((entry) => entry.words), ['Teach me recursion', 'The stack keeps each call'], 'words of other rooms stay');
	} finally {
		await store.close();
	}
});

test('GET :id/journal is the same from a guest-drawn home and a signed-in visit, and holds both people\'s ids of one learner (Astra, Alpha 1)', async () => {
	const guest = 'guest_33333333-3333-4333-8333-333333333333';
	const user = 'user_44444444-4444-4444-8444-444444444444';
	const home = `${guest}:home`;
	const visit = `${user}:visit`;
	const words = (said) => ({ revision: 1, submissions: said.map((text, index) => ({ id: String(index + 1), text, outcome: 'completed' })),
		messages: said.flatMap((text, index) => [{ role: 'user', submissionId: String(index + 1), text }, { role: 'assistant', submissionId: String(index + 1), text: `asks ${index + 1}` }]) });
	const logs = { [home]: words(['Teach me recursion', 'Guest says it stops at zero']), [visit]: words(['Signed in: the stack unwinds']) };
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	// The signed-in session: the user and the guest id it took over at sign-in.
	const people = async () => [user, guest];
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => start, people);
	const get = async (id) => (await (await app.request(`/${encodeURIComponent(id)}/journal`)).json()).journal;
	try {
		await store.saveMap(home, map);
		const [stops] = checksFor([{ submission: '2', result: 'correct' }]);
		await store.recordCheck(home, stops);
		await store.linkMap(visit, home, 'call-stack');
		const [unwinds] = checksFor([{ submission: '1', roomId: 'call-stack', result: 'correct' }]);
		await store.recordCheck(visit, unwinds);
		const fromVisit = await get(visit);
		const fromHome = await get(home);
		const said = (journal) => journal.rooms.flatMap((each) => each.entries.map((entry) => entry.words));
		assert.deepEqual(said(fromVisit), ['Guest says it stops at zero', 'Signed in: the stack unwinds']);
		assert.deepEqual(fromHome, fromVisit, 'the guest-drawn home shows the signed-in visit too');
	} finally {
		await store.close();
	}
});

test('GET :id/journal and GET :id/map read nothing through a link to a map someone else owns now (Astra, PR 630)', async () => {
	const { mountSkillMapRoute } = await import('../src/server/skill-map-route.ts');
	const mine = 'guest_55555555-5555-4555-8555-555555555555';
	const theirs = 'guest_66666666-6666-4666-8666-666666666666';
	const home = `${theirs}:home`;
	const visit = `${mine}:visit`;
	const logs = { [home]: { revision: 1, submissions: [{ id: '1', text: 'THEIR WORDS', outcome: 'completed' }],
		messages: [{ role: 'user', submissionId: '1', text: 'THEIR WORDS' }, { role: 'assistant', submissionId: '1', text: 'THEIR FEEDBACK' }] } };
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	// This session is one guest; the link was made to a map that belongs to another learner now (a guest id moved to another account).
	const people = async () => [mine];
	const journalApp = new Hono();
	mountJournalRoute(journalApp, store, engine, () => start, people);
	const mapApp = new Hono();
	mountSkillMapRoute(mapApp, store, undefined, undefined, undefined, people);
	try {
		await store.saveMap(home, map);
		await store.recordCheck(home, checksFor([{ submission: '1', result: 'correct' }])[0]);
		await store.linkMap(visit, home, 'base-case');
		const journal = await (await journalApp.request(`/${encodeURIComponent(visit)}/journal`)).text();
		assert.equal(journal.includes('THEIR'), false, 'no words or feedback of the other learner');
		assert.deepEqual(JSON.parse(journal), { journal: null });
		assert.deepEqual(await (await mapApp.request(`/${encodeURIComponent(visit)}/map`)).json(), { map: null });
		// Nor can a new visit be linked to that map through the stale link.
		const linked = await mapApp.request(`/${encodeURIComponent(`${mine}:again`)}/map/link`, { method: 'POST',
			headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from: visit, roomId: 'base-case' }) });
		assert.equal(linked.status, 400);
		assert.equal(await store.mapHome(`${mine}:again`, [mine]), `${mine}:again`, 'no link was made');
	} finally {
		await store.close();
	}
});

test('GET :id/journal holds back every word of a due typed-topic room, graded or not, and keeps other rooms (Astra, PR 630)', async () => {
	const owner = 'guest_77777777-7777-4777-8777-777777777777';
	const home = `${owner}:typed`;
	const other = `${owner}:other-room`;
	const first = { question: 'What stops a recursion?', keyIdeas: ['PRIVATE KEY'] };
	const second = { question: 'HELD QUESTION: which call runs last?', keyIdeas: ['PRIVATE KEY'] };
	const said = [
		['1', 'Recursion', { kind: 'curated-start', topic: 'Recursion', rooms: ['base-case'], roomTitle: 'Base case', ...first, roomId: 'base-case' }, `Let's start.\n\n${first.question}`],
		['2', 'HELD ANSWER 1 the base case', { kind: 'room-next', roomTitle: 'Base case', open: first, next: second }, `HELD FEEDBACK 0\n\n${second.question}`],
		['3', 'HELD ANSWER 2 the last one', { kind: 'room-next', roomTitle: 'Base case', open: second }, 'HELD FEEDBACK 1'],
	];
	const logs = {
		[home]: { revision: 1, submissions: said.map(([id, text, step]) => ({ id, text, outcome: 'completed', step })),
			messages: said.flatMap(([id, text, , reply]) => [{ role: 'user', submissionId: id, text }, { role: 'assistant', submissionId: id, text: reply }]) },
		[other]: { revision: 1, submissions: [{ id: '1', text: 'The stack keeps each call', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: '1', text: 'The stack keeps each call' }, { role: 'assistant', submissionId: '1', text: 'Yes.' }] },
	};
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => start + 400 * 24 * hour);
	try {
		await store.saveMap(home, map);
		// Only the first answer was graded; the second waits ungraded, as after a grader outage.
		await store.recordCheck(home, checksFor([{ submission: '2', result: 'correct' }])[0]);
		await store.linkMap(other, home, 'call-stack', new Date(start + hour), 'practice');
		const body = await (await app.request(`/${encodeURIComponent(home)}/journal`)).text();
		const { journal } = JSON.parse(body);
		assert.deepEqual(journal.rooms.find((each) => each.id === 'base-case'), { id: 'base-case', title: 'Base case', goal: false, entries: [], due: true, held: 1 });
		assert.equal(body.includes('HELD'), false, 'no answer, question or feedback of the due room is sent anywhere');
		assert.equal(body.includes('PRIVATE KEY'), false);
		assert.deepEqual(journal.other.map((entry) => entry.words), ['Recursion', 'The stack keeps each call'], 'the typed request and another room stay');
	} finally {
		await store.close();
	}
});

test('a cleared room offers its latest own answer to share, and an uncleared room offers none', () => {
	const cleared = checksFor([{}, {}, {}, { hours: 22 }, { hours: 23, aided: true }]);
	assert.equal(mapView(map, cleared).rooms.find((each) => each.id === 'base-case').state, 'cleared');
	assert.equal(room(journal(cleared, said(5)), 'base-case').share, 'answer 3', 'help-marked answers are never shared as their own words');
	const open = checksFor([{}, {}]);
	assert.equal(room(journal(open, said(2)), 'base-case').share, undefined);
});

test('share links put the learner\'s text in a plain X or LinkedIn post, with nothing else added', () => {
	const links = shareLinks('Base case\n\nIt stops & returns');
	assert.equal(links.x, 'https://x.com/intent/post?text=Base%20case%0A%0AIt%20stops%20%26%20returns');
	assert.equal(links.linkedIn, 'https://www.linkedin.com/feed/?shareActive=true&text=Base%20case%0A%0AIt%20stops%20%26%20returns');
	assert.equal(shareDraft('Base case', 'It stops.'), 'Base case, in my own words:\n\nIt stops.');
});

test('a room on the map shows the learner\'s latest words, or then and now, and none while a check is due', () => {
	const one = checksFor([{ result: 'partial' }, { result: 'correct', hours: 2 }]);
	assert.deepEqual(roomWords(journal(one, said(2), start + 3 * hour), 'base-case'), {
		kind: 'shown', shown: [{ label: 'Latest', words: 'answer 1', at: new Date(start + 2 * hour).toISOString() }], more: true,
	});
	assert.equal(roomWords(journal(one, said(2), start + 3 * hour), 'call-stack'), undefined, 'a room with nothing written shows nothing');
	const spaced = checksFor([{ result: 'partial' }, { result: 'correct', hours: 26 }]);
	assert.deepEqual(roomWords(journal(spaced, said(2), start + 27 * hour), 'base-case').shown.map(({ label, words }) => [label, words]),
		[['Then', 'answer 0'], ['Now', 'answer 1']]);
	assert.equal(roomWords(journal(spaced, said(2), start + 27 * hour), 'base-case').more, false, 'both answers already show');
	assert.deepEqual(roomWords(journal(checksFor([{ result: 'correct' }]), said(1), start + 25 * hour), 'base-case'), { kind: 'due' },
		'a due room hides its words, so the learner tries from memory first');
});

test('GET :id/journal gives a practice answer its card: the question as asked, the words, and only the feedback the learner saw (Alpha 1)', async () => {
	// The Recursion countdown in practice: a practice visit opens on the missed question, the answer stores no check, so it sits in `other`.
	const owner = 'guest_33333333-3333-4333-8333-333333333333';
	const home = `${owner}:home`;
	const practice = `${owner}:practice`;
	const countdown = { question: 'What does countdown(3) print, and why does it stop?', keyIdeas: ['PRIVATE KEY prints 3 2 1 then stops at 0'] };
	const next = { question: 'Which line is the base case?', keyIdeas: ['PRIVATE KEY the if n == 0 line'] };
	const opening = { kind: 'room-start', roomTitle: 'Base case', canDo: 'Name when a recursion stops', move: 'ask', practice: true, placed: [], ...countdown, next };
	const helpStep = { kind: 'room-help', roomTitle: 'Base case', open: next };
	const logs = {
		[home]: { revision: 1, submissions: [{ id: '1', text: 'Teach me recursion', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: '1', text: 'Teach me recursion' }, { role: 'assistant', submissionId: '1', text: 'Here is your map.' }] },
		[practice]: { revision: 3, submissions: [
			{ id: '1', text: 'It prints 3 2 1', outcome: 'completed', step: opening },
			{ id: '2', text: 'Can I get a hint?', outcome: 'completed', step: helpStep },
			{ id: '3', text: 'The if n == 0 line', outcome: 'failed', step: { kind: 'room-next', roomTitle: 'Base case', open: next } },
		], messages: [
			{ role: 'user', submissionId: '1', text: 'It prints 3 2 1' },
			// As the engine's snapshot gives it (projection.ts): Socratink's next written question sits under the reply.
			{ role: 'assistant', submissionId: '1', text: `Close: it prints 3 2 1 and then stops, because n reaches 0.\n\n${next.question}` },
			{ role: 'user', submissionId: '2', text: 'Can I get a hint?' },
			{ role: 'assistant', submissionId: '2', text: `Look for the line that returns without calling itself.\n\n${next.question}` },
			{ role: 'user', submissionId: '3', text: 'The if n == 0 line' },
			{ role: 'assistant', submissionId: '3', text: 'PARTIAL REPLY that failed' },
		] },
	};
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => start + hour);
	try {
		await store.saveMap(home, map);
		await store.linkMap(practice, home, 'base-case', new Date(start), 'practice');
		const body = await (await app.request(`/${encodeURIComponent(home)}/journal`)).text();
		const { journal } = JSON.parse(body);
		const byWords = Object.fromEntries(journal.other.map((entry) => [entry.words, entry]));
		const baseCase = { id: 'base-case', title: 'Base case' };
		assert.deepEqual(byWords['It prints 3 2 1'].card, { question: countdown.question, room: baseCase,
			feedback: 'Close: it prints 3 2 1 and then stops, because n reaches 0.', practice: true, source: { conversationId: practice, submissionId: '1' } },
			'the question from the step, the room of the visit, the reply without the next question Socratink put under it');
		assert.equal(byWords['Can I get a hint?'], undefined, 'a hint request is not the learner\'s words, as before');
		assert.equal(body.includes('Look for the line'), false, 'the hint\'s reply is no card\'s feedback');
		assert.deepEqual(byWords['The if n == 0 line'].card, { question: next.question, room: baseCase, practice: true, helpShown: true, source: { conversationId: practice, submissionId: '3' } },
			'a failed reply gives no feedback, the answer stays, and the hint the learner saw on this question shows, apart from the visit\'s mode');
		assert.equal(byWords['Teach me recursion'].card, undefined);
		assert.equal(body.includes('PRIVATE KEY'), false, 'key ideas are never sent');
		const fromVisit = JSON.parse(await (await app.request(`/${encodeURIComponent(practice)}/journal`)).text()).journal;
		assert.deepEqual(fromVisit.other, journal.other, 'the same cards from the practice visit itself');
		// Once Base case's check comes due, the card waits with the rest of the room's words.
		const later = new Hono();
		await store.recordCheck(home, checksFor([{ submission: '1', result: 'correct' }])[0]);
		mountJournalRoute(later, store, engine, () => start + 400 * 24 * hour);
		const held = await (await later.request(`/${encodeURIComponent(home)}/journal`)).text();
		assert.equal(held.includes(countdown.question), false, 'a due room holds back its cards too');
		assert.equal(held.includes('Close: it prints'), false);
	} finally {
		await store.close();
	}
});

test('GET :id/journal shows a later check answer sent again after a stopped reply once, with the mark of the first send and no help that came after it', async () => {
	const home = 'guest_44444444-4444-4444-8444-444444444444:home';
	const words = 'It stops when it gets small enough';
	const step = { kind: 'due-check', roomId: 'base-case', title: 'Base case', later: 0, question: 'When does it stop?', keyIdeas: ['At n = 0'] };
	const snapshot = { revision: 2, submissions: [{ id: '1', text: words, outcome: 'aborted', step }, { id: '2', text: words, outcome: 'completed', step }],
		messages: [{ role: 'user', submissionId: '1', text: words }, { role: 'assistant', submissionId: '1', text: 'Partly. It stops at the base case.' },
			{ role: 'user', submissionId: '2', text: words.replace(' ', '  ') }, { role: 'assistant', submissionId: '2', text: 'Partly right.' }] };
	const store = createSqliteSkillMapStore(':memory:');
	const app = new Hono();
	mountJournalRoute(app, store, { snapshot: async () => snapshot }, () => start + hour);
	try {
		await store.saveMap(home, map);
		await store.recordCheck(home, checksFor([{ submission: '1', result: 'partial' }])[0]);
		const { journal } = await (await app.request(`/${encodeURIComponent(home)}/journal`)).json();
		const entries = [...journal.rooms.flatMap((each) => each.entries), ...journal.other];
		assert.equal(entries.length, 1);
		assert.ok(entries[0].note, 'the mark shows');
		assert.equal(entries[0].card.feedback, 'Partly right.');
		assert.equal(entries[0].card.helpShown, undefined, 'the answer that counts came before the reply');
	} finally {
		await store.close();
	}
});

test('answer cards: only a turn that answers a written question gets one, with the question that was open and the feedback above Socratink\'s ending', async () => {
	const { answerCards, answerRooms } = await import('../src/learning/answer-card.ts');
	const { roomDoneLine } = await import('../src/learning/learner-text.ts');
	const first = { question: 'What stops a recursion?', keyIdeas: ['k1'] };
	const second = { question: 'Which call runs last?', keyIdeas: ['k2'] };
	const third = { question: 'What does the base case return?', keyIdeas: ['k4'] };
	const due = { kind: 'due-check', roomId: 'base-case', title: 'Base case', question: 'Why does countdown stop?', keyIdeas: ['k3'], later: 0 };
	const room = (kind, open, extra = {}) => ({ kind, roomTitle: 'Base case', open, ...extra });
	const { questionnaireFromPresentQuestion } = await import('../src/questionnaire.ts');
	// The snapshot shows a See it card in place of the reply it keeps back.
	const consent = { questionnaire: [{ ...questionnaireFromPresentQuestion({ prompt: 'I can show a full answer.',
		choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }] }), kind: 'reveal-consent' }] };
	const sent = [
		['1', 'Recursion', 'completed', { kind: 'curated-start', topic: 'Recursion', rooms: [], roomTitle: 'Base case', ...first, roomId: 'base-case' }],
		['2', 'It stops at the base case', 'completed', room('room-next', first, { next: second })],
		['3', 'The last call made', 'aborted', room('room-next', second)],
		['4', 'Thanks!', 'completed', { kind: 'room-over', roomTitle: 'Base case' }],
		['5', 'n reaches zero', 'completed', due],
		['6', 'See it', 'completed', room('room-next', second, { seeIt: true })],
		['7', 'Just tell me', 'completed', room('room-next', second, { next: third, noAttempt: true })],
		['8', 'Give me a hint', 'failed', room('room-help', third)],
		['9', 'Give me a hint', 'completed', room('room-help', third)],
		['10', 'It returns 1', 'completed', room('room-next', third)],
		['11', 'free chat', 'completed', undefined],
	];
	const state = {
		submissions: sent.map(([id, text, outcome, step]) => ({ id, text, outcome, ...(step ? { step } : {}) })),
		messages: sent.flatMap(([id, text]) => [{ role: 'user', submissionId: id, text }]).concat([
			['1', `Let's start.\n\n${first.question}`], ['2', `Yes, the base case stops it. The tutor also asks: what is a stack?\n\n${second.question}`],
			['3', 'Words shown before Cancel'], ['4', 'Anything after the room'], ['5', `Right: n reaches 0.\n\n${roomDoneLine}`],
			['6', `The last call is the base case.\n\n${second.question}`], ['7', `It is the base case.\n\n${third.question}`],
			['8', 'HINT THAT FAILED'], ['9', `It is a number.\n\n${third.question}`], ['10', 'Yes, 1.'], ['11', 'A free chat reply'],
		].map(([submissionId, text]) => ({ role: 'assistant', submissionId, text }))),
	};
	// A typed topic's chat: its room is the one its start named (typedRoom), and the later check names its own.
	const rooms = answerRooms(state);
	assert.deepEqual([...rooms], [['2', 'base-case'], ['3', 'base-case'], ['4', 'base-case'], ['5', 'base-case'], ['6', 'base-case'], ['7', 'base-case'],
		['8', 'base-case'], ['9', 'base-case'], ['10', 'base-case']], 'the typed request and free chat belong to no room');
	const baseCase = { id: 'base-case', title: 'Base case' };
	const cards = Object.fromEntries(answerCards(state, rooms, false));
	assert.deepEqual(cards, {
		2: { question: first.question, room: baseCase, feedback: 'Yes, the base case stops it. The tutor also asks: what is a stack?' },
		3: { question: second.question, room: baseCase },
		5: { question: due.question, room: baseCase, feedback: 'Right: n reaches 0.' },
		10: { question: third.question, room: baseCase, feedback: 'Yes, 1.', helpShown: true },
	}, 'a typed request, a message after the room, See it, "just tell me" and free chat answer no question; a stopped reply is no feedback');
	assert.equal(JSON.stringify(cards).includes('k1'), false);
	assert.deepEqual(answerCards(state, new Map(), false).size, 0, 'no card when the room is not known');

	// An opening or a later check the learner gave up on is no answer either; a lesson before the question is help shown,
	// a reply kept behind See it is neither feedback nor help, and a visit's room is its link's.
	const opening = { kind: 'room-start', roomTitle: 'Base case', canDo: 'c', move: 'teach', lesson: 'LESSON', placed: [], ...first };
	const visit = {
		submissions: [{ id: 'a', text: 'Just tell me', outcome: 'completed', step: { ...opening, move: 'ask', lesson: undefined } },
			{ id: 'b', text: "I don't know", outcome: 'completed', step: { ...due, roomId: 'call-stack', title: 'Call stack' } },
			{ id: 'c', text: 'It stops at the base case', outcome: 'completed', step: opening },
			{ id: 'd', text: 'Can I get a hint?', outcome: 'completed', step: room('room-help', second) },
			{ id: 'e', text: 'The last one made', outcome: 'completed', step: room('room-next', second) }],
		messages: [{ role: 'assistant', submissionId: 'c', text: 'KEPT', data: consent }, { role: 'assistant', submissionId: 'd', text: 'KEPT HINT', data: consent },
			{ role: 'assistant', submissionId: 'e', text: 'Right.' }],
	};
	const visitRooms = answerRooms(visit, 'base-case');
	assert.deepEqual([...visitRooms.values()], ['base-case', 'call-stack', 'base-case', 'base-case', 'base-case'], 'a later check names its room; the rest are the visit\'s');
	assert.deepEqual(Object.fromEntries(answerCards(visit, visitRooms, true)), {
		c: { question: first.question, room: baseCase, practice: true, helpShown: true },
		e: { question: second.question, room: baseCase, feedback: 'Right.', practice: true },
	});
});

test('answer cards: help shown is the words a learner saw, finished or stopped, never the question again or the fixed later-check line (Astra re-audit, PR 630)', async () => {
	const { answerCards, answerRooms } = await import('../src/learning/answer-card.ts');
	const { laterHelpLine } = await import('../src/learning/learner-text.ts');
	const q = (question) => ({ question, keyIdeas: ['k'] });
	const [a, b, c, d] = [q('Question A?'), q('Question B?'), q('Question C?'), q('Question D?')];
	const due = { kind: 'due-check', roomId: 'base-case', title: 'Base case', ...d, later: 0 };
	const room = (kind, open, extra = {}) => ({ kind, roomTitle: 'Base case', open, ...extra });
	const sent = [
		// A hint whose reply only repeated the question: nothing was shown.
		['1', 'Can I get a hint?', 'completed', room('room-help', a), a.question],
		['2', 'An answer to A', 'completed', room('room-next', a, { next: b }), `Fine.\n\n${b.question}`],
		// A hint stopped by Cancel after its words showed: help was shown.
		['3', 'Can I get a hint?', 'aborted', room('room-help', b), 'Think about where it stops.'],
		['4', 'An answer to B', 'completed', room('room-next', b, { next: c }), `Yes.\n\n${c.question}`],
		// An answer whose reply showed words and then failed: the retry on the same question saw them.
		['5', 'First try at C', 'failed', room('room-next', c), 'It is the base case, which'],
		['6', 'Second try at C', 'completed', room('room-next', c), 'Right.'],
		// Help on a later check that said nothing of its own: the fixed line and the question are code's.
		['7', 'Can I get a hint?', 'completed', room('room-help', d, { due }), `${laterHelpLine}\n\n${d.question}`],
		['8', 'An answer to D', 'completed', due, 'Right.'],
	];
	const state = { submissions: sent.map(([id, text, outcome, step]) => ({ id, text, outcome, step })),
		messages: sent.flatMap(([id, text, , , reply]) => [{ role: 'user', submissionId: id, text }, { role: 'assistant', submissionId: id, text: reply }]) };
	const cards = answerCards(state, answerRooms(state, 'base-case'), false);
	assert.deepEqual([...cards].map(([id, card]) => [id, card.helpShown ?? false, card.feedback ?? null]), [
		['2', false, 'Fine.'], ['4', true, 'Yes.'], ['5', false, null], ['6', true, 'Right.'], ['8', false, 'Right.']]);
});

test('answer revisions are kept by id and writer: a retry with the same words is the same revision, anything else under that id is refused (Alpha 1)', async () => {
	const { createSqliteRevisionStore } = await import('../src/server/revision-store.ts');
	const revisions = createSqliteRevisionStore(':memory:');
	const writer = 'guest_88888888-8888-4888-8888-888888888888';
	const other = 'guest_99999999-9999-4999-8999-999999999999';
	const one = { id: '11111111-1111-4111-8111-111111111111', writer, conversationId: `${writer}:practice`, submissionId: '1', words: '  if n == 0:\n      return\n' };
	try {
		assert.equal(await revisions.get(one.id), undefined);
		assert.equal(await revisions.append({ ...one, at: new Date(start) }), 'added');
		assert.equal(await revisions.append({ ...one, at: new Date(start + hour) }), 'same', 'a lost receipt retried by id adds nothing');
		assert.equal(await revisions.append({ ...one, words: one.words.trim() }), 'conflict', 'the exact words, spaces and all');
		assert.equal(await revisions.append({ ...one, writer: other }), 'conflict');
		const kept = { id: one.id, conversationId: one.conversationId, submissionId: '1', words: one.words, writer, at: new Date(start).toISOString() };
		assert.deepEqual(await revisions.get(one.id), kept);
		assert.deepEqual(await revisions.list([one.conversationId], [writer]), [kept]);
		assert.deepEqual(await revisions.list([one.conversationId], [other]), [], 'only revisions written by these learner ids');
		assert.equal(await revisions.count(one.conversationId, '1'), 1);
		// The limit and the id are settled in one write, so two saves at once can never pass it.
		const at = (n) => ({ ...one, id: `${String(n).padStart(8, '0')}-1111-4111-8111-111111111111`, words: `v${n}` });
		assert.equal(await revisions.append(at(2), 2), 'added');
		assert.equal(await revisions.append(at(3), 2), 'full');
		assert.equal(await revisions.append(at(2), 2), 'same', 'a replay at the limit is still the same revision');
		assert.equal(await revisions.count(one.conversationId, '1'), 2);
	} finally {
		await revisions.close();
	}
});

/** A home and a practice visit whose countdown answer has a card, and the other kinds of turn a revision must refuse. */
function revisionFixture(owner) {
	const home = `${owner}:home`;
	const practice = `${owner}:practice`;
	const countdown = { question: 'What must countdown check first?', keyIdeas: ['PRIVATE KEY'] };
	const opening = { kind: 'room-start', roomTitle: 'Base case', canDo: 'Name when a recursion stops', move: 'ask', practice: true, placed: [], ...countdown };
	const answer = (id, text, outcome, reply) => ({ submission: { id, text, ...(outcome ? { outcome } : {}), step: opening },
		messages: [{ role: 'user', submissionId: id, text }, ...(reply ? [{ role: 'assistant', submissionId: id, text: reply }] : [])] });
	// 1 answered; 2 failed, then 3 retried the same words (2 is superseded); 4 stopped; 5 still waiting.
	const turns = [answer('1', 'It prints numbers', 'completed', 'Close. What stops it?'), answer('2', 'n hits zero', 'failed'),
		answer('3', 'n hits zero', 'completed', 'Yes.'), answer('4', 'It stops', 'aborted', 'Partly'), answer('5', 'Still sending')];
	const logs = {
		[home]: { revision: 1, submissions: [{ id: '1', text: 'Teach me recursion', outcome: 'completed' }],
			messages: [{ role: 'user', submissionId: '1', text: 'Teach me recursion' }, { role: 'assistant', submissionId: '1', text: 'Here is your map.' }] },
		[practice]: { revision: 5, submissions: turns.map((each) => each.submission), messages: turns.flatMap((each) => each.messages) },
	};
	return { home, practice, countdown, logs };
}

test('POST :id/journal/revisions keeps a revision under its original answer, exactly as written, with no tutor turn, grade, check or schedule change (Alpha 1)', async () => {
	const { createSqliteRevisionStore } = await import('../src/server/revision-store.ts');
	const owner = 'guest_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
	const { home, practice, countdown, logs } = revisionFixture(owner);
	let sent = 0;
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] }, submit: async () => { sent += 1; } };
	const store = createSqliteSkillMapStore(':memory:');
	const revisions = createSqliteRevisionStore(':memory:');
	let now = start + hour;
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => now, async () => [owner], revisions);
	const revise = (conversation, body) => app.request(`/${encodeURIComponent(conversation)}/journal/revisions`, { method: 'POST',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
	const journalBody = async () => (await app.request(`/${encodeURIComponent(home)}/journal`)).text();
	const id = '22222222-2222-4222-8222-222222222222';
	const words = '  It must check n == 0 first,\n    or it never stops.\n';
	const fresh = (n) => `${String(n).padStart(8, '0')}-3333-4333-8333-333333333333`;
	try {
		await store.saveMap(home, map);
		await store.linkMap(practice, home, 'base-case', new Date(start), 'practice');
		await store.recordCheck(home, checksFor([{ submission: '9', result: 'wrong', hours: 0 }])[0]);
		const checksBefore = await store.mapChecks(home, [owner]);
		const saved = await revise(practice, { id, submissionId: '1', words });
		assert.equal(saved.status, 201);
		assert.deepEqual(await saved.json(), { revision: { id, at: new Date(now).toISOString() } });
		assert.equal((await revise(practice, { id, submissionId: '1', words })).status, 200, 'the same revision again, by id: nothing new');
		assert.equal((await revise(practice, { id, submissionId: '1', words: words.trim() })).status, 409, 'other words under that id');
		const { journal } = JSON.parse(await journalBody());
		const entry = journal.other.find((each) => each.words === 'It prints numbers');
		assert.deepEqual(entry.card.revisions, [{ id, words, at: new Date(start + hour).toISOString() }], 'kept exactly, the original stays, the revision sits under it');
		assert.deepEqual(entry.card.source, { conversationId: practice, submissionId: '1' }, 'the card says where a revision goes');
		assert.equal(entry.card.question, countdown.question);
		assert.equal(sent, 0, 'no tutor turn');
		assert.deepEqual(await store.mapChecks(home, [owner]), checksBefore, 'no grade, check or schedule change');
		assert.deepEqual(await engine.snapshot(practice), logs[practice], 'the conversation is unchanged');
		// Only a finished answer the journal shows can be revised: never a failed, superseded, stopped or waiting one, a typed request or nothing.
		for (const [submissionId, why] of [['2', 'failed and superseded by its retry'], ['4', 'stopped'], ['5', 'still waiting'], ['7', 'no such turn']]) {
			assert.equal((await revise(practice, { id: fresh(submissionId), submissionId, words })).status, 404, why);
		}
		assert.equal((await revise(home, { id: fresh(8), submissionId: '1', words })).status, 404, 'a typed request is no answer');
		assert.equal((await revise(practice, { id: fresh(3), submissionId: '3', words: 'The retry can be revised' })).status, 201);
		for (const [bad, why] of [['   ', 'blank'], ['x'.repeat(4001), 'too long'], ['a\u0000b', 'a character the store cannot keep']]) {
			assert.equal((await revise(practice, { id: fresh(9), submissionId: '1', words: bad })).status, 400, why);
		}
		assert.equal((await revise(practice, { id: 'not-a-uuid', submissionId: '1', words })).status, 400);
		// A bounded number of versions per answer, so the journal's read stays bounded, even with two saves at once (Astra, PR 631).
		for (let n = 2; n <= 18; n++) assert.equal((await revise(practice, { id: fresh(100 + n), submissionId: '1', words: `version ${n}` })).status, 201);
		const same = { id: fresh(119), submissionId: '1', words: 'version 19' };
		assert.deepEqual((await Promise.all([revise(practice, same), revise(practice, same)])).map((each) => each.status).sort(), [200, 201]);
		const racing = await Promise.all([revise(practice, { id: fresh(120), submissionId: '1', words: 'version 20' }),
			revise(practice, { id: fresh(121), submissionId: '1', words: 'version 21' })]);
		assert.deepEqual(racing.map((each) => each.status).sort(), [201, 409]);
		assert.equal(await revisions.count(practice, '1'), 20);
		assert.equal((await revise(practice, { id: fresh(200), submissionId: '1', words: 'one too many' })).status, 409);
		// While the room's check is due, earlier work stays hidden: no new revision, a replay of a kept one is acknowledged
		// without its words, and the kept ones wait with the rest.
		now = start + 400 * 24 * hour;
		assert.equal((await revise(practice, { id: fresh(300), submissionId: '1', words: 'During the check' })).status, 409);
		const replay = await revise(practice, { id, submissionId: '1', words });
		assert.equal(replay.status, 200);
		assert.deepEqual(await replay.json(), { revision: { id } });
		const held = await journalBody();
		assert.equal(held.includes('It must check'), false, 'a due room holds back its revisions too');
	} finally {
		await store.close();
		await revisions.close();
	}
});

test('a revision belongs to the learner who wrote it: after a guest id moves to another account, the new owner never sees it (Astra, PR 631)', async () => {
	const { createSqliteRevisionStore } = await import('../src/server/revision-store.ts');
	const guest = 'guest_cccccccc-cccc-4ccc-8ccc-cccccccccccc';
	const a = 'user_dddddddd-dddd-4ddd-8ddd-dddddddddddd';
	const b = 'user_eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
	const { home, practice, logs } = revisionFixture(guest);
	const engine = { snapshot: async (id) => logs[id] ?? { revision: 0, submissions: [], messages: [] } };
	const store = createSqliteSkillMapStore(':memory:');
	const revisions = createSqliteRevisionStore(':memory:');
	let people = [a, guest];
	const app = new Hono();
	mountJournalRoute(app, store, engine, () => start + hour, async () => people, revisions);
	const revisionsShown = async () => JSON.parse(await (await app.request(`/${encodeURIComponent(practice)}/journal`)).text())
		.journal.other.find((each) => each.words === 'It prints numbers').card.revisions;
	try {
		await store.saveMap(home, map);
		await store.linkMap(practice, home, 'base-case', new Date(start), 'practice');
		const id = '44444444-4444-4444-8444-444444444444';
		assert.equal((await app.request(`/${encodeURIComponent(practice)}/journal/revisions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ id, submissionId: '1', words: 'A wrote this' }) })).status, 201);
		assert.equal((await revisions.get(id)).writer, a, 'kept under the signed-in writer, not the guest id that owns the chat');
		assert.deepEqual((await revisionsShown()).map((each) => each.words), ['A wrote this']);
		// A guest's own save, retried word for word after they sign in: the same revision, kept under the guest id.
		const asGuest = '55555555-5555-4555-8555-555555555555';
		const post = (body) => app.request(`/${encodeURIComponent(practice)}/journal/revisions`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ submissionId: '1', ...body }) });
		people = [guest];
		assert.equal((await post({ id: asGuest, words: 'Guest wrote this' })).status, 201);
		people = [a, guest];
		const retried = await post({ id: asGuest, words: 'Guest wrote this' });
		assert.equal(retried.status, 200, 'an exact retry after sign-in is the same revision, not a conflict');
		assert.deepEqual(await retried.json(), { revision: { id: asGuest } });
		assert.equal((await revisions.get(asGuest)).writer, guest, 'the stored writer stays');
		people = [b, guest];
		assert.equal((await post({ id, words: 'A wrote this' })).status, 409, 'A\'s revision id is never B\'s, word for word or not');
		assert.deepEqual((await revisionsShown()).map((each) => each.words), ['Guest wrote this'], 'B took over the guest id and its words, not A\'s revision');
	} finally {
		await store.close();
		await revisions.close();
	}
});

test('the journal of a room from the learner\'s own page is titled by the room, not the whole goal', () => {
	const goal = 'Explain why a cell swells in fresh water, and why the same cell shrinks when the water around it holds more salt';
	const view = mapView(pageMap({ goal }), []);
	assert.equal(journalView(view, [], [], start).title, view.rooms[0].title);
	assert.notEqual(view.rooms[0].title, goal);
});
