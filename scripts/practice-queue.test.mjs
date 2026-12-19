import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome, sittingChecks } from '../src/learning/curated-maps.ts';
import { roomDoneLine } from '../src/learning/learner-text.ts';
import { gradePlacement } from '../src/learning/placement.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { practiceQueue } from '../src/learning/practice-queue.ts';
import { roomOver, stepNote, withWrittenEnding, writtenEnding } from '../src/learning/step.ts';
import { conversationOpening, roomNextStep, roomOpeningStep, roomStartStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { openVisit } from '../src/server/visit-mode.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';

// Failure case (Jon's prod dogfood, 2026-12-18): "Practice now" before a room's check opened the same lesson and the
// same question the learner had just done. Rule Jon agreed to (practice rule 1, Astra's review): practice opens on a
// question, not the lesson. It asks the written question the learner missed first, then one they needed help on, then
// one not tried yet. It never asks the question held back for the check, the placement question already spent, or the
// question the next check will ask. It asks at most two, then ends.
const owner = 'learner-queue';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = 'base-case';
const written = curated.checks.get(roomId);
const day = (n, hour = 10, minute = 0) => new Date(Date.UTC(2026, 0, n, hour, minute));
const answer = (item, fields = {}) => ({ roomId, kind: 'recall', result: 'correct', aided: false, item, ...fields });

test('practice asks the latest miss first, then a helped right answer, then an untried question, and never the held-back one', () => {
	assert.equal(written.length, 4);
	const queue = (history, options = {}) => practiceQueue(written, history, { roomId, placed: false, ...options });
	assert.deepEqual(queue([]), [0, 1], 'no history: the sitting\'s questions in order, two at most');
	assert.deepEqual(queue([], { placed: true }), [1, 2], 'placement spent the first question');
	assert.deepEqual(queue([answer(1), answer(2, { result: 'wrong' })], { placed: true }), [2, 1], 'the miss comes first');
	assert.deepEqual(queue([answer(0, { aided: true }), answer(1, { result: 'partial' })]), [1, 0], 'a miss, then a helped right answer');
	assert.deepEqual(queue([answer(0), answer(1, { aided: true })]), [1, 2], 'helped, then untried, before a clean right answer');
	assert.deepEqual(queue([answer(2, { result: 'wrong' }), answer(2)], { placed: true }), [1, 2], 'a later clean answer retires the miss');
	assert.deepEqual(queue([answer(0, { result: 'wrong' })], { next: 0 }), [1, 2], 'the question the next check asks is left for the check');
	assert.deepEqual(queue([answer(3, { result: 'wrong', later: 0 })]), [0, 1], 'the held-back question is never practised');
	assert.deepEqual(queue([{ ...answer(1, { result: 'wrong' }), roomId: 'call-stack' }, { ...answer(0, { result: 'wrong' }), kind: 'placement' }]), [0, 1],
		'another room\'s answers and placement answers say nothing here');
	assert.deepEqual(queue([{ ...answer(undefined, { result: 'wrong' }) }]), [0, 1], 'an answer stored before questions were named says nothing');
	assert.deepEqual(queue([answer(1, { result: 'wrong' })], { rounds: 1 }), [0, 2], 'a second practice visit starts one question on');
	assert.deepEqual(queue([answer(1, { result: 'wrong' })], { rounds: 3 }), [1, 0], 'and comes round again');
	assert.deepEqual(practiceQueue(written.slice(0, 1), [], { roomId, placed: true }), [0], 'a room with one question asks it');
});

async function store() {
	const made = createSqliteSkillMapStore(':memory:');
	await made.saveMap(home, curated.map);
	const check = await gradePlacement(async () => '{"result":"wrong"}', { map: await made.latestMap(home, [owner]), checks: [], roomId,
		check: written[0], answer: 'an answer', at: day(1, 9).toISOString(), model: 'test' });
	await made.recordCheck(home, check);
	return made;
}
const grader = (grade) => async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct', ...grade });
const sent = (id, text, step) => ({ id, text, outcome: 'completed', ...(step ? { step } : {}) });

/** Placement missed Q1. In a study visit on Jan 1 the learner answers Q2 right and misses Q3. */
async function studied() {
	const made = await store();
	const study = `${owner}:study`;
	assert.equal((await openVisit(made, study, home, roomId, day(1))).mode, 'study');
	const start = await roomStartStep(made, study);
	assert.equal(start.question, written[1].prompt);
	const first = { revision: 1, submissions: [sent('s1', 'An answer to the second question.')], messages: [{ role: 'user', submissionId: 's1', text: 'An answer.' }] };
	assert.deepEqual(await judgeSubmission({ store: made, complete: grader({}), conversationId: study, snapshot: first, submissionId: 's1', now: day(1) }), { grade: 'recorded' });
	const next = { kind: 'room-next', roomTitle: start.roomTitle, open: { question: written[2].prompt, keyIdeas: written[2].keyIdeas } };
	const second = { revision: 2, submissions: [...first.submissions, sent('s2', 'An answer to the third question.', next)],
		messages: [...first.messages, { role: 'assistant', submissionId: 's1', text: `Right.\n\n${written[2].prompt}` }, { role: 'user', submissionId: 's2', text: 'An answer.' }] };
	assert.deepEqual(await judgeSubmission({ store: made, complete: grader({ result: 'wrong' }), conversationId: study, snapshot: second, submissionId: 's2', now: day(1, 11) }), { grade: 'recorded' });
	return made;
}

test('each stored answer to a written question says which question it answered', async () => {
	const made = await studied();
	try {
		const stored = (await made.checks(`${owner}:study`, [owner])).map((check) => [check.item, check.result]);
		assert.deepEqual(stored, [[1, 'correct'], [2, 'wrong']]);
	} finally { await made.close(); }
});

test('Practice now opens on the question the learner missed, with no lesson, then one more, then the ending', async () => {
	const made = await studied();
	try {
		const visit = `${owner}:practice`;
		assert.equal((await openVisit(made, visit, home, roomId, day(1, 15))).mode, 'practice');
		const opening = await conversationOpening(made, visit, { now: () => day(1, 15) });
		assert.deepEqual(opening, { roomTitle: opening.roomTitle, canDo: opening.canDo, move: 'ask', question: written[2].prompt, mode: 'practice' },
			'the missed question, and no lesson, reading or key on the page');
		const start = await roomStartStep(made, visit);
		assert.equal(start.practice, true);
		assert.deepEqual([start.question, start.keyIdeas], [written[2].prompt, written[2].keyIdeas], 'its own key');
		assert.deepEqual(start.next, { question: written[1].prompt, keyIdeas: written[1].keyIdeas }, 'then the question they had right, once');
		assert.equal(start.lesson, undefined);
		assert.equal(start.placementQuestion, undefined);
		const note = stepNote(start);
		assert.match(note, /back in the room .* to practise/);
		assert.doesNotMatch(note, /placement|lesson,/i, 'the tutor is told nothing about placement or a lesson that did not show');
		assert.ok(note.includes(written[1].prompt), 'the note names the question Socratink shows next');
		// The answer to the first question: the reply ends on the second. Its answer ends the practice.
		const state1 = { messages: [{ role: 'assistant', submissionId: 'p1', text: `Yes.\n\n${written[1].prompt}` }], submissions: [sent('p1', 'An answer.', start)] };
		const next = await roomNextStep(made, visit, state1, { text: 'Another answer.' });
		assert.deepEqual(next, { kind: 'room-next', roomTitle: start.roomTitle, open: start.next }, 'no third question: the queue is two long, whatever comes next in the room');
		assert.equal(writtenEnding(next), roomDoneLine);
		const state2 = { messages: [...state1.messages, { role: 'assistant', submissionId: 'p2', text: `Yes.\n\n${roomDoneLine}` }], submissions: [...state1.submissions, sent('p2', 'Another answer.', next)] };
		assert.equal(roomOver(state2), start.roomTitle);
		assert.deepEqual(await roomNextStep(made, visit, state2, { text: 'One more thing?' }), { kind: 'room-over', roomTitle: start.roomTitle });
		// Practice answers are not stored, so a second practice visit starts on the other question.
		const again = `${owner}:practice-2`;
		await openVisit(made, again, home, roomId, day(1, 18));
		assert.equal((await roomStartStep(made, again)).question, written[1].prompt);
		assert.equal((await roomStartStep(made, visit)).question, written[2].prompt, 'the first visit keeps its question');
		// A hint first leaves the practice question open; the answer after it still goes on to the queue's second question.
		const help = await roomOpeningStep(made, visit, { text: 'hint please' });
		assert.equal(help.kind, 'room-help');
		const helped = { messages: [{ role: 'assistant', submissionId: 'h1', text: `Think of the smallest input.\n\n${written[2].prompt}` }], submissions: [sent('h1', 'hint please', help)] };
		assert.deepEqual(await roomNextStep(made, visit, helped, { text: 'An answer.' }), { kind: 'room-next', roomTitle: start.roomTitle, open: help.open, next: start.next });
	} finally { await made.close(); }
});

test('a practice of one question ends under its reply', async () => {
	const start = { kind: 'room-start', practice: true, roomTitle: 'Base case', canDo: 'Name when a recursion stops', move: 'ask', question: written[1].prompt, keyIdeas: written[1].keyIdeas, placed: [] };
	assert.equal(writtenEnding(start), roomDoneLine);
	assert.match(stepNote(start), /That was the last written question of this room for today/);
	assert.equal(roomOver({ messages: [{ role: 'assistant', submissionId: 'p1', text: `Yes.\n\n${roomDoneLine}` }], submissions: [sent('p1', 'An answer.', start)] }), 'Base case');
	// A first sitting is not practice: its one-question start still goes on in the room, as before.
	const study = { ...start, practice: undefined };
	assert.equal(writtenEnding(study), undefined);
});

test('a study visit and a due check open as before', async () => {
	const made = await store();
	try {
		const study = `${owner}:study`;
		await openVisit(made, study, home, roomId, day(1));
		const start = await roomStartStep(made, study);
		assert.deepEqual([start.move, start.question, start.practice], ['teach', written[1].prompt, undefined]);
		assert.equal(start.lesson, curated.lessons.get(roomId));
	} finally { await made.close(); }
});

// Swarm finding L08 (prod, 2026-12-19): a library map started by typing its topic ("language models") is stored in that
// conversation, not in a library home, so every room engine lookup by home id found no library map. Its rooms opened on
// no lesson or written question, practice opened a fresh intake that never ended, and later checks asked the room's goal
// instead of its held-back written question. A typed-topic library map is the same library map: it gets all of these.
test('a library map started by typing its topic opens its rooms, practice and later checks on its written questions', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const { dueCheckStep } = await import('../src/server/due-check.ts');
	const made = createSqliteSkillMapStore(':memory:');
	try {
		const typed = `${owner}:typed-topic`;
		const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
		assert.equal(opened?.kind, 'curated-start');
		assert.equal(opened.question, written[0].prompt);
		// The typed chat's answer to that first question says which question it was, like a room's answer.
		// The topic message carries the step; its reply asked the question; the next message answers it.
		const typedTurn = { revision: 2, submissions: [sent('t0', 'I want to learn recursion', opened), sent('t1', 'An answer.')],
			messages: [{ role: 'user', submissionId: 't0', text: 'I want to learn recursion' }, { role: 'assistant', submissionId: 't0', text: written[0].prompt },
				{ role: 'user', submissionId: 't1', text: 'An answer.' }] };
		assert.deepEqual(await judgeSubmission({ store: made, complete: grader({ result: 'wrong' }), conversationId: typed, snapshot: typedTurn, submissionId: 't1', now: day(1, 8) }), { grade: 'recorded' });
		assert.equal((await made.mapChecks(typed, [owner])).at(-1)?.item, 0);

		const study = `${owner}:typed-study`;
		assert.equal((await openVisit(made, study, typed, roomId, day(1))).mode, 'practice', 'that answer set the room a check time');
		const fresh = `${owner}:typed-fresh`;
		const other = createSqliteSkillMapStore(':memory:');
		try {
			// A room whose first question the typed chat did not ask opens on it, with no placement in the tutor's note.
			await curatedStartStep(other, fresh, 'I want to learn recursion', day(1, 8));
			const visit = `${owner}:typed-room`;
			assert.equal((await openVisit(other, visit, fresh, roomId, day(1))).mode, 'study');
			const start = await roomStartStep(other, visit);
			assert.ok(start, 'a room of the typed map opens on a written question');
			assert.equal(start.question, written[0].prompt);
			assert.doesNotMatch(stepNote(start), /placement|placed/i, 'the learner took no placement');
			// A message sent before the room had steps (no step stored) is not graded against a question the screen never showed.
			const prompts = [];
			const old = { revision: 1, submissions: [sent('o1', 'Some words.')], messages: [{ role: 'user', submissionId: 'o1', text: 'Some words.' }] };
			await judgeSubmission({ store: other, complete: async (prompt) => { prompts.push(JSON.stringify(prompt)); return JSON.stringify({ roomId, kind: 'recall', result: 'wrong', aided: false, unprompted: true }); },
				conversationId: visit, snapshot: old, submissionId: 'o1', now: day(1, 1) });
			assert.ok(prompts.every((prompt) => !prompt.includes(written[0].prompt.slice(0, 40))), 'no written question as the key');
		} finally { await other.close(); }

		// In the room after the typed chat: its first question is spent, as a placement question is, and the miss opens the lesson.
		const room = `${owner}:typed-study-2`;
		await made.linkMap(room, typed, roomId, day(1, 9), 'study');
		const start = await roomStartStep(made, room);
		assert.deepEqual([start.move, start.question, start.lesson], ['teach', written[1].prompt, curated.lessons.get(roomId)]);
		const first = { revision: 1, submissions: [sent('s1', 'A wrong answer.', start)], messages: [{ role: 'user', submissionId: 's1', text: 'A wrong answer.' }] };
		assert.deepEqual(await judgeSubmission({ store: made, complete: grader({ result: 'wrong' }), conversationId: room, snapshot: first, submissionId: 's1', now: day(1, 9) }), { grade: 'recorded' });
		assert.equal((await made.mapChecks(typed, [owner])).at(-1)?.item, 1, 'the answer names its written question');

		const practice = `${owner}:typed-practice`;
		assert.equal((await openVisit(made, practice, typed, roomId, day(1, 15))).mode, 'practice');
		const again = await roomStartStep(made, practice);
		assert.equal(again?.practice, true, 'practice opens on the queue of written questions and ends');
		assert.notEqual(again.question, written[0].prompt, 'never the question the typed chat already spent');

		const due = `${owner}:typed-due`;
		await openVisit(made, due, typed, roomId, day(3));
		const check = await dueCheckStep(made, due, day(3));
		assert.equal(check?.question, curated.checks.get(roomId).at(-1).prompt, 'the later check asks the held-back written question');
	} finally { await made.close(); }
});

