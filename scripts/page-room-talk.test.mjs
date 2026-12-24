import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { drawMap } from '../src/learning/skill-map.ts';
import { markOf } from '../src/learning/skill-map-view.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { dueAnswerOrHelp, roomNextStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { explainStep, fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, roomAsk } from './page-room-fixture.mjs';

// Failure case: a learner reads the tutor's words about a room from their own page in one chat, answers that room's
// later check in another chat a few hours after, and the check reads "on your own".
const owner = 'learner-page';
const home = `${owner}:one`;
const visit = `${owner}:visit`;
const at = (hours) => new Date(Date.UTC(2026, 11, 1, 9) + hours * 3_600_000);
const answer = 'Water crosses toward the saltier side, which is inside the cell, so it swells.';

const sitting = [
	{ text: pageGoal, goalLine: pageLine, reply: 'What do you think happens first?' },
	{ text: 'The water goes in, I think.', reply: 'What makes you say that?' },
	{ text: 'Because the salt pulls it.', step: roomAsk, reply: 'Close.' },
];
const explained = { text: answer, step: explainStep, reply: 'Yes, that is it.' };
const over = { text: 'Why is that?', step: { kind: 'room-over', roomTitle: pageGoal }, reply: 'The salt draws the water across.' };
/** Sixty words and more of plain statement: a reply that teaches, by the count in seen-help.ts. */
const lesson = Array(5).fill('Water crosses the membrane toward the side that holds more salt, and that side is inside the cell.').join(' ');
const chatted = pageSnapshot({ text: 'Can we go over it?', reply: 'The salt draws the water across.' });

/** The stores of a learner who answered the explain question at hour 0, unless `day` is false. */
async function stores({ day = true, map = pageMap(), roomId = 'page-1' } = {}) {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, map, at(0));
	if (day) await store.recordCheck(home, { roomId, kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
		submissionId: '4', callId: 'grade-4', turn: 3, at: at(0).toISOString() });
	return { store, roomLab: createSqliteRoomLabStore(':memory:') };
}
/** Judges one message at `hour`, as the engine does after its reply. The grader calls every answer right and unaided. */
const judge = (kept, conversationId, snapshot, submissionId, hour) =>
	judgeSubmission({ ...kept, complete: fakeModel().complete, conversationId, snapshot, submissionId, now: at(hour) });
const taughtAt = async ({ roomLab }, mapId = home, roomId = 'page-1') => (await roomLab.read(owner, mapId, roomId)).record.taughtAt;

/** Opens the room's later check in a chat of its own at `hour`, answers it with nothing before it, and gives what was stored. */
async function laterCheck(kept, hour, id = `${owner}:later-${hour}`) {
	assert.deepEqual(await openVisit(kept.store, id, home, 'page-1', at(hour)), { linked: true, mode: 'due' });
	const step = await dueCheckStep(kept.store, id, at(hour));
	assert.deepEqual(await judge(kept, id, pageSnapshot({ text: answer, step, reply: 'Yes.' }), '1', hour), { grade: 'recorded' });
	const [check, ...more] = await kept.store.checks(id, [owner]);
	assert.deepEqual([check.result, more.length], ['correct', 0]);
	return check;
}
function assertHelped(check) {
	assert.deepEqual([check.aided, check.seenHelp, check.unprompted, markOf(check, false)], [true, true, false, 'helped']);
}

