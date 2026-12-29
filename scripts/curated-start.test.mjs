import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { curatedById, isCurated } from '../src/learning/curated-maps.ts';
import { withWrittenEnding } from '../src/learning/step.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { roomNextStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';
import { storedTypedStart } from './typed-start-fixture.mjs';

// Chats that typed words opened on a library map before 2026-12-29 are still read (typed-start-fixture.mjs), and what any
// library room's reply shows. Failure case: the tutor's text map re-draws the library map.
const owner = 'learner-curated';
const id = `${owner}:one`;
const firstQuestion = 'A function counts down from n by calling itself with n − 1. What must it check first, and what happens if it doesn’t?';

test('the tutor\'s text map never re-draws a curated map', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await storedTypedStart(store, id);
		const textMap = 'Good start.\n\n```text\nTopic: recursion\nbase case       [####......]  2/5\ncall stack      [##........]  1/5\n```\n\nWhat does factorial(1) return?';
		const drafted = JSON.stringify({ goal: 'Recursion', rooms: [{ id: 'a', title: 'A', canDo: 'Do A' }, { id: 'b', title: 'B', canDo: 'Do B', goal: true }],
			doors: [{ from: 'a', to: 'b' }], placements: [] });
		const grade = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
		const complete = async (prompt) => prompt.startsWith('You plan a skill map') ? drafted : grade;
		const turns = [['I want to learn recursion.', firstQuestion], ['It must check n == 0, or it never stops.', textMap]];
		const snapshot = { revision: 1, submissions: turns.map(([text], index) => ({ id: String(index + 1), text, outcome: 'completed' })),
			messages: turns.flatMap(([text, reply], index) => [{ role: 'user', submissionId: String(index + 1), text },
				{ role: 'assistant', submissionId: String(index + 1), text: reply }]) };
		const judged = await judgeSubmission({ store, complete, conversationId: id, snapshot, submissionId: '2' });
		assert.notEqual(judged.map, 'redrawn');
		assert.equal(judged.grade, 'recorded', 'the answer to the fixed question is graded on the curated map');
		assert.ok(isCurated(await store.latestMap(id, [owner])));
	} finally { await store.close(); }
});

const correct = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
test('help that any failed or stopped opening had shown counts for the first written answer: a marked hint or an explanation at length', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	const explained = 'Every recursive function needs a case that it can answer without calling itself. That case is the base case. A countdown from n stops when n reaches zero and returns there. '
		+ 'Without that check each call makes another call with a smaller number, the numbers go below zero, and the calls go on until the program runs out of room and stops with an error.';
	const hinted = { outcome: 'aborted', reply: 'Think of zero.', data: { reveal: [{ kind: 'hint' }] } };
	const silent = { outcome: 'failed', reply: '' };
	let chats = 0;
	/** Whether the first written answer is stored as one after help. `lost`: the openings whose reply failed or was stopped.
	 * `tries`: answers after the room opened whose reply was lost, so the question stayed open. With `opened` false no reply
	 * opened the room: the last stopped opening had shown the question, and the answer to it has no step. */
	const seenHelp = async (lost, { tries = [], opened = true } = {}) => {
		const chat = `${owner}:lost-${chats += 1}`;
		const start = await storedTypedStart(store, chat);
		const answer = { text: 'It must check whether n is zero first, or the calls never end.',
			...(opened ? { step: { kind: 'room-next', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas } } } : {}) };
		const turns = [...lost.map((reply) => ({ text: 'I want to learn recursion.', step: start, ...reply })),
			...(opened ? [{ text: 'I want to learn recursion.', step: start, outcome: 'completed', reply: `Let's start.\n\n${firstQuestion}` }] : []),
			...tries.map((reply) => ({ ...answer, ...reply })), { ...answer, outcome: 'completed', reply: 'Yes.' }];
		// As the engine gives it: a reply that showed nothing is no message.
		const snapshot = { revision: 1, submissions: turns.map(({ text, step, outcome }, index) => ({ id: String(index + 1), text, step, outcome })),
			messages: turns.flatMap(({ text, reply, data }, index) => [{ role: 'user', submissionId: String(index + 1), text },
				...(reply || data ? [{ role: 'assistant', submissionId: String(index + 1), text: reply, ...(data ? { data } : {}) }] : [])]) };
		const why = [];
		assert.deepEqual(await judgeSubmission({ store, complete: async () => correct, conversationId: chat, snapshot, submissionId: String(turns.length), why: (facts) => why.push(facts) }), { grade: 'recorded' });
		const [check, ...others] = await store.mapChecks(chat, [owner]);
		assert.deepEqual([check.item, others.length], [0, 0], 'one grade, on the first written question');
		assert.equal(why.some((facts) => facts['socratink.help.lost_opening'] === true), check.seenHelp, 'the trace says why');
		return check.seenHelp;
	};
	try {
		assert.equal(await seenHelp([{ outcome: 'failed', reply: explained }]), true, 'an explanation at length, before the reply failed');
		assert.equal(await seenHelp([hinted, silent]), true, 'a marked hint, two tries back');
		assert.equal(await seenHelp([{ outcome: 'aborted', reply: 'Let us' }, hinted]), true, 'or in the try just before the room opened');
		assert.equal(await seenHelp([hinted], { tries: [silent] }), true, 'also when the reply to a first try at the answer was lost');
		const asked = { outcome: 'aborted', reply: `Let's start.\n\n${firstQuestion}` };
		assert.equal(await seenHelp([hinted, asked], { opened: false }), true, 'and when the opening sent again was stopped after it showed the question');
		assert.equal(await seenHelp([{ outcome: 'failed', reply: 'Sure, one question first.' }, { outcome: 'aborted', reply: 'Let us' }]), false, 'words that were no help');
		assert.equal(await seenHelp([{ outcome: 'aborted', reply: 'Let us' }], { tries: [silent] }), false, 'nor with a lost reply that showed nothing');
		assert.equal(await seenHelp([{ outcome: 'aborted', reply: 'Let us' }, asked], { opened: false }), false, 'nor with two stopped openings that showed no help');
		assert.equal(await seenHelp([]), false, 'no lost opening');
	} finally { await store.close(); }
});