// Jon 2026-12-19 ("Yes" to routing typed topics): a typed topic that matches a library map goes through the same room
// flow as a Home card: its first room's written questions, each graded on its own key, then the room's ending, with the
// tutor still there. Before, the typed chat asked the first question and then talked freely (swarm finding L08).
test('a typed topic that names a library map walks its first room\'s written questions, then ends the room', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const made = createSqliteSkillMapStore(':memory:');
	try {
		const typed = `${owner}:typed-room-flow`;
		const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
		const turns = [sent('t0', 'I want to learn recursion', opened)];
		const messages = [{ role: 'user', submissionId: 't0', text: 'I want to learn recursion' }, { role: 'assistant', submissionId: 't0', text: written[0].prompt }];
		const sitting = sittingChecks(written);
		for (const [index, check] of sitting.entries()) {
			const state = { revision: index + 1, submissions: turns, messages };
			const step = await roomNextStep(made, typed, state, { text: 'An answer.' });
			assert.deepEqual(step?.kind === 'room-next' && [step.open.question, step.next?.question], [check.prompt, sitting[index + 1]?.prompt], `answer ${index + 1} answers written question ${index + 1}`);
			const id = `a${index}`;
			turns.push(sent(id, 'An answer.', step));
			messages.push({ role: 'user', submissionId: id, text: 'An answer.' });
			const prompts = [];
			assert.deepEqual(await judgeSubmission({ store: made, complete: async (prompt) => { prompts.push(JSON.stringify(prompt)); return grader({ result: 'wrong' })(); },
				conversationId: typed, snapshot: { revision: index + 2, submissions: turns, messages }, submissionId: id, now: day(1, 9 + index) }), { grade: 'recorded' });
			assert.ok(prompts.some((prompt) => prompt.includes(check.keyIdeas[0].slice(0, 20))), 'graded on that question\'s own key');
			assert.equal((await made.mapChecks(typed, [owner])).at(-1)?.item, written.indexOf(check));
			messages.push({ role: 'assistant', submissionId: id, text: withWrittenEnding('Not quite.', step) });
		}
		assert.match(messages.at(-1).text, new RegExp(roomDoneLine.slice(0, 30)), 'the room ends under the last answer');
		assert.equal(roomOver({ submissions: turns, messages }), opened.roomTitle);
		const over = await roomNextStep(made, typed, { submissions: turns, messages }, { text: 'Why is that?' });
		assert.deepEqual(over, { kind: 'room-over', roomTitle: opened.roomTitle }, 'the tutor stays');
		// Talk after the room ended is help for the room's next check, as in a room opened from Home.
		const roomLab = createSqliteRoomLabStore(':memory:');
		try {
			turns.push(sent('w1', 'Why is that?', over));
			messages.push({ role: 'user', submissionId: 'w1', text: 'Why is that?' }, { role: 'assistant', submissionId: 'w1', text: 'Because the calls must stop somewhere.' });
			await judgeSubmission({ store: made, roomLab, complete: grader({}), conversationId: typed, snapshot: { revision: 9, submissions: turns, messages }, submissionId: 'w1', now: day(1, 14) });
			assert.equal((await roomLab.read(owner, curated.id, roomId)).record.taughtAt, day(1, 14).toISOString());
		} finally { await roomLab.close(); }
	} finally { await made.close(); }
});