describe('help outside the sitting, in a room from the learner\'s page', () => {
	it('talk after the room ended marks a check within 12 hours', async () => {
		const kept = await stores();
		assert.deepEqual(await judge(kept, home, pageSnapshot(...sitting, explained, over), '5', 30), { grade: 'skipped' });
		assertHelped(await laterCheck(kept, 34));
	});

	it('a map request after the room ended marks the check when the reply taught, and not when it only pointed to the map', async () => {
		const drawn = `Your map is in the menu.\n\n\`\`\`\n${lesson}\n\`\`\``;
		for (const [reply, mark, data] of [[lesson, 'helped'], ['Salt pulls it.', 'helped', { reveal: [{ kind: 'partial', target: 'why water moves' }] }],
			['Your map is in the menu.', 'own'], [drawn, 'own']]) {
			const kept = await stores();
			const asks = { ...over, text: 'show my map', reply, ...(data ? { data } : {}) };
			assert.deepEqual(await judge(kept, home, pageSnapshot(...sitting, explained, asks), '5', 30), { grade: 'skipped' });
			assert.equal(markOf(await laterCheck(kept, 31), false), mark, `reply: "${reply.slice(0, 40)}"`);
		}
	});

	it('a short reply to a map request marks the check when it says more than where the map is', async () => {
		const pointer = 'The room name at the top of the screen opens it.';
		const short = 'Water moves across the membrane toward the side with more salt, and the inside of the cell is saltier, so water flows in and the cell swells.';
		for (const [reply, mark] of [[short, 'helped'], ['Salt pulls it.', 'helped'], [`${pointer} The salt pulls water in.`, 'helped'],
			[`${pointer}\n\n> The salt pulls water in.`, 'helped'], [`${pointer} Did you see that the salt pulls water in?`, 'helped'],
			['Your map shows that water moves in.', 'helped'], [pointer, 'own'], [`Sure! Tap the room name, **${pageGoal}**, at the top of the screen to open your map.`, 'own']]) {
			const kept = await stores();
			assert.deepEqual(await judge(kept, home, pageSnapshot(...sitting, explained, { ...over, text: 'show my map', reply }), '5', 30), { grade: 'skipped' });
			assert.equal(markOf(await laterCheck(kept, 31), false), mark, `reply: "${reply}"`);
		}
	});

	it('the written question that code shows under a reply to a map request is not help', async () => {
		for (const [reply, noted] of [['The room name at the top of the screen opens it.', undefined], ['The salt pulls water in.', at(25).toISOString()]]) {
			const kept = await stores();
			const id = `${owner}:due`;
			await openVisit(kept.store, id, home, 'page-1', at(25));
			const due = await dueCheckStep(kept.store, id, at(25));
			const step = { kind: 'room-help', roomTitle: due.title, open: { question: due.question, keyIdeas: due.keyIdeas }, due };
			await judge(kept, id, pageSnapshot({ text: 'show my map', step, reply }), '1', 25);
			assert.equal(await taughtAt(kept), noted, `reply: "${reply}"`);
		}
	});

	it('talk after the room ended marks the check when the message was stored with no step', async () => {
		const { step: _step, ...stepless } = over;
		const recheck = { ...stepless, step: { kind: 'recheck', teachSubmissionId: '2', turnsAgo: 4 } };
		for (const [name, last] of [['no step', [stepless]], ['no step twice', [{ ...stepless, reply: '' }, stepless]], ['a re-check in its place', [{ ...stepless, reply: '' }, recheck]]]) {
			const kept = await stores();
			const turns = [...sitting, explained, ...last];
			assert.deepEqual(await judge(kept, home, pageSnapshot(...turns), String(turns.length), 30), { grade: 'skipped' }, name);
			assert.equal(markOf(await laterCheck(kept, 31), false), 'helped', name);
		}
	});

	it('a message with no step before the room ended is not talk after it', async () => {
		const kept = await stores({ day: false });
		await judge(kept, home, pageSnapshot(...sitting.slice(0, 2)), '2', 1);
		const failed = { ...explained, outcome: 'failed', reply: '' };
		await judge(kept, home, pageSnapshot(...sitting, failed, { text: 'Are you there?', reply: 'Yes.' }), '5', 1);
		assert.equal(await taughtAt(kept), undefined);
	});

	it('a practice visit before the check marks it', async () => {
		const kept = await stores();
		await kept.store.linkMap(visit, home, 'page-1', at(20), 'practice');
		assert.deepEqual(await judge(kept, visit, chatted, '1', 20), { grade: 'practice' });
		assertHelped(await laterCheck(kept, 25));
	});

	it('an ungraded visit to the room marks it too', async () => {
		const kept = await stores();
		await kept.store.linkMap(visit, home, 'page-1', at(20), 'study');
		assert.deepEqual(await judge(kept, visit, chatted, '1', 20), { grade: 'skipped' });
		assertHelped(await laterCheck(kept, 25));
	});

	it('a reply that Cancel stopped marks it when it had shown words, and not before', async () => {
		for (const [reply, mark] of [['The salt draws', 'helped'], ['', 'own']]) {
			const kept = await stores();
			await kept.store.linkMap(visit, home, 'page-1', at(20), 'study');
			await judge(kept, visit, pageSnapshot({ text: 'Can we go over it?', reply, outcome: 'aborted' }), '1', 20);
			assert.equal(markOf(await laterCheck(kept, 25), false), mark, `reply: "${reply}"`);
		}
	});

	it('talk more than 12 hours before leaves the check the learner\'s own', async () => {
		const kept = await stores();
		await judge(kept, home, pageSnapshot(...sitting, explained, over), '5', 10);
		assert.equal(await taughtAt(kept), at(10).toISOString(), 'the talk was noted');
		assert.equal(markOf(await laterCheck(kept, 30), false), 'own');
	});

	it('help in the same later-check chat is not counted twice', async () => {
		const kept = await stores();
		const id = `${owner}:due`;
		assert.deepEqual(await openVisit(kept.store, id, home, 'page-1', at(25)), { linked: true, mode: 'due' });
		const asks = { text: 'can I have a hint?' };
		const hinted = { ...asks, step: dueAnswerOrHelp(await dueCheckStep(kept.store, id, at(25)), asks), reply: 'Think about the salt.' };
		assert.equal(hinted.step.kind, 'room-help');
		const answered = { text: answer, step: await roomNextStep(kept.store, id, pageSnapshot(hinted), { text: answer }), reply: 'Yes.' };
		assert.deepEqual(await judge(kept, id, pageSnapshot(hinted, answered), '1', 25), { grade: 'skipped' });
		assert.equal(await taughtAt(kept), at(25).toISOString(), 'the hint was noted');
		assert.deepEqual(await judge(kept, id, pageSnapshot(hinted, answered), '2', 25.1), { grade: 'recorded' });
		const [check, ...more] = await kept.store.checks(id, [owner]);
		assertHelped(check);
		assert.deepEqual([check.later, more.length], [0, 0]);
		const next = await laterCheck(kept, 50);
		assert.deepEqual([next.later, markOf(next, false)], [1, 'own']);
	});

	it('the reply in one later-check chat marks an answer in the next chat', async () => {
		const kept = await stores();
		const id = `${owner}:due`;
		await openVisit(kept.store, id, home, 'page-1', at(25));
		const asks = { text: 'can I have a hint?' };
		const hinted = { ...asks, step: dueAnswerOrHelp(await dueCheckStep(kept.store, id, at(25)), asks), reply: 'Think about the salt.' };
		await judge(kept, id, pageSnapshot(hinted), '1', 25);
		assertHelped(await laterCheck(kept, 26));
	});

	it('a hint that left the explain question open is noted, and help from a visit reaches the explain answer', async () => {
		const kept = await stores({ day: false });
		const hint = { text: 'can I have a hint?', step: { kind: 'room-help', roomTitle: pageGoal, open: explainStep.open }, reply: 'Think about the salt.' };
		await judge(kept, home, pageSnapshot(...sitting, hint), '4', 1);
		assert.equal(await taughtAt(kept), at(1).toISOString());

		const visited = await stores({ day: false });
		await visited.store.linkMap(visit, home, 'page-1', at(1), 'study');
		await judge(visited, visit, chatted, '1', 1);
		assert.equal(await taughtAt(visited), at(1).toISOString(), 'the visit was noted');
		assert.deepEqual(await judge(visited, home, pageSnapshot(...sitting, explained), '4', 2), { grade: 'recorded' });
		const [stored] = await visited.store.checks(home, [owner]);
		assertHelped(stored);
		// The sitting alone marks code-seen help; the note from the visit is what also marks the answer aided.
		assert.equal(stored.aided, true);
	});
});

describe('a visit to a room of a drafted map', () => {
	it('notes no help, as before', async () => {
		const map = drawMap({
			goal: 'Explain osmosis',
			rooms: [{ id: 'membranes', title: 'Membranes', canDo: 'Say what a membrane lets through' }, { id: 'salt', title: 'Salt', canDo: 'Say which side is saltier' },
				{ id: 'direction', title: 'Direction', canDo: 'Say which way water moves' }, { id: 'swelling', title: 'Swelling', canDo: 'Explain why a cell swells', goal: true }],
			doors: [{ from: 'membranes', to: 'direction' }, { from: 'salt', to: 'direction' }, { from: 'direction', to: 'swelling' }],
		}).value;
		for (const mode of ['study', 'practice']) {
			const kept = await stores({ map, roomId: 'membranes' });
			await kept.store.linkMap(visit, home, 'membranes', at(20), mode);
			await judge(kept, visit, chatted, '1', 20);
			assert.equal(await taughtAt(kept, home, 'membranes'), undefined, mode);
		}
	});
});
