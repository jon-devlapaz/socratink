import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { curatedFor, curatedLibrary, isCurated } from '../src/learning/curated-maps.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { curatedStartStep } from '../src/server/curated-start.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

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