test('after a lost opening, the answer to a hint the learner asked for is stored with help, also when the tutor did not mark the hint', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	let chats = 0;
	const seenHelp = async (...said) => {
		const chat = `${owner}:hint-${chats += 1}`;
		const start = await storedTypedStart(store, chat);
		const turns = [{ text: 'I want to learn recursion.', step: start, outcome: 'failed' }, ...said.map(([text, reply]) => ({ text, reply, outcome: reply ? 'completed' : 'failed' })),
			{ text: 'Check n == 0 or the calls never end.', reply: 'Yes.', outcome: 'completed' }];
		const snapshot = { revision: 1, submissions: turns.map(({ text, step, outcome }, index) => ({ id: String(index + 1), text, step, outcome })),
			messages: turns.flatMap(({ text, reply }, index) => [{ role: 'user', submissionId: String(index + 1), text },
				...(reply ? [{ role: 'assistant', submissionId: String(index + 1), text: reply }] : [])]) };
		assert.deepEqual(await judgeSubmission({ store, complete: async () => correct, conversationId: chat, snapshot, submissionId: String(turns.length) }), { grade: 'recorded' });
		return (await store.mapChecks(chat, [owner]))[0].seenHelp;
	};
	const question = 'What stops the countdown?';
	try {
		assert.equal(await seenHelp(['Can I get a hint?', `Think about the smallest input. ${question}`]), true);
		for (const request of ['Could you please give me a hint about where to start?', 'Could you give me some hints about where to start?', 'Can you give me some clues?', 'Can I get a nudge?']) {
			assert.equal(await seenHelp([request, `Think about the smallest input. ${question}`]), true, request);
		}
		assert.equal(await seenHelp(['Can I get a hint?', 'Think about the smallest input.'], ['ok', question]), true, 'also past a bare ok');
		assert.equal(await seenHelp(['Hello?', question]), false, 'no hint was asked for');
		assert.equal(await seenHelp(['Can I get a hint?', ''], ['Hello?', question]), false, 'a hint that never came is no help');
	} finally { await store.close(); }
});

test('in a room that opened, the word "hint" is no help: the answers to its written questions stay the learner\'s own', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	let chats = 0;
	try {
		for (const [topic, ...answers] of [['Quiz me on recursion without hints.', 'Check n == 0 or the calls never end.', 'It gets smaller.', 'The base case.'],
			['Recursion. No hints please.', 'Check n == 0 or the calls never end.', 'It gets smaller.'],
			['I want to learn recursion.', 'No hints: check n == 0 or the calls never end.', 'It gets smaller.']]) {
			const chat = `${owner}:no-hints-${chats += 1}`;
			const step = await storedTypedStart(store, chat);
			const snapshot = { revision: 1, submissions: [{ id: '1', text: topic, step, outcome: 'completed' }],
				messages: [{ role: 'user', submissionId: '1', text: topic }, { role: 'assistant', submissionId: '1', text: withWrittenEnding('', step) }] };
			for (const text of answers) {
				const id = String(snapshot.submissions.length + 1);
				const next = await roomNextStep(store, chat, snapshot, { text });
				assert.equal(next.kind, 'room-next', text);
				snapshot.submissions.push({ id, text, step: next, outcome: 'completed' });
				snapshot.messages.push({ role: 'user', submissionId: id, text }, { role: 'assistant', submissionId: id, text: withWrittenEnding('Yes.', next) });
				assert.deepEqual(await judgeSubmission({ store, complete: async () => correct, conversationId: chat, snapshot, submissionId: id }), { grade: 'recorded' });
			}
			const checks = (await store.checks(chat, [owner])).filter((check) => check.kind !== 'placement');
			assert.deepEqual(checks.map((check) => check.seenHelp ?? false), answers.map(() => false), topic);
		}
	} finally { await store.close(); }
});

