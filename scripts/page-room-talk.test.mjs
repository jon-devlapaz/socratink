import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { roomDoneLine } from '../src/learning/learner-text.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { pickLine } from '../src/learning/page-goals.ts';
import { labRoom } from '../src/learning/room-lab.ts';
import { drawMap } from '../src/learning/skill-map.ts';
import { markOf } from '../src/learning/skill-map-view.ts';
import { noteRoomTalk } from '../src/server/door-checks.ts';
import { dueCheckStep } from '../src/server/due-check.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { conversationOpening, dueAnswerOrHelp, roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { judgeSubmission, noteRoomHelp } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { engineFixture, explainStep, fakeModel, pageGoal, pageLine, pageMap, pageSnapshot, roomAsk } from './page-room-fixture.mjs';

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
	const [check, ...more] = await kept.store.checks(id, [id.split(':')[0]]);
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

	it('a reply to a map request that names Your maps, the page with every map, does not mark the check', async () => {
		for (const [reply, mark] of [['You can open it any time from Your maps.', 'own'], ['Your maps show that salt pulls water in.', 'helped']]) {
			const kept = await stores();
			await judge(kept, home, pageSnapshot(...sitting, explained, { ...over, text: 'show my map', reply }), '5', 30);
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

	it('the reply to the explain answer is noted for other chats on the line, on each of its sentences and on the goal, and never as help in the room\'s own record', async () => {
		const goalLine = `${pageLine} A cell in fresh water gains water until its wall pushes back.`;
		const kept = await stores({ day: false, map: pageMap({ line: goalLine }) });
		const written = [];
		const roomLab = { read: kept.roomLab.read, write: (...to) => { written.push(to.slice(0, 3)); return kept.roomLab.write(...to); } };
		assert.deepEqual(await judge({ ...kept, roomLab }, home, pageSnapshot({ ...sitting[0], goalLine }, ...sitting.slice(1), explained), '4', 1), { grade: 'recorded' });
		assert.equal(new Set(written.map(([, mapId]) => mapId)).size, 4, 'the line, its two sentences and the goal');
		assert.deepEqual(written.map(([id, mapId, roomId]) => [id, mapId.split(':')[0], roomId]).sort(),
			[[owner, 'page-goal', 'page-1'], ...Array(3).fill([owner, 'page-line', 'page-1'])]);
		assert.equal(await taughtAt(kept), undefined);
	});

	it('a practice visit before the check marks it', async () => {
		const kept = await stores();
		await kept.store.linkMap(visit, home, 'page-1', at(20), 'practice');
		assert.deepEqual(await judge(kept, visit, chatted, '1', 20), { grade: 'practice' });
		assertHelped(await laterCheck(kept, 25));
	});

	it('the words code puts under a practice reply are not help, and the tutor\'s own are', async () => {
		const pointer = 'The room name at the top of the screen opens it.';
		// The two steps a first message gets: an answer, whose reply ends the room, and a hint request, whose reply shows the question again.
		for (const [text, ending] of [[answer, roomDoneLine], ['can I have a hint?', explainStep.open.question]]) {
			for (const [reply, noted] of [[pointer, undefined], [`${pointer} The salt pulls water in.`, at(20).toISOString()]]) {
				const kept = await stores();
				assert.deepEqual(await openVisit(kept.store, visit, home, 'page-1', at(20)), { linked: true, mode: 'practice' });
				const snapshot = pageSnapshot({ text: 'show my map', step: await roomOpeningStep(kept.store, visit, { text }), reply });
				assert.ok(snapshot.messages.at(-1).text.endsWith(ending), `the reply ends on: ${ending}`);
				assert.deepEqual(await judge(kept, visit, snapshot, '1', 20), { grade: 'practice' });
				assert.equal(await taughtAt(kept), noted, `${ending}: "${reply}"`);
			}
		}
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

// Failure case: a learner practises, answers the check alone a day later, and it reads "with help" (dogfood, 2026-12-24).
// The tutor's reply in practice is help for 12 hours, as in every other room.
describe('a later check after practice, in a room from the learner\'s page', () => {
	/** One answer in a practice visit at `hour`, with the tutor's reply. */
	async function practise(kept, hour, id = visit) {
		assert.deepEqual(await openVisit(kept.store, id, home, 'page-1', at(hour)), { linked: true, mode: 'practice' });
		const turn = { text: answer, step: await roomOpeningStep(kept.store, id, { text: answer }), reply: 'The salt draws the water across.' };
		assert.deepEqual(await judge(kept, id, pageSnapshot(turn), '1', hour), { grade: 'practice' });
	}

	it('is the learner\'s own 25 hours after the practice reply, and with help 2 hours after it', async () => {
		const day = await stores();
		await practise(day, 1);
		const own = await laterCheck(day, 26);
		assert.deepEqual([own.aided, own.seenHelp, markOf(own, false)], [false, false, 'own']);
		const close = await stores();
		await practise(close, 23);
		assertHelped(await laterCheck(close, 25));
	});

	it('keeps the same 12 hours when the practice was in a chat from guest days', async () => {
		for (const [hour, mark] of [[23, 'helped'], [1, 'own']]) {
			const kept = { ...await stores(), learnerIds: ['user-page', owner] };
			await practise(kept, hour);
			assert.equal(markOf(await laterCheck(kept, 26, 'user-page:later'), false), mark, `practice at ${hour}`);
		}
	});

	it('is the learner\'s own when they opened practice and sent nothing', async () => {
		const kept = await stores();
		assert.deepEqual(await openVisit(kept.store, visit, home, 'page-1', at(23)), { linked: true, mode: 'practice' });
		assert.equal(markOf(await laterCheck(kept, 25), false), 'own');
	});

	it('is not marked by practice after its answer was sent, when its grade comes late', async () => {
		for (const [before, mark] of [[false, 'own'], [true, 'helped']]) {
			const kept = await stores();
			if (before) await practise(kept, 23, `${owner}:visit-0`);
			// Opened before the check time, so it is still practice after it.
			assert.deepEqual(await openVisit(kept.store, visit, home, 'page-1', at(19)), { linked: true, mode: 'practice' });
			const id = `${owner}:later`;
			await openVisit(kept.store, id, home, 'page-1', at(33));
			const sent = pageSnapshot({ text: answer, at: at(33).getTime(), step: await dueCheckStep(kept.store, id, at(33)), reply: 'Yes.' });
			await noteRoomHelp({ ...kept, conversationId: id, snapshot: sent, submissionId: '1', now: at(33) });
			await judge(kept, visit, chatted, '1', 33.1);
			await judge(kept, id, sent, '1', 33.2);
			assert.equal(markOf((await kept.store.checks(id, [owner]))[0], false), mark, `practice before: ${before}`);
		}
	});

	it('keeps the 12 hour rule after an ungraded visit that was not practice, and in a library room', async () => {
		const kept = await stores();
		await kept.store.linkMap(visit, home, 'page-1', at(20), 'study');
		await judge(kept, visit, chatted, '1', 20);
		assert.equal(markOf(await laterCheck(kept, 33), false), 'own', 'a study visit');

		const library = labRoom('utilitarianism', 'consequences');
		const from = curatedHomeId(owner, library.mapId);
		const copy = await stores({ day: false });
		await copy.store.saveMap(from, library.curated.map, at(0));
		await copy.store.recordCheck(from, { roomId: library.roomId, kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free',
			submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: at(0).toISOString() });
		await copy.store.linkMap(visit, from, library.roomId, at(20), 'practice');
		assert.deepEqual(await judge(copy, visit, chatted, '1', 20), { grade: 'practice' });
		assert.equal(await taughtAt(copy, library.mapId, library.roomId), at(20).toISOString(), 'the practice was noted');
		const id = `${owner}:later`;
		assert.deepEqual(await openVisit(copy.store, id, from, library.roomId, at(33)), { linked: true, mode: 'due' });
		const turn = { text: answer, step: await dueCheckStep(copy.store, id, at(33)), reply: 'Yes.' };
		const { complete } = fakeModel({ grade: { roomId: library.roomId } });
		assert.deepEqual(await judgeSubmission({ ...copy, complete, conversationId: id, snapshot: pageSnapshot(turn), submissionId: '1', now: at(33) }), { grade: 'recorded' });
		assert.equal(markOf((await copy.store.checks(id, [owner]))[0], false), 'own', 'a library room');
	});
});

// Failure case: a learner makes the map as a guest and signs in. Talk in the old chat was kept under the guest id, their
// later checks open under the signed-in id, and each check read "on your own" an hour after tutor help.
describe('help under one id of a learner who signed in, in a room from the learner\'s page', () => {
	const user = 'user-page';
	const both = [user, owner];
	const talk = (kept, hour) => judge(kept, home, pageSnapshot(...sitting, explained, over), '5', hour);

	it('three later checks, each an hour after talk in the chat from guest days, all read with help', async () => {
		const kept = { ...await stores(), learnerIds: both };
		const marks = [];
		for (const [round, hour] of [30, 80, 300].entries()) {
			const next = { ...over, text: `Remind me why, round ${round}?` };
			const turns = [...sitting, explained, ...Array(round).fill(over), next];
			assert.deepEqual(await judge(kept, home, pageSnapshot(...turns), String(turns.length), hour - 1), { grade: 'skipped' });
			marks.push(markOf(await laterCheck(kept, hour, `${user}:later-${round}`), false));
		}
		assert.deepEqual(marks, ['helped', 'helped', 'helped']);
	});

	it('help in a signed-in visit marks a check answered in a chat from guest days', async () => {
		const kept = { ...await stores(), learnerIds: both };
		await kept.store.linkMap(`${user}:visit`, home, 'page-1', at(29), 'practice');
		assert.deepEqual(await judge(kept, `${user}:visit`, chatted, '1', 29), { grade: 'practice' });
		assertHelped(await laterCheck(kept, 30));
	});

	it('help in a signed-in visit marks the explain answer in the chat from guest days', async () => {
		const kept = { ...await stores({ day: false }), learnerIds: both };
		await kept.store.linkMap(`${user}:visit`, home, 'page-1', at(1), 'study');
		await judge(kept, `${user}:visit`, chatted, '1', 1);
		assert.deepEqual(await judge(kept, home, pageSnapshot(...sitting, explained), '4', 2), { grade: 'recorded' });
		const [stored] = await kept.store.checks(home, [owner]);
		assert.equal(stored.aided, true);
	});

	it('help under an id that is not this learner\'s is not read', async () => {
		const kept = { ...await stores(), learnerIds: [user] };
		await talk(kept, 29);
		assert.equal(markOf(await laterCheck(kept, 30, `${user}:later`), false), 'own');
	});

	it('talk under the other id after the answer was sent does not mark it when its grade comes late, and talk before it does', async () => {
		for (const [talks, mark] of [[[30.1], 'own'], [[29, 30.1], 'helped']]) {
			const kept = { ...await stores(), learnerIds: both };
			const id = `${user}:later`;
			await openVisit(kept.store, id, home, 'page-1', at(30));
			const sent = pageSnapshot({ text: answer, at: at(30).getTime(), step: await dueCheckStep(kept.store, id, at(30)), reply: 'Yes.' });
			const turns = [...sitting, explained];
			const round = async (hour) => { turns.push(over); await judge(kept, home, pageSnapshot(...turns), String(turns.length), hour); };
			for (const hour of talks.filter((each) => each < 30)) await round(hour);
			await noteRoomHelp({ ...kept, conversationId: id, snapshot: sent, submissionId: '1', now: at(30) });
			for (const hour of talks.filter((each) => each > 30)) await round(hour);
			await judge(kept, id, sent, '1', 30.2);
			assert.equal(markOf((await kept.store.checks(id, [user]))[0], false), mark, `talk at ${talks}`);
		}
	});

	it('help before the answer still marks it when many replies under the other id come before its late grade', async () => {
		for (const [before, mark] of [[true, 'helped'], [false, 'own']]) {
			const kept = { ...await stores(), learnerIds: both };
			const id = `${user}:later`;
			await openVisit(kept.store, id, home, 'page-1', at(30));
			const sent = pageSnapshot({ text: answer, at: at(30).getTime(), step: await dueCheckStep(kept.store, id, at(30)), reply: 'Yes.' });
			const turns = [...sitting, explained];
			const round = async (hour) => { turns.push(over); await judge(kept, home, pageSnapshot(...turns), String(turns.length), hour); };
			if (before) await round(29);
			await noteRoomHelp({ ...kept, conversationId: id, snapshot: sent, submissionId: '1', now: at(30) });
			for (let late = 1; late <= 10; late += 1) await round(30 + late / 60);
			await judge(kept, id, sent, '1', 30.5);
			assert.equal(markOf((await kept.store.checks(id, [user]))[0], false), mark, `help before: ${before}`);
		}
	});
});

// Failure case: a learner takes the same goal from the same page in two chats. The tutor explains it in one chat, and an
// hour later the other chat's check reads "on your own".
describe('the same page line in two chats', () => {
	const second = `${owner}:two`;
	const otherGoal = 'Say when a plant stands firm';
	const otherLine = 'A cell in fresh water gains water until its wall pushes back.';
	/** The learner of `stores`, whose second chat holds a map of its own. */
	async function twoMaps(map = pageMap(), id = second) {
		const kept = await stores();
		await kept.store.saveMap(id, map, at(0));
		await kept.store.recordCheck(id, { roomId: 'page-1', kind: 'explain', unprompted: false, aided: false, seenHelp: true, result: 'correct', response: 'free',
			submissionId: '4', callId: 'grade-4', turn: 3, at: at(0).toISOString() });
		return kept;
	}
	/** Judges every message of a sitting in the second chat, the way the engine does, one minute apart from `hour`. */
	async function sit(kept, turns, hour, id = second) {
		for (let sent = 1; sent <= turns.length; sent += 1) await judge(kept, id, pageSnapshot(...turns.slice(0, sent)), String(sent), hour + sent / 60);
	}

	it('talk after the room ended in one chat marks the later check of the other', async () => {
		for (const map of [pageMap(), pageMap({ goal: 'Say why water enters a cell' })]) {
			const kept = await twoMaps(map);
			await judge(kept, second, pageSnapshot(...sitting, explained, over), '5', 30);
			assertHelped(await laterCheck(kept, 31));
		}
	});

	/** One answer in a practice visit to the second map's room at `hour`, by the learner's id `by`. */
	async function practiseSecond(kept, hour, by = owner) {
		const id = `${by}:visit-two`;
		assert.deepEqual(await openVisit(kept.store, id, second, 'page-1', at(hour)), { linked: true, mode: 'practice' });
		const turn = { text: answer, step: await roomOpeningStep(kept.store, id, { text: answer }), reply: 'The salt draws the water across.' };
		assert.deepEqual(await judge(kept, id, pageSnapshot(turn), '1', hour), { grade: 'practice' });
	}

	it('practice on one map marks the later check of the other 2 hours after it, and leaves it the learner\'s own 25 hours after', async () => {
		for (const by of [owner, 'user-page']) {
			const close = { ...await twoMaps(), learnerIds: ['user-page', owner] };
			await practiseSecond(close, 23, by);
			assertHelped(await laterCheck(close, 25));
			const day = { ...await twoMaps(), learnerIds: ['user-page', owner] };
			await practiseSecond(day, 1, by);
			const own = await laterCheck(day, 26);
			assert.deepEqual([own.aided, own.seenHelp, markOf(own, false)], [false, false, 'own']);
		}
	});

	it('practice on a map of another line and another goal leaves the check the learner\'s own', async () => {
		const kept = await twoMaps(pageMap({ goal: otherGoal, line: otherLine }));
		await practiseSecond(kept, 23);
		assert.equal(markOf(await laterCheck(kept, 25), false), 'own');
	});

	it('the reply in the later-check chat of one map marks the later check of the other', async () => {
		const kept = await twoMaps();
		assert.equal(markOf(await laterCheck(kept, 30), false), 'own', 'its own reply is not help before it');
		const id = `${owner}:later-two`;
		await openVisit(kept.store, id, second, 'page-1', at(31));
		await judge(kept, id, pageSnapshot({ text: answer, step: await dueCheckStep(kept.store, id, at(31)), reply: 'Yes.' }), '1', 31);
		assertHelped((await kept.store.checks(id, [owner]))[0]);
	});

	it('a second sitting marks the later check of the first map', async () => {
		const kept = await stores();
		await sit(kept, sitting.slice(0, 2), 25);
		await kept.store.saveMap(second, pageMap(), at(25.04));
		await sit(kept, [...sitting, explained], 25.05);
		const [explain] = await kept.store.checks(second, [owner]);
		assert.deepEqual([explain.seenHelp, explain.aided], [true, false], 'its own replies are read from its own chat');
		assertHelped(await laterCheck(kept, 26));
	});

	it('a long sitting does not turn its own first replies into help from outside, and a visit before it still is', async () => {
		const chat = Array.from({ length: 12 }, (_, turn) => ({ text: `The water goes in, I think (${turn}).`, reply: 'What makes you say that?' }));
		for (const [visited, aided] of [[false, false], [true, true]]) {
			const kept = await stores({ day: false });
			if (visited) {
				await kept.store.linkMap(visit, home, 'page-1', at(24), 'study');
				await judge(kept, visit, chatted, '1', 24);
			}
			await sit(kept, [sitting[0], ...chat, sitting[2], explained], 25, home);
			const [explain] = await kept.store.checks(home, [owner]);
			assert.deepEqual([explain.seenHelp, explain.aided], [true, aided], `a visit before it: ${visited}`);
		}
	});

	it('the first reply of a second sitting marks it, while it runs and after Cancel stopped it', async () => {
		for (const outcome of [undefined, 'aborted', 'completed']) {
			const kept = await stores();
			const snapshot = pageSnapshot({ ...sitting[0], reply: 'The salt draws the water across.', outcome: outcome ?? 'aborted' });
			if (!outcome) delete snapshot.submissions[0].outcome;
			await noteRoomHelp({ ...kept, conversationId: second, snapshot, submissionId: '1', now: at(25) });
			assert.equal(markOf(await laterCheck(kept, 26), false), 'helped', String(outcome));
		}
	});

	it('a map request in a second sitting marks it only when the reply says more than where the map is', async () => {
		for (const [reply, mark] of [['The room name at the top of the screen opens it.', 'own'], ['The salt pulls water in.', 'helped']]) {
			const kept = await stores();
			await judge(kept, second, pageSnapshot(sitting[0], { text: 'show my map', reply }), '2', 25);
			assert.equal(markOf(await laterCheck(kept, 26), false), mark, `reply: "${reply}"`);
		}
	});

	it('a second sitting more than 12 hours before, on another goal and line or by another learner leaves the check the learner\'s own', async () => {
		for (const [name, turns, hour, id] of [['earlier', sitting, 10, second], ['another goal on another line that shares no sentence', [{ ...sitting[0], text: otherGoal, goalLine: otherLine }, sitting[1]], 25, second],
			['another learner', sitting, 25, 'learner-other:one']]) {
			const kept = await stores();
			await sit(kept, turns, hour, id);
			assert.equal(markOf(await laterCheck(kept, 26), false), 'own', name);
		}
	});

	// Failure case: the line of a typed goal is picked afresh for each chat, so the same goal can rest on two lines. The tutor
	// teaches it in one chat, and an hour later the other chat's check reads "on your own".
	it('a second sitting on the same goal words and another line marks the later check', async () => {
		const kept = await stores();
		await sit(kept, [{ ...sitting[0], goalLine: otherLine }, sitting[1]], 25);
		assertHelped(await laterCheck(kept, 26));
	});

	it('talk after the room ended marks the later check of a map with the same goal words and another line', async () => {
		const kept = await twoMaps(pageMap({ line: otherLine }));
		await judge(kept, second, pageSnapshot({ ...sitting[0], goalLine: otherLine }, ...sitting.slice(1), explained, over), '5', 30);
		assertHelped(await laterCheck(kept, 31));
	});

	it('goal words are the same whatever their case, spacing and punctuation, and other words are another goal', async () => {
		for (const [text, mark] of [['why does salt melt ice', 'helped'], ['  Why does\n“salt” melt ice?! ', 'helped'], ['Why does sand melt ice?', 'own'], ['Why does salt melt?', 'own']]) {
			const kept = await stores({ map: pageMap({ goal: 'Why does salt melt ice?' }) });
			await sit(kept, [{ ...sitting[0], text, goalLine: otherLine }], 25);
			assert.equal(markOf(await laterCheck(kept, 26), false), mark, text);
		}
	});

	it('goals with no word in them are not one goal', async () => {
		const kept = await stores({ map: pageMap({ goal: '???' }) });
		await sit(kept, [{ ...sitting[0], text: '!!!', goalLine: otherLine }], 25);
		assert.equal(markOf(await laterCheck(kept, 26), false), 'own');
	});

	it('two lines that share a sentence share help, whichever of them is longer', async () => {
		const both = `${pageLine} ${otherLine}`;
		for (const [line, goalLine] of [[pageLine, both], [both, pageLine], [`Osmosis moves water. ${pageLine}`, both]]) {
			const kept = await stores({ map: pageMap({ line }) });
			await sit(kept, [{ ...sitting[0], text: otherGoal, goalLine }, sitting[1]], 25);
			assertHelped(await laterCheck(kept, 26));
		}
	});

	// Failure case: one chat's pick is a heading joined to the sentence, and another chat's is the sentence alone.
	it('two picks from one page that hold the same sentence share help, under a heading too', async () => {
		const page = `Osmosis\n\n${pageLine} ${otherLine}`;
		const quotes = [pageLine, `Osmosis ${pageLine}`, `${pageLine} ${otherLine}`, `Osmosis ${pageLine} ${otherLine}`];
		const picks = await Promise.all(quotes.map((quote) => pickLine(async () => JSON.stringify({ quote }), page, otherGoal)));
		const lines = picks.flatMap((each) => each.line ?? []);
		assert.ok(lines.includes(quotes[0]) && lines.includes(quotes[2]));
		for (const line of lines) {
			for (const goalLine of lines) {
				const kept = await stores({ map: pageMap({ line }) });
				await sit(kept, [{ ...sitting[0], text: otherGoal, goalLine }, sitting[1]], 25);
				assert.equal(markOf(await laterCheck(kept, 26), false), 'helped', `taught on "${goalLine}", checked on "${line}"`);
			}
		}
	});

	// `pick`: the engine looked for the goal's line on the page, and stored no line when it found none.
	it('every reply in a chat whose pick found no line is help for the same goal words, not the first reply alone', async () => {
		const kept = await stores();
		const turns = [{ text: `${pageGoal}?`, pick: true, reply: 'What do you think happens first?' }, { text: 'No idea.', reply: 'Take a guess?' },
			{ text: 'Just tell me.', reply: 'The salt draws the water across.' }];
		for (const [sent, hour] of [24, 24.1, 36.5].entries()) await judge(kept, second, pageSnapshot(...turns.slice(0, sent + 1)), String(sent + 1), hour);
		assertHelped(await laterCheck(kept, 36.75));
	});

	it('a goal message that was stopped and sent again in other words is help for both', async () => {
		for (const goal of [pageGoal, otherGoal]) {
			const kept = await stores({ map: pageMap({ goal }) });
			const turns = [{ text: pageGoal, pick: true, outcome: 'aborted' }, { text: otherGoal, pick: true, reply: 'The salt draws the water across.' }];
			await judge(kept, second, pageSnapshot(...turns), '2', 25);
			assertHelped(await laterCheck(kept, 26));
		}
	});

	// Failure case: a learner types the answer as their goal and stops the reply, then sends another goal. When a reply to
	// "show my map" says that answer, it reads as words they had already, and the other chat's check reads "on your own".
	it('the words of a goal message that was stopped are not known words, so a reply that says them marks the check', async () => {
		for (const goal of [sitting[0], { text: pageGoal, pick: true, reply: 'What do you think happens first?' }]) {
			const kept = await stores();
			const turns = [{ text: 'Salt pulls the water into the cell', pick: true, outcome: 'aborted' }, goal,
				{ text: 'show my map', reply: 'Salt pulls the water into the cell.' }];
			for (const [sent, hour] of [26, 27, 39.5].entries()) await judge(kept, second, pageSnapshot(...turns.slice(0, sent + 1)), String(sent + 1), hour);
			assert.equal(markOf(await laterCheck(kept, 40), false), 'helped', goal.goalLine ? 'a suggested goal with its line' : 'a typed goal with no line');
		}
	});

	it('a chat whose pick found no line leaves the check of another goal the learner\'s own, and later words are not its goal', async () => {
		const kept = await stores();
		await sit(kept, [{ text: otherGoal, pick: true, reply: 'What do you think?' }, { text: pageGoal, reply: 'The salt draws the water across.' }], 25);
		assert.equal(markOf(await laterCheck(kept, 26), false), 'own');
	});

	it('a chat with no line and no pick notes nothing', async () => {
		const kept = await stores();
		await sit(kept, [{ text: pageGoal, reply: 'The salt draws the water across.' }], 25);
		assert.equal(markOf(await laterCheck(kept, 26), false), 'own');
	});
});

describe('the notes a room keeps', () => {
	it('are the last 200, however old, since a grade can come days late', async () => {
		const kept = await stores({ day: false });
		const note = (index, hour) => noteRoomTalk(kept.roomLab, owner, home, 'page-1', 'Why?', { text: 'Salt pulls it.', revealed: false }, at(hour), `${home}/${index}`);
		const talk = async () => (await kept.roomLab.read(owner, home, 'page-1')).record.talk.map((entry) => Number(entry.by.split('/')[1]));
		for (let index = 1; index <= 230; index += 1) await note(index, index / 60);
		assert.deepEqual(await talk(), Array.from({ length: 200 }, (_, index) => index + 31));
		await note(231, 40);
		assert.deepEqual(await talk(), Array.from({ length: 200 }, (_, index) => index + 32));
	});
});

describe('a help note that lost its write to another tab', () => {
	const lost = (roomLab, times) => ({ read: roomLab.read, write: async (...to) => to[1] === home && (times -= 1) >= 0 ? false : roomLab.write(...to) });

	it('is asked for again while the reply runs', async () => {
		const { roomLab } = await stores({ day: false });
		const lab = lost(roomLab, 2);
		const note = () => noteRoomTalk(lab, owner, home, 'page-1', 'Why?', { text: 'Salt pulls it.', revealed: false, live: true }, at(1), `${home}/1`);
		assert.deepEqual([await note(), await taughtAt({ roomLab })], [false, undefined]);
		assert.deepEqual([await note(), await taughtAt({ roomLab })], [true, at(1).toISOString()]);
	});

	it('and was written later does not make help in between count, nor hide help from before the answer', async () => {
		for (const [before, mark] of [[false, 'own'], [true, 'helped']]) {
			const kept = await stores();
			const id = `${owner}:later`;
			const other = (hour) => noteRoomTalk(kept.roomLab, owner, home, 'page-1', 'Why?', { text: 'Salt pulls it.', revealed: false }, at(hour), `${visit}/${hour}`);
			if (before) await other(29);
			await openVisit(kept.store, id, home, 'page-1', at(30));
			const sent = pageSnapshot({ text: answer, at: at(30).getTime(), step: await dueCheckStep(kept.store, id, at(30)), reply: 'Yes.' });
			await noteRoomHelp({ ...kept, roomLab: lost(kept.roomLab, 2), conversationId: id, snapshot: sent, submissionId: '1', now: at(30) });
			assert.equal(await taughtAt(kept), before ? at(29).toISOString() : undefined, 'its note in the room lost');
			await other(30.05);
			await judge(kept, id, sent, '1', 30.1);
			assert.equal(markOf((await kept.store.checks(id, [owner]))[0], false), mark, `help before: ${before}`);
		}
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

describe('a visit to a library room', () => {
	it('a graded answer and its reply in one visit leave the answer in the next visit the learner\'s own', async () => {
		const library = curatedHomeId(owner, 'base-rates');
		const kept = await stores({ day: false });
		await kept.store.saveMap(library, curatedAtHome(library).map, at(0));
		const model = fakeModel({ grade: { roomId: 'test-accuracy', kind: 'apply' } });
		const turns = pageSnapshot({ text: 'hello', reply: 'How many positives?' }, { text: '116 positives.', reply: 'Next one?' });
		for (const [id, hour] of [[visit, 1], [`${owner}:visit-2`, 2]]) {
			await kept.store.linkMap(id, library, 'test-accuracy', at(hour), 'study');
			assert.deepEqual(await judgeSubmission({ ...kept, complete: model.complete, conversationId: id, snapshot: turns, submissionId: '2', now: at(hour) }), { grade: 'recorded' });
			const [check, ...more] = await kept.store.checks(id, [owner]);
			assert.deepEqual([check.aided, check.seenHelp, check.unprompted, more.length], [false, false, true, 0], id);
		}
		assert.equal(await taughtAt(kept, 'base-rates', 'test-accuracy'), undefined);
	});
});

describe('a reply still running in one chat', () => {
	const library = labRoom('utilitarianism', 'consequences');
	const rooms = [
		{ name: 'a room from the learner\'s page', from: home, map: pageMap(), mapId: home, roomId: 'page-1', mode: 'study' },
		{ name: 'a library room', from: curatedHomeId(owner, library.mapId), map: library.curated.map, mapId: library.mapId, roomId: library.roomId, mode: 'practice' },
	];
	const words = 'Think about which side holds more salt.';

	/** A whole engine, a day after the room's first right answer, with a visit open in one chat. `ask` sends the visit a
	 * message whose reply the script holds; `noted` gives the room's record once it holds help, or after two seconds. */
	const running = ({ from, map, mapId, roomId, mode, signedIn = owner }, script, run) =>
		engineFixture({ script, judge: () => JSON.stringify({ roomId, kind: 'explain', unprompted: true, aided: false, result: 'correct' }) }, async ({ options, settle }) => {
			const store = createSqliteSkillMapStore(':memory:');
			const roomLab = createSqliteRoomLabStore(':memory:');
			const before = new Date(Date.now() - 25 * 3_600_000);
			await store.saveMap(from, map, before);
			await store.recordCheck(from, { roomId, kind: 'explain', unprompted: true, aided: false, result: 'correct', response: 'free',
				submissionId: 'day-one', callId: 'grade-day-one', turn: 3, at: before.toISOString() });
			await store.linkMap(visit, from, roomId, new Date(), mode);
			const engine = await openEngine({ ...options, skillMap: store, roomLab, curatedMaps: true, pageRooms: true,
				learnerIds: async () => [...new Set([signedIn, owner])] });
			const record = async () => (await roomLab.read(owner, mapId, roomId)).record;
			const noted = async () => {
				for (let tries = 0; tries < 100 && !(await record()).taughtAt; tries += 1) await delay(20);
				return record();
			};
			const shown = async (id) => {
				const visible = async () => (await engine.snapshot(visit)).messages.some((message) => message.role === 'assistant' && message.submissionId === id && (message.text || message.reasoning));
				for (let tries = 0; tries < 250; tries += 1) {
					if (await visible()) return;
					await delay(20);
				}
				assert.fail('the reply never showed');
			};
			// The first message carries the question on the visit's screen, as the app sends it.
			const ask = async (text) => {
				const opening = await conversationOpening(store, visit, { snapshot: engine.snapshot });
				const id = await engine.submit(visit, text, undefined, undefined, undefined, opening?.question);
				await shown(id);
				return id;
			};
			const stop = async (id) => { await engine.abort(visit, id); await settle(); };
			const later = async () => {
				const id = `${signedIn}:later`;
				assert.deepEqual(await openVisit(store, id, from, roomId), { linked: true, mode: 'due' });
				await engine.submit(id, answer);
				for (let tries = 0; tries < 250 && !(await store.checks(id, [signedIn])).length; tries += 1) await delay(20);
				return (await store.checks(id, [signedIn]))[0];
			};
			try { await run({ ask, stop, record, noted, later }); }
			finally { await engine.close(); await store.close(); await roomLab.close(); }
		});

	for (const room of rooms) it(`marks a later check answered in another chat once it shows words, in ${room.name}`, () => running(room, [{ holds: words }, 'Yes.'], async ({ ask, noted, later, stop }) => {
		const id = await ask('Can we go over it?');
		await noted();
		assertHelped(await later());
		await stop(id);
	}));

	for (const room of rooms) it(`marks a later check answered after sign-in when the chat is from guest days, in ${room.name}`, () => running({ ...room, signedIn: 'user-page' }, [{ holds: words }, 'Yes.'], async ({ ask, noted, later, stop }) => {
		const id = await ask('Can we go over it?');
		await noted();
		assertHelped(await later());
		await stop(id);
	}));

	it('is noted once, at its first words, and its end moves nothing', () => running(rooms[0], [{ holds: words }], async ({ ask, noted, record, stop }) => {
		const id = await ask('Can we go over it?');
		const first = await noted();
		assert.deepEqual(first.talk?.map((entry) => entry.by), [`${visit}/${id}`]);
		await stop(id);
		assert.deepEqual(await record(), first);
	}));

	it('is not help while it shows no words, and not after it was stopped with none', () => running(rooms[0], [{ holds: '<think>The learner asks about salt.' }], async ({ ask, record, stop }) => {
		const id = await ask('Can we go over it?');
		await delay(400);
		assert.equal((await record()).taughtAt, undefined);
		await stop(id);
		assert.equal((await record()).taughtAt, undefined);
	}));

	for (const room of rooms) it(`to a map request marks a later check answered in another chat once it has taught, in ${room.name}`, () => running(room, [{ holds: ['Sure! ', lesson] }, 'Yes.'], async ({ ask, noted, record, later, stop }) => {
		const id = await ask('show my map');
		const first = await noted();
		assertHelped(await later());
		assert.deepEqual(first.talk?.map((entry) => entry.by), [`${visit}/${id}`]);
		await stop(id);
		assert.deepEqual((await record()).talk?.filter((entry) => entry.by === `${visit}/${id}`), first.talk, 'its end moves nothing');
	}));

	it('to a map request is help from its first finished sentence that says more than where the map is, in a room from the learner\'s page', () => running(rooms[0], [{ holds: ['The room name at the top of the screen opens it. ', 'The salt pulls water in. And'] }, 'Yes.'], async ({ ask, noted, later, stop }) => {
		const id = await ask('show my map');
		await noted();
		assertHelped(await later());
		await stop(id);
	}));

	it('to a map request is not help for a question it has not finished, nor for the first sentence of the learner\'s own goal', async () => {
		const statement = Array(3).fill('Water crosses the membrane toward the side that holds more salt, and that side is inside.').join(' ');
		const goal = 'Salt pulls water in. Explain why a cell swells';
		for (const [room, holds] of [[rooms[1], `${statement} Now what do you think would happen to the cell if the water outside held far more`],
			[{ ...rooms[0], map: pageMap({ goal }) }, 'Your map is ready to open: Salt pulls water in. Explain why']]) {
			await running(room, [{ holds }], async ({ ask, record }) => {
				await ask('show my map');
				await delay(400);
				assert.equal((await record()).taughtAt, undefined, holds);
			});
		}
	});

	it('to a map request is judged by its finished sentences while it runs, so half of a line that points to the map is not help', () => running(rooms[0], [{ holds: 'The room name at the top of the scr' }], async ({ ask, record }) => {
		await ask('show my map');
		await delay(400);
		assert.equal((await record()).taughtAt, undefined);
	}));
});