test('a typed topic\'s room catches up a written answer whose grade was lost', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const made = createSqliteSkillMapStore(':memory:');
	try {
		const typed = `${owner}:typed-catch-up`;
		const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
		const turns = [sent('t0', 'I want to learn recursion', opened)];
		const step = await roomNextStep(made, typed, { submissions: turns, messages: [] }, { text: 'An answer.' });
		turns.push(sent('a0', 'An answer.', step));
		const messages = [{ role: 'user', submissionId: 't0', text: 'I want to learn recursion' }, { role: 'assistant', submissionId: 't0', text: written[0].prompt },
			{ role: 'user', submissionId: 'a0', text: 'An answer.' }, { role: 'assistant', submissionId: 'a0', text: withWrittenEnding('Not quite.', step) }];
		assert.deepEqual(await judgeSubmission({ store: made, complete: grader({ result: 'wrong' }), conversationId: typed, catchUp: true,
			snapshot: { revision: 2, submissions: turns, messages }, submissionId: 'a0', now: day(1, 9) }), { grade: 'recorded' });
	} finally { await made.close(); }
});

// Astra's audit of PR 622 (2026-12-19), finding 1: a learner took a hint in a typed topic's chat, then opened the same
// room fresh from the map and answered the same question. The hint was only in the typed chat's transcript, so the
// fresh visit stored the answer as their own work. Help a reply gave a room is noted on the room, as talk after a room
// ends already is, so a fresh visit reads it. A later answer in the same chat already reads it from its own transcript.
test('a hint in a typed topic\'s room is help in a fresh visit of that room, and not on the next question in the same chat', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const made = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	try {
		const typed = `${owner}:typed-hint`;
		const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
		const turns = [sent('t0', 'I want to learn recursion', opened)];
		const messages = [{ role: 'user', submissionId: 't0', text: 'I want to learn recursion' }, { role: 'assistant', submissionId: 't0', text: written[0].prompt }];
		const say = async (id, text, reply, at, grade = { result: 'correct' }) => {
			const step = await roomNextStep(made, typed, { submissions: turns, messages }, { text });
			turns.push(sent(id, text, step));
			messages.push({ role: 'user', submissionId: id, text }, { role: 'assistant', submissionId: id, text: withWrittenEnding(reply, step) });
			return { step, judged: await judgeSubmission({ store: made, roomLab, complete: grader(grade), conversationId: typed, snapshot: { submissions: turns, messages }, submissionId: id, now: at }) };
		};
		const hint = await say('h1', 'Can I get a hint?', 'Think about the smallest list there is.', day(1, 9));
		assert.equal(hint.step.kind, 'room-help');
		assert.deepEqual(hint.judged, { grade: 'skipped' });
		await say('a0', 'An answer.', 'Yes.', day(1, 9, 5));
		await say('a1', 'Another answer.', 'Yes.', day(1, 9, 10));
		const [first, second] = (await made.mapChecks(typed, [owner])).filter((check) => check.kind !== 'placement').slice(-2);
		assert.equal(first.seenHelp, true, 'the answer after the hint is helped, as before');
		assert.equal(second.aided, false, 'the next question in the same chat is still the learner\'s own');

		const fresh = createSqliteSkillMapStore(':memory:');
		try {
			const chat = `${owner}:typed-hint-2`;
			const again = await curatedStartStep(fresh, chat, 'I want to learn recursion', day(1, 8));
			const step = await roomNextStep(fresh, chat, { submissions: [sent('t0', 'I want to learn recursion', again)], messages: [] }, { text: 'Can I get a hint?' });
			const helped = { submissions: [sent('t0', 'I want to learn recursion', again), sent('h1', 'Can I get a hint?', step)],
				messages: [{ role: 'assistant', submissionId: 't0', text: written[0].prompt }, { role: 'assistant', submissionId: 'h1', text: 'Think about the smallest list there is.' }] };
			await judgeSubmission({ store: fresh, roomLab, complete: grader({}), conversationId: chat, snapshot: helped, submissionId: 'h1', now: day(2, 9) });
			// The learner leaves without answering and opens the room from the map: it asks the same question.
			const room = `${owner}:typed-hint-room`;
			await fresh.linkMap(room, chat, roomId, day(2, 10), 'study');
			const start = await roomStartStep(fresh, room);
			assert.equal(start.question, written[0].prompt);
			const answered = { submissions: [sent('r1', 'An answer.', start)], messages: [{ role: 'user', submissionId: 'r1', text: 'An answer.' }] };
			assert.deepEqual(await judgeSubmission({ store: fresh, roomLab, complete: grader({}), conversationId: room, snapshot: answered, submissionId: 'r1', now: day(2, 10) }), { grade: 'recorded' });
			assert.equal((await fresh.mapChecks(chat, [owner])).at(-1)?.aided, true, 'the hint is help in the fresh visit');
		} finally { await fresh.close(); }
	} finally { await roomLab.close(); await made.close(); }
});