// Failure case (review of PR 716, 2026-12-27): code drops the tutor's own copy of the next written question, with what followed it, once the reply ends, and the grade
// reads the finished reply. But the running reply showed all of it. So an explanation of the next answer was read in full, and that answer was stored as the learner's own work.
const tokens = { map: 'language-models', room: 'tokens', right: 'It makes the tokens The, cat and sat, and the full stop is a token too.' };
const baseCase = { map: 'recursion', room: 'base-case', right: 'It must check for zero and stop there, or it calls itself forever.' };
const written = ({ map, room }) => curatedById(map).checks.get(room)[1].prompt;
/** A visit to a room the learner picked in the library. */
const pick = async (store, chat, { map, room }) => {
	await store.saveMap(curatedHomeId(owner, map), curatedById(map).map);
	await store.linkMap(chat, curatedHomeId(owner, map), room, undefined, 'study');
};
const [scene, asks] = written(tokens).split(/(?<=\.) /u);
const answersIt = 'It reads the word as a row of smaller pieces that it does know. For replaying that is re, then play, then ing, three tokens in a row. '
	+ 'The same trick works for every word, because the list of tokens also holds single letters, so a word it has never met is spelled out from short pieces. '
	+ 'A rare word just costs more tokens than a common one, which is the reason no word is ever unreadable to the model.';
const shortHint = 'Remember that an empty list adds up to zero.';
for (const [where, topic, told, pieces, shows] of [
	['after its own copy of the next written question', tokens, answersIt, [`**${scene} ${asks}**`, `\n\n${answersIt}`], false],
	['inside its own copy of it', tokens, answersIt, [scene, `\n\n${answersIt}\n\n`, asks], false],
	['after its own copy of it, in one short line that reads as an instruction', baseCase, shortHint, [written(baseCase), ` ${shortHint}`], false],
	['above its own copy of it', tokens, answersIt, [`${answersIt}\n\n`, `${scene} ${asks}`], true],
]) {
	const script = ['Yes, that is right.\n\n', ...pieces];
	test(`what a room reply explains ${where} ${shows ? 'shows and stays, and in a finished reply it counts as help' : 'never shows: not while it runs, not once it ended, not after Stop'}`, () => engineFixture({
		script: [{ holds: script }, { streams: script }, 'Yes.'],
		judge: () => JSON.stringify({ roomId: topic.room, kind: 'recall', unprompted: true, aided: false, result: 'correct' }),
	}, async ({ options, settle, prompts }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		const chat = `${owner}:tail`;
		const reply = async (id) => (await engine.snapshot(chat)).messages.find((message) => message.role === 'assistant' && message.submissionId === String(id))?.text ?? '';
		/** Every text the reply had on the screen: until it ended, or until its last piece had come and Stop was pressed. */
		const read = async (id, stop) => {
			const seen = new Set();
			for (const until = Date.now() + script.length * 300 + 600; stop ? Date.now() < until : !(await engine.snapshot(chat)).submissions.find((entry) => entry.id === String(id))?.outcome; await delay(20)) seen.add(await reply(id));
			if (stop) await engine.abort(chat, id);
			await settle();
			return [...seen, await reply(id)];
		};
		try {
			await pick(store, chat, topic);
			const stopped = await read(await engine.submit(chat, topic.right), true);
			const ended = await read(await engine.submit(chat, topic.right), false);
			for (const seen of [stopped, ended]) {
				assert.ok(seen.slice(0, -1).some((text) => text.includes(written(topic).slice(0, 40))), 'the test read the reply while it wrote its copy of the question');
				assert.equal(seen.some((text) => text.includes(told)), shows);
			}
			assert.equal(stopped.at(-1), stopped.at(-2), 'Stop changes nothing on the screen');
			assert.equal(ended.at(-1), `Yes, that is right.\n\n${shows ? `${told}\n\n` : ''}${written(topic)}`, 'once it ended, the question shows once and last');
			await engine.submit(chat, 'My own answer to the next question.');
			await settle();
			assert.equal((await store.mapChecks(chat, [owner])).at(-1).seenHelp, shows, 'the next answer is stored with help only when the explanation showed');
			assert.equal(prompts.at(-1).includes(told), shows, 'and the grader reads what the learner read');
		} finally { await engine.close(); await store.close(); }
	}));
}

test('a short hint that follows the tutor\'s own copy of the question that stays open is still there once the reply ended', () => engineFixture({
	script: ['Yes.', { calls: 'mark_reveal', input: { kind: 'hint' } }, `Look at your empty list again. ${written(baseCase)} ${shortHint}`],
	judge: () => JSON.stringify({ roomId: baseCase.room, kind: 'recall', unprompted: true, aided: false, result: 'partial' }),
}, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true });
	const chat = `${owner}:hint`;
	try {
		await pick(store, chat, baseCase);
		for (const text of [baseCase.right, 'The empty list, and it returns 1.']) { await engine.submit(chat, text); await settle(); }
		const { messages, submissions } = await engine.snapshot(chat);
		assert.equal(submissions.at(-1).step.repair, 'asked', 'the hint leaves the answered question open');
		assert.equal(messages.at(-1).text, `Look at your empty list again. ${shortHint}\n\n${written(baseCase)}`);
	} finally { await engine.close(); await store.close(); }
}));
