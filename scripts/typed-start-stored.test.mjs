import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { curatedById } from '../src/learning/curated-maps.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';
import { keepStartStep, storedTypedStart } from './typed-start-fixture.mjs';

// Typed words open no library map any more (typed-topic.test.mjs), but the chats they opened are stored, and a learner can
// go on in one. These are the promises such a chat keeps, on a real engine that reads the stored step.
const owner = 'learner-stored';
const id = `${owner}:one`;
const correct = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
const written = curatedById('recursion').checks.get('base-case');
const answers = ['It must check whether n is zero first, or the calls never end.', 'It would never stop, so the stack would overflow.', 'A folder with no folders inside it.'];

/** A stored chat whose first reply was `opening`, opened again. `fail.at` names the read that fails, once, on the next send. */
const stored = (opening, run) => engineFixture({ script: [...opening], judge: () => correct }, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const settings = { ...options, curatedMaps: true, pageRooms: true };
	const read = (engine) => engine.snapshot(id);
	const ended = async (engine) => {
		for (let attempt = 0; attempt < 500 && !(await read(engine)).submissions.at(-1)?.outcome; attempt++) await delay(20);
		await settle();
	};
	const before = await openEngine(settings);
	await before.submit(id, 'I want to learn recursion.');
	await ended(before);
	await before.close();
	keepStartStep(options.target.filename, await storedTypedStart(store, id));
	const fail = {};
	const once = (name, lookup) => async (...args) => {
		if (fail.at !== name) return lookup(...args);
		delete fail.at;
		throw new Error('map offline');
	};
	const engine = await openEngine({ ...settings, skillMap: { ...store, linkedRoom: once('linkedRoom', store.linkedRoom.bind(store)) },
		learnerIds: once('learner', async (user) => [user]) });
	const send = async (text) => { await engine.submit(id, text); await ended(engine); };
	try { await run({ store, fail, send, submit: (text) => engine.submit(id, text), read: () => read(engine) }); }
	finally { await engine.close(); await store.close(); }
});

test('an answer whose written question cannot be read is refused, and sent again it answers that question', () => stored(['Let us start.'], async ({ fail, send, submit, read }) => {
	fail.at = 'linkedRoom';
	await assert.rejects(submit(answers[0]), { message: 'Your map could not be checked. Please try again.' });
	assert.equal(fail.at, undefined, 'the read failed');
	assert.equal((await read()).submissions.length, 1, 'nothing was stored');
	await send(answers[0]);
	assert.equal((await read()).submissions[1].step.open.question, written[0].prompt);
}));

test('after its room ended the chat goes on ungraded, also when the learner cannot be looked up', () => stored(['Let us start.'], async ({ store, fail, send, read }) => {
	for (const text of answers) await send(text);
	fail.at = 'learner';
	await send('A leaf has no children, so the walk stops there.');
	assert.equal(fail.at, undefined, 'the lookup failed');
	const { submissions } = await read();
	assert.deepEqual(submissions.map(({ step, outcome }) => [step?.kind, outcome]), [['curated-start', 'completed'],
		['room-next', 'completed'], ['room-next', 'completed'], ['room-next', 'completed'], ['room-over', 'completed']]);
	assert.deepEqual((await store.mapChecks(id, [owner])).map(({ submissionId }) => submissionId), submissions.slice(1, 4).map((entry) => entry.id));
}));

const told = 'It must check for zero, or the calls never end.';
// A full answer marked after its words is counted another way than a hint (late-mark.ts).
for (const kind of ['hint', 'full_answer']) test(`what the tutor wrote and marked as ${kind} in the opening never shows`, () => stored([{ says: told, calls: 'mark_reveal', input: { kind } }, 'Ready?'], async ({ store, send, read }) => {
	const [opening] = (await read()).messages.filter((message) => message.role === 'assistant');
	assert.deepEqual([opening.text.includes(told), opening.text.endsWith(written[0].prompt), opening.tools, opening.data], [false, true, undefined, undefined]);
	await send(answers[0]);
	assert.deepEqual((await store.mapChecks(id, [owner])).map(({ item, seenHelp }) => [item, seenHelp]), [[0, true]], 'an answer with the tutor is practice');
}));
