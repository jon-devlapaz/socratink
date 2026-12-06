import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { stepNote } from '../src/learning/step.ts';
import { roomStartStep } from '../src/server/room-start.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

// Failure case: a learner places on a curated map, begins a room, and the tutor opens with its own
// "a few questions to see what you already know" diagnostic, re-asking what placement just asked
// (9 of 9 simulated learners on the preview, 2026-12-05). The begun room's placement result must
// set the first move: teach what they missed, finish what was half there, ask what they had.
const owner = 'learner-room';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);

async function placed(answers) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, curated.map);
	for (const [roomId, grade] of Object.entries(answers)) {
		const map = await store.latestMap(home, [owner]);
		const check = await gradePlacement(async () => JSON.stringify(grade), { map, checks: await store.checks(home, [owner]), roomId,
			check: curated.checks.get(roomId)[0], answer: grade.result === 'dontKnow' ? '' : 'an answer', at: '2026-12-05T20:00:00.000Z', model: 'test' });
		await store.recordCheck(home, check);
	}
	return store;
}

async function begin(store, roomId, n = 1) {
	const id = `${owner}:room-${n}`;
	await store.linkMap(id, home, roomId);
	return roomStartStep(store, id);
}

test('a room placement missed opens by teaching it, then its next check', async () => {
	const store = await placed({ 'base-case': { result: 'dontKnow' }, 'recursive-step': { result: 'wrong', misconception: 'thinks the number can grow' }, 'call-stack': { result: 'correct' } });
	try {
		const step = await begin(store, 'base-case');
		assert.equal(step.kind, 'room-start');
		assert.equal(step.move, 'teach');
		assert.equal(step.placementQuestion, curated.checks.get('base-case')[0].prompt);
		assert.equal(step.question, curated.checks.get('base-case')[1].prompt, 'the spent placement question is not asked again');
		assert.deepEqual(step.placed.map((room) => room.mark), ['new to them', 'new to them', 'had it']);
		// Simulated novices were taught the very answer to the question that followed (2026-12-06 re-run).
		assert.deepEqual(step.keyIdeas, curated.checks.get('base-case')[0].keyIdeas, 'teaching uses the spent question, not the one it asks');
		const note = stepNote(step);
		assert.match(note, /do not run a diagnostic of your own/);
		assert.match(note, /Teach the room's key idea first/);
		assert.match(note, /Do not answer the question you will ask/);
		assert.ok(note.includes(step.question));
		const wrong = await begin(store, 'recursive-step', 2);
		assert.equal(wrong.move, 'teach');
		assert.match(stepNote(wrong), /thinks the number can grow/);
	} finally { await store.close(); }
});

test('a room half there is finished; a room they had, or one not placed, opens on a check', async () => {
	const store = await placed({ 'base-case': { result: 'correct' }, 'recursive-step': { result: 'partial' } });
	try {
		assert.equal((await begin(store, 'recursive-step')).move, 'finish');
		const had = await begin(store, 'base-case', 2);
		assert.equal(had.move, 'ask');
		assert.equal(had.question, curated.checks.get('base-case')[1].prompt);
		assert.match(stepNote(had), /Do not teach before they answer/);
		const later = curated.map.rooms[3].id;
		const fresh = await begin(store, later, 3);
		assert.equal(fresh.move, 'ask');
		assert.equal(fresh.question, curated.checks.get(later)[0].prompt, 'a room placement never asked opens on its first check');
		assert.equal(fresh.placementQuestion, undefined);
	} finally { await store.close(); }
});

test('only a conversation begun at a room of a curated map gets this opening', async () => {
	const store = await placed({});
	try {
		assert.equal(await roomStartStep(store, `${owner}:plain`), undefined);
		const drawnHome = `${owner}:drawn`;
		const drawn = drawMap({ goal: 'Write loops', rooms: [{ id: 'for', title: 'For loops', canDo: 'Write a for loop' },
			{ id: 'while', title: 'While loops', canDo: 'Write a while loop' }, { id: 'break', title: 'Break', canDo: 'Stop a loop early' },
			{ id: 'nested', title: 'Nested loops', canDo: 'Write a loop in a loop', goal: true }],
			doors: [{ from: 'for', to: 'while' }, { from: 'while', to: 'break' }, { from: 'break', to: 'nested' }] }).value;
		await store.saveMap(drawnHome, drawn);
		await store.linkMap(`${owner}:practice`, drawnHome, 'for');
		assert.equal(await roomStartStep(store, `${owner}:practice`), undefined);
		assert.equal((await begin(store, 'base-case')).move, 'ask', 'no placement answer: ask the first check');
	} finally { await store.close(); }
});