// Astra's audit of PR 622, finding 3: a reply that Cancel stopped after it showed words was help the learner read, but
// only a later check's chat noted it. A stop before any words showed nothing.
test('a stopped reply that showed words in a room is help for that room; one stopped before any words is not', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	for (const [text, helps] of [['Think about the smallest list there is.', true], ['', false]]) {
		const made = createSqliteSkillMapStore(':memory:');
		const roomLab = createSqliteRoomLabStore(':memory:');
		try {
			const typed = `${owner}:typed-stopped`;
			const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
			const step = await roomNextStep(made, typed, { submissions: [sent('t0', 'I want to learn recursion', opened)], messages: [] }, { text: 'Can I get a hint?' });
			const snapshot = { submissions: [sent('t0', 'I want to learn recursion', opened), { ...sent('h1', 'Can I get a hint?', step), outcome: 'aborted' }],
				messages: [{ role: 'assistant', submissionId: 't0', text: written[0].prompt }, { role: 'assistant', submissionId: 'h1', text }] };
			await judgeSubmission({ store: made, roomLab, complete: grader({}), conversationId: typed, snapshot, submissionId: 'h1', now: day(1, 9) });
			assert.equal((await roomLab.read(owner, curated.id, roomId)).record.taughtAt, helps ? day(1, 9).toISOString() : undefined);
		} finally { await roomLab.close(); await made.close(); }
	}
});

