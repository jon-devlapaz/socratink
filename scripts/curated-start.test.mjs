import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { curatedFor, curatedLibrary, isCurated } from '../src/learning/curated-maps.ts';
import { unopenedStart, withWrittenEnding } from '../src/learning/step.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { curatedStartStep } from '../src/server/curated-start.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { roomNextStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Failure cases: a first message about a curated topic starts on a model-drafted map and the tutor's own
// diagnostic; a topic word inside another word matches; a conversation that already has a map, or was
// started at a room, gets its map replaced; the tutor's text map re-draws the curated map; the setting
// off still changes the tutor's prompt.
const owner = 'learner-curated';
const id = `${owner}:one`;
const firstQuestion = 'A function counts down from n by calling itself with n − 1. What must it check first, and what happens if it doesn’t?';

test('a first message names a curated topic by a whole word, plural allowed', () => {
	assert.equal(curatedFor('I want to learn recursion')?.topic, curatedFor('Recursive functions confuse me')?.topic);
	assert.ok(curatedFor('Why do screening tests give false positives?'));
	assert.ok(curatedFor('Teach me utilitarianism, the Bentham kind'));
	assert.equal(curatedFor('I want to learn how rivers form'), undefined);
	assert.equal(curatedFor('nonrecursive grammars'), undefined, 'an alias inside another word is no match');
});

// Failure case: the library shows "Utilitarianism", and a learner who typed that name got no library room. Its aliases
// held "utilitarian" and its authors, and a whole word does not match a longer one.
test('every library topic opens on the name the library shows for it', () => {
	for (const { id, topic } of curatedLibrary()) {
		assert.equal(curatedFor(`I want to learn ${topic}.`)?.id, id, `the name "${topic}"`);
		assert.equal(curatedFor(id.replace(/-/g, ' '))?.id, id, `the id "${id}"`);
	}
});

test('a curated topic saves its map and opens on the first room\'s fixed question', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		const step = await curatedStartStep(store, id, 'I want to learn recursion.');
		assert.equal(step?.kind, 'curated-start');
		assert.equal(step.roomTitle, 'Base case');
		assert.equal(step.question, firstQuestion);
		const saved = await store.latestMap(id, [owner]);
		assert.ok(saved && isCurated(saved));
		// The first message was refused after its slow read had saved the map (lookup-failure.test.mjs). Sent again, it opens the room all the same.
		assert.deepEqual(await curatedStartStep(store, id, 'more recursion please'), step);
		const other = 'Teach me utilitarianism, the Bentham kind';
		assert.ok(curatedFor(other), 'another library topic');
		assert.equal(await curatedStartStep(store, id, other), undefined, 'a conversation with another map keeps it');
		assert.deepEqual(await store.latestMap(id, [owner]), saved, 'and that map is the one it had');
		assert.equal(await curatedStartStep(store, id.replace('one', 'two'), 'How do rivers form?'), undefined);
	} finally { await store.close(); }
});

test('a conversation started at a room of an earlier map keeps that map', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		const home = `${owner}:home`;
		const earlier = drawMap({ goal: 'Write loops', rooms: [{ id: 'for', title: 'For loops', canDo: 'Write a for loop' },
			{ id: 'while', title: 'While loops', canDo: 'Write a while loop' }, { id: 'break', title: 'Break', canDo: 'Stop a loop early' },
			{ id: 'nested', title: 'Nested loops', canDo: 'Write a loop in a loop', goal: true }],
			doors: [{ from: 'for', to: 'while' }, { from: 'while', to: 'break' }, { from: 'break', to: 'nested' }] }).value;
		assert.ok(earlier);
		await store.saveMap(home, earlier);
		await store.linkMap(id, home, 'for');
		assert.equal(await curatedStartStep(store, id, 'recursion'), undefined);
		assert.equal(await store.latestMap(id, [owner]), undefined);
		// A conversation that holds a map of the learner's own, which is no library map, keeps it as well.
		const drawn = `${owner}:drawn`;
		await store.saveMap(drawn, earlier);
		const kept = await store.latestMap(drawn, [owner]);
		assert.equal(await curatedStartStep(store, drawn, 'recursion'), undefined);
		assert.deepEqual(await store.latestMap(drawn, [owner]), kept);
	} finally { await store.close(); }
});

