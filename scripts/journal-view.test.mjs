import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drawMap, recordCheck } from '../src/learning/skill-map.ts';
import { mapView } from '../src/learning/skill-map-view.ts';
import { journalView } from '../src/learning/journal-view.ts';
import { learnerWordsFromHistory } from '../src/ui/chat-turns.ts';
import { formatSteeringMessage } from '../src/ui/steering.ts';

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
		['answer 2', { mark: 'helped' }],
	]);
	assert.equal(room(view, 'base-case').entries[0].question, 'question 0', 'the question it answered comes along');
	assert.equal(room(view, 'base-case').entries[0].at, new Date(start).toISOString());
	assert.deepEqual(view.other, [{ submissionId: 's3', words: 'Can you say that again?' }], 'no check, no note');
	assert.equal(room(view, 'call-stack'), undefined, 'a room with nothing written in it stays out');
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
		{ mark: 'notYet', missing: 'Mixes up the step and the stop' }, { mark: 'helped', missing: 'Forgets the stop' },
	]);
});

test('sure and wrong, then right on their own later: the note says when it was fixed', () => {
	const checks = checksFor([{ result: 'wrong', confidence: 'sure' }, { result: 'correct', aided: true }, { result: 'correct', hours: 30 }]);
	const [sure, helped] = room(journal(checks, said(3)), 'base-case').entries;
	assert.equal(sure.note.fixedAt, new Date(start + 30 * hour).toISOString(), 'a helped right answer does not count as the fix');
	assert.equal(helped.note.fixedAt, undefined);
	const unsure = checksFor([{ result: 'wrong', confidence: 'unsure' }, { result: 'correct' }]);
	assert.equal(room(journal(unsure, said(2)), 'base-case').entries[0].note.fixedAt, undefined, 'only a confident error is called out');
});

test('the growth pair needs two answers without help at least 12 hours apart', () => {
	const sameSitting = checksFor([{ result: 'partial' }, { result: 'correct', hours: 6 }]);
	assert.equal(room(journal(sameSitting, said(2)), 'base-case').growth, undefined);
	const spaced = checksFor([{ result: 'partial' }, { result: 'correct', aided: true, hours: 20 }, { result: 'correct', hours: 26 }]);
	const growth = room(journal(spaced, said(3)), 'base-case').growth;
	assert.deepEqual([growth.first.words, growth.latest.words], ['answer 0', 'answer 2'], 'a helped answer is never one of the pair');
	const placed = checksFor([{ kind: 'placement', unprompted: false, result: 'partial' }, { result: 'correct', hours: 26 }]);
	assert.equal(room(journal(placed, said(2)), 'base-case').growth, undefined, 'a placement from the opener is not an answer');
});

test('a room is due once its next check has come', () => {
	const checks = checksFor([{ result: 'correct' }]);
	assert.equal(room(journal(checks, said(1), start + 2 * hour), 'base-case').due, false);
	assert.equal(room(journal(checks, said(1), start + 25 * hour), 'base-case').due, true);
});

test('practice turns from a linked conversation join on their prefixed ids', () => {
	const checks = checksFor([{ submission: 'conv-b/s4', result: 'correct' }]);
	const view = journal(checks, [{ submissionId: 's4', words: 'home turn' }, { submissionId: 'conv-b/s4', words: 'practice turn' }]);
	assert.deepEqual(room(view, 'base-case').entries.map((entry) => entry.words), ['practice turn']);
	assert.deepEqual(view.other.map((entry) => entry.words), ['home turn']);
});

test('learner words keep what the learner saw and leave out help presses and steering', () => {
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
		user('5', 'Because nothing smaller is left'),
	] });
	assert.deepEqual(words, [
		{ submissionId: '1', words: 'Teach me recursion' },
		{ submissionId: '3', words: 'n equals 0', question: 'Think about the smallest input.\nWhich call stops?' },
		{ submissionId: '5', words: 'Because nothing smaller is left', question: 'Smaller step.' },
	]);
});