// Astra's audit of PR 622, finding 2: the typed chat's first question was asked only by the tutor, told to ask it word
// for word, and its answer is graded on that question's key. Code shows it now, as it shows a room's written questions.
test('the reply that opens a typed topic\'s room ends on its first written question, word for word', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const made = createSqliteSkillMapStore(':memory:');
	try {
		const opened = await curatedStartStep(made, `${owner}:typed-shown`, 'I want to learn recursion', day(1, 8));
		const lead = "Let's start with one question to see where you stand.";
		assert.equal(writtenEnding(opened), written[0].prompt);
		assert.equal(withWrittenEnding(`${lead} ${written[0].prompt}`, opened), `${lead}\n\n${written[0].prompt}`, 'the tutor\'s own copy shows once');
		assert.equal(withWrittenEnding(lead, opened), `${lead}\n\n${written[0].prompt}`, 'a reply that left it out still shows it');
		assert.equal(withWrittenEnding('Hello! Ready? Here we go.', opened), `${lead}\n\n${written[0].prompt}`, 'code shows the whole opening');
		const { keyIdeas, roomId: _room, ...legacy } = opened;
		assert.equal(writtenEnding(legacy), undefined, 'a start stored before it named the key is left as it was');
		assert.ok(keyIdeas.length > 0);
	} finally { await made.close(); }
});