test('the tutor\'s text map never re-draws a curated map', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await curatedStartStep(store, id, 'I want to learn recursion.');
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

/** Runs one first message through the engine against a fake model and returns the tutor's system prompts. */
async function firstTurn(curatedMaps) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-curated-'));
	const systems = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const first = messages[0];
		const text = (content) => typeof content === 'string' ? content : content.map((part) => part.text ?? '').join('');
		if (first.role === 'system') systems.push(text(first.content));
		const reply = first.role === 'system' ? firstQuestion : '{"skip":true}';
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta, finish_reason = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: reply });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${server.address().port}/v1`,
		contextWindow: 128000, maxTokens: 4096 };
	const store = createSqliteSkillMapStore(':memory:');
	const background = [];
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, resolveModel: async () => config,
		skillMap: store, curatedMaps, keepAlive: (work) => background.push(work) });
	try {
		await engine.submit(id, 'I want to learn recursion.');
		for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
		await Promise.all(background);
		const [submission] = (await engine.snapshot(id)).submissions;
		return { step: submission.step?.kind, systems, map: await store.latestMap(id, [owner]) };
	} finally {
		await engine.close(); await store.close();
		server.closeAllConnections(); await new Promise((resolve) => server.close(resolve));
		await rm(directory, { recursive: true, force: true });
	}
}

test('with the setting on, the engine opens a curated topic on its map and the note reaches the tutor', async () => {
	const on = await firstTurn(true);
	assert.equal(on.step, 'curated-start');
	assert.ok(on.systems.some((system) => system.includes(firstQuestion)), 'the fixed question reaches the tutor');
	assert.ok(on.map && isCurated(on.map));
});

test('with the setting off, the first turn is unchanged', async () => {
	const off = await firstTurn(false);
	assert.equal(off.step, undefined);
	assert.ok(!off.systems.some((system) => system.includes(firstQuestion)));
	assert.equal(off.map, undefined);
});

// Failure case: the reply that opens a curated topic's room failed, or the learner stopped it, so it asked nothing. The
// next message had no step, and neither had any after it. The chat ran on the library map with no written question: code
// did not know a hint in it, and the answer after that hint was stored as the learner's own work.
const correct = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
for (const [name, lost, lookupDown] of [['failed', { fails: true }], ['was stopped', { holds: 'Let us' }], ['failed, with the learner lookup down on the next message', { fails: true }, true]]) {
	test(`a curated topic whose opening reply ${name} opens its room on the next message`, () => engineFixture({ script: [lost, 'Let us start.', 'Think about the smallest input it could get.', 'Yes.'], judge: () => correct }, async ({ options, settle, requests }) => {
		const store = createSqliteSkillMapStore(':memory:');
		let down = false;
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true,
			learnerIds: async (user) => { if (down) { down = false; throw new Error('map offline'); } return [user]; } });
		const read = () => engine.snapshot(id);
		const send = async (text) => { await engine.submit(id, text); await settle(); };
		try {
			const first = await engine.submit(id, 'I want to learn recursion.');
			if (lost.holds) {
				while (!requests.length) await delay(20);
				await engine.abort(id, first);
			}
			await settle();
			const [{ step: start, outcome }] = (await read()).submissions;
			assert.equal(start.kind, 'curated-start');
			assert.notEqual(outcome, 'completed');
			down = lookupDown === true;
			await send('I want to learn recursion.');
			assert.equal(down, false);
			await send('Can I get a hint?');
			await send('It must check whether n is zero first, or the calls never end.');
			const { submissions, messages } = await read();
			assert.deepEqual(submissions.map(({ step, outcome: ended }) => [step?.kind, ended === 'completed']),
				[['curated-start', false], ['curated-start', true], ['room-help', true], ['room-next', true]]);
			assert.deepEqual(submissions[1].step, start, 'the same room and the same written question');
			assert.ok(messages.find((message) => message.role === 'assistant' && message.submissionId === submissions[1].id).text.endsWith(firstQuestion), 'the question shows under the reply');
			assert.equal(submissions[3].step.open.question, firstQuestion);
			assert.deepEqual((await store.mapChecks(id, [owner])).map(({ submissionId, item, seenHelp }) => [submissionId, item, seenHelp]),
				[[submissions[3].id, 0, true]], 'only the answer is graded: on that question, and as an answer after help');
		} finally { await engine.close(); await store.close(); }
	}));
}

// Failure case (review of PR 707): any next message took the start again, also one with other words. The tutor's reply to
// those words was then replaced by the room's opening and never counted as help, so the answer after it was stored as the
// learner's own work, and a goal from the learner's page was answered in this room. Send again sends the topic again.
test('after a lost opening, only a message that names the topic again opens the room', () => engineFixture({ script: [{ fails: true }, 'I am here.', { fails: true }, 'Sure.', { fails: true }, 'About your page.', { fails: true }, 'About your page.', { fails: true }, 'Let us start.'], judge: () => correct }, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	let down = false;
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true,
		learnerIds: async (user) => { if (down) { down = false; throw new Error('map offline'); } return [user]; } });
	const walk = async (chat, next, page, lookupDown = false) => {
		await engine.submit(chat, 'I want to learn recursion.'); await settle();
		down = lookupDown;
		await engine.submit(chat, next, undefined, undefined, undefined, undefined, undefined, page); await settle();
		return (await engine.snapshot(chat)).submissions.map(({ step, outcome }) => [step?.kind, outcome === 'completed']);
	};
	try {
		assert.deepEqual(await walk(id, 'Hello? Are you there?'), [['curated-start', false], [undefined, true]], 'other words: no step, as before');
		assert.deepEqual(await walk(id.replace('one', 'other'), 'Teach me utilitarianism, the Bentham kind'), [['curated-start', false], [undefined, true]], 'another topic: no step either');
		// A first message with a page of the learner's own starts no typed topic (engine.ts openingStep), so neither does this one.
		const page = { id: '11111111-2222-3333-4444-555555555555', name: 'recursion-notes.txt', text: 'Recursion\n\nA function that calls itself needs a base case, or the calls never end.' };
		assert.deepEqual(await walk(id.replace('one', 'page'), 'Recursion, from my notes please.', page), [['curated-start', false], [undefined, true]], 'the topic with the learner\'s own page: no step');
		assert.deepEqual(await walk(id.replace('one', 'page-down'), 'Recursion, from my notes please.', page, true), [['curated-start', false], [undefined, true]], 'the same with the learner lookup down');
		assert.deepEqual(await walk(id.replace('one', 'two'), 'Recursion, please.'), [['curated-start', false], ['curated-start', true]]);
	} finally { await engine.close(); await store.close(); }
}));

// Failure cases (audits of PR 707): code writes the whole opening, but the tutor's own words showed while the reply ran. A
// hint or an explanation read there was help that the grade did not know of, on a first message as after a lost opening. So
// the learner sees none of them, and the answer to the question is their own work.
const taught = 'It must check for the base case, n is zero, or the calls never end. '.repeat(6);
for (const [name, lost] of [['marks a hint', [{ calls: 'mark_reveal', input: { kind: 'hint' } }, { holds: ['Think of zero: ', 'what would make the countdown stop there?'] }]], ['explains at length', [{ holds: [taught, taught] }]]]) {
	test(`the opening of a typed topic shows nothing of a reply that ${name}, live or stopped`, () => engineFixture({ script: [...lost, taught, 'Yes.'], judge: () => correct }, async ({ options, settle, requests }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		const shown = async () => (await engine.snapshot(id)).messages.filter((message) => message.role === 'assistant').map(({ text, tools, data }) => [text, tools, data]);
		const send = async (text) => { await engine.submit(id, text); await settle(); };
		try {
			const first = await engine.submit(id, 'I want to learn recursion.');
			while (requests.length < lost.length) await delay(20);
			for (let look = 0; look < 20; look += 1) { assert.deepEqual(await shown(), [], 'while the reply runs'); await delay(30); }
			await engine.abort(id, first);
			await settle();
			assert.deepEqual(await shown(), [], 'after Stop');
			await send('I want to learn recursion.');
			const opening = await shown();
			assert.deepEqual(opening, [[opening[0][0], undefined, undefined]]);
			assert.ok(opening[0][0].endsWith(firstQuestion) && !opening[0][0].includes('zero'), 'the finished opening is code\'s own words');
			await send('It must check whether n is zero first, or the calls never end.');
			const { submissions } = await engine.snapshot(id);
			assert.deepEqual((await store.mapChecks(id, [owner])).map(({ submissionId, item, seenHelp }) => [submissionId, item, seenHelp]), [[submissions[2].id, 0, false]]);
		} finally { await engine.close(); await store.close(); }
	}));
}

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
		const start = await curatedStartStep(store, chat, 'I want to learn recursion.');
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
		const start = await curatedStartStep(store, chat, 'I want to learn recursion.');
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
			const step = await curatedStartStep(store, chat, topic);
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

test('only a start that no reply completed is given again, and one stored before it named its room and key is left as it was', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		const step = await curatedStartStep(store, id, 'I want to learn recursion.');
		const sent = (outcome, at = step) => ({ id: 'one', text: 'I want to learn recursion.', outcome, step: at });
		const chat = (...submissions) => unopenedStart({ messages: [], submissions });
		assert.deepEqual(chat(sent('failed'), sent('aborted')), step);
		assert.equal(chat(sent('failed'), sent('completed')), undefined, 'a completed reply opened the room');
		assert.equal(chat(sent('failed'), { id: 'two', text: 'Hello?', outcome: 'completed' }), undefined, 'a chat that went on with no step stays as it is');
		assert.equal(chat(sent('failed'), { id: 'two', text: 'Hello?', outcome: 'failed' }), undefined, 'also when that message got no reply either');
		const { roomId: _room, keyIdeas: _key, ...legacy } = step;
		assert.equal(chat(sent('failed', legacy)), undefined);
	} finally { await store.close(); }
});

// Failure case (review of PR 716, 2026-12-27): code drops the tutor's own copy of the next written question, with what followed it, once the reply ends, and the grade
// reads the finished reply. But the running reply showed all of it. So an explanation of the next answer was read in full, and that answer was stored as the learner's own work.
const tokens = { says: 'I want to learn how a language model writes.', room: 'tokens', right: 'It makes the tokens The, cat and sat, and the full stop is a token too.' };
const baseCase = { says: 'I want to learn recursion.', room: 'base-case', right: 'It must check for zero and stop there, or it calls itself forever.' };
const written = ({ says, room }) => curatedFor(says).checks.get(room)[1].prompt;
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
		script: ['Let us start.', { holds: script }, { streams: script }, 'Yes.'],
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
			await engine.submit(chat, topic.says);
			await settle();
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
	script: ['Let us start.', 'Yes.', { calls: 'mark_reveal', input: { kind: 'hint' } }, `Look at your empty list again. ${written(baseCase)} ${shortHint}`],
	judge: () => JSON.stringify({ roomId: baseCase.room, kind: 'recall', unprompted: true, aided: false, result: 'partial' }),
}, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true });
	const chat = `${owner}:hint`;
	try {
		for (const text of [baseCase.says, baseCase.right, 'The empty list, and it returns 1.']) { await engine.submit(chat, text); await settle(); }
		const { messages, submissions } = await engine.snapshot(chat);
		assert.equal(submissions.at(-1).step.repair, 'asked', 'the hint leaves the answered question open');
		assert.equal(messages.at(-1).text, `Look at your empty list again. ${shortHint}\n\n${written(baseCase)}`);
	} finally { await engine.close(); await store.close(); }
}));