// Astra's recheck of PR 622 (2026-12-19): a hint that Cancel stopped after "Stop at zero." showed, then a right answer in
// the same chat, was stored as the learner's own work. That chat's own note is set aside (its transcript counts), but
// the transcript only counted a stopped help reply when another turn kept the question open.
test('an answer after a stopped hint that showed words, in the same chat, is helped', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const made = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	try {
		const typed = `${owner}:typed-stopped-hint`;
		const opened = await curatedStartStep(made, typed, 'I want to learn recursion', day(1, 8));
		const turns = [sent('t0', 'I want to learn recursion', opened)];
		const messages = [{ role: 'user', submissionId: 't0', text: 'I want to learn recursion' }, { role: 'assistant', submissionId: 't0', text: written[0].prompt }];
		const hint = await roomNextStep(made, typed, { submissions: turns, messages }, { text: 'Can I get a hint?' });
		turns.push({ ...sent('h1', 'Can I get a hint?', hint), outcome: 'aborted' });
		messages.push({ role: 'user', submissionId: 'h1', text: 'Can I get a hint?' }, { role: 'assistant', submissionId: 'h1', text: 'Stop at zero.' });
		await judgeSubmission({ store: made, roomLab, complete: grader({}), conversationId: typed, snapshot: { submissions: turns, messages }, submissionId: 'h1', now: day(1, 9) });
		const step = await roomNextStep(made, typed, { submissions: turns, messages }, { text: 'An answer.' });
		turns.push(sent('a0', 'An answer.', step));
		messages.push({ role: 'user', submissionId: 'a0', text: 'An answer.' });
		const prompts = [];
		assert.deepEqual(await judgeSubmission({ store: made, roomLab, complete: async (prompt) => { prompts.push(JSON.stringify(prompt)); return grader({})(); }, conversationId: typed,
			snapshot: { submissions: turns, messages }, submissionId: 'a0', now: day(1, 9, 1) }), { grade: 'recorded' });
		const check = (await made.mapChecks(typed, [owner])).at(-1);
		assert.equal(check.seenHelp, true, 'seen help: credit counts it as helped (help.ts unsureCounts), as after a hint that finished');
		assert.ok(prompts.some((prompt) => prompt.includes(written[0].keyIdeas[0].slice(0, 20))), 'graded on the open written question');
	} finally { await roomLab.close(); await made.close(); }
});

// Astra's recheck of PR 622: a reply that opened the typed room on a different question showed two questions, and one
// that asked only on a card showed none (the card went, and an empty reply got no written question). The learner sees
// exactly the one written question its answer is graded on.
test('the reply that opens a typed topic\'s room shows exactly its one written question, whatever the tutor asked', async () => {
	const { curatedStartStep } = await import('../src/server/curated-start.ts');
	const { withoutCardBesideWrittenQuestion } = await import('../src/server/durable/projection.ts');
	const made = createSqliteSkillMapStore(':memory:');
	try {
		const opened = await curatedStartStep(made, `${owner}:typed-one`, 'I want to learn recursion', day(1, 8));
		const lead = "Let's start with one question to see where you stand.";
		const shown = `${lead}\n\n${written[0].prompt}`;
		assert.equal(withWrittenEnding(`${lead} **Imagine counting down from 10. When should the countdown stop?**`, opened), shown);
		assert.equal(withWrittenEnding('When should a countdown stop?', opened), shown);
		// Astra's pass 3: a question of the tutor's own before the exact copy, or one with no question mark, showed too.
		assert.equal(withWrittenEnding(`What is a base case? ${written[0].prompt}`, opened), shown);
		assert.equal(withWrittenEnding('Name a base case for a list.', opened), shown);
		const card = { kind: 'question', submitLabel: 'Submit', items: [{ name: 'item', prompt: 'When should a countdown stop?', required: true, multiple: false,
			choices: [{ value: 'a', label: 'At zero' }, { value: 'b', label: 'Never' }] }] };
		const reply = { role: 'assistant', submissionId: 't0', text: '', tools: [{ id: 'c', name: 'present_question', state: 'done', input: {} }], data: { questionnaire: [card] } };
		withoutCardBesideWrittenQuestion({ revision: 1, submissions: [sent('t0', 'I want to learn recursion', opened)], messages: [reply] }, new Map());
		assert.equal(withWrittenEnding(reply.text, opened, Boolean(reply.data.questionnaire?.length)), shown, 'a card-only reply still shows the written question');
	} finally { await made.close(); }
});
