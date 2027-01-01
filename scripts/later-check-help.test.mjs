import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedById } from '../src/learning/curated-maps.ts';
import { helpInForce } from '../src/learning/skill-map.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { helpFor, judgeSubmission, savedChats } from './saved-chats-fixture.mjs';

// Help given in one chat counts for the room's later check in another, and a late or failed grade never changes that.
const curated = curatedById('utilitarianism');
const { id: roomId, title } = curated.map.rooms.find((entry) => entry.id === 'consequences');
const room = { roomId, title, curated };
const owner = 'learner-lab';
const home = `${owner}:utilitarianism`;
const start = Date.parse('2026-12-16T15:00:00Z');

async function savedRoom(t) {
	t.mock.timers.enable({ apis: ['Date'], now: start });
	const [maps, roomLab] = [createSqliteSkillMapStore(':memory:'), createSqliteRoomLabStore(':memory:')];
	await maps.saveMap(home, room.curated.map);
	t.after(async () => { await maps.close(); await roomLab.close(); });
	return { maps, roomLab, checks: (id = home) => maps.mapChecks(id, [owner]) };
}

/** A fresh chat that opens on the room's later check, with one answer graded right by a scripted grader. */
async function freshAnswer(maps, store, name, at, step = laterCheck) {
	const chat = `${owner}:${name}`;
	await maps.linkMap(chat, home, room.roomId);
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	return judgeSubmission({ store: maps, roomLab: store, conversationId: chat, complete: async () => JSON.stringify(grade), now: new Date(at),
		submissionId: name, snapshot: { submissions: [{ id: name, outcome: 'completed', text: 'What matters is what happens next.', step }], messages: [] } });
}
const held = room.curated.checks.get(room.roomId).at(-1);
const laterCheck = { kind: 'due-check', roomId: room.roomId, title: room.title, question: held.prompt, keyIdeas: held.keyIdeas, later: 0 };
/** One learner message after the room's written questions ran out, and the tutor's reply to it. */
const afterRoom = (id, text) => ({ submissions: [{ id, outcome: 'completed', text, step: { kind: 'room-over', roomTitle: room.title } }],
	messages: [{ role: 'assistant', submissionId: id, text: 'Results decide it, because the view judges an act only by what follows from it.' }] });

test('tutor talk in a finished room is help for that room’s check a minute later, in another chat', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	const talk = (id, text, at, catchUp = false) => judgeSubmission({ store: maps, roomLab, conversationId: done, now: new Date(at), catchUp,
		complete: async () => { throw new Error('talk after the room is never graded'); }, submissionId: id, snapshot: afterRoom(id, text) });
	assert.equal((await talk('ask', 'Why do only the results matter?', start)).grade, 'skipped');
	assert.deepEqual(await checks(), [], 'the talk itself writes no check');
	assert.equal((await freshAnswer(maps, roomLab, 'soon', start + 60_000)).grade, 'recorded');
	const soon = await checks();
	assert.equal(helpInForce(soon)(soon.at(-1)), true, 'an answer one minute after the explanation is not the learner’s own');
	assert.equal(soon.at(-1).unprompted, false);
	// Twelve hours on, the same answer is the learner's own again.
	// The first later check is stored, so this is the room's next one (one result for each later check).
	await freshAnswer(maps, roomLab, 'later', start + 12 * 3_600_000, { ...laterCheck, later: 1 });
	const later = (await checks()).find((check) => check.submissionId.endsWith('/later'));
	assert.deepEqual([later.aided, later.unprompted], [false, true]);
	// A grade that catches up later must not move the time of the help.
	await talk('ask', 'Why do only the results matter?', start + 13 * 3_600_000, true);
	assert.equal((await helpFor({ store: maps, roomLab }, home, room.roomId))[0].at, new Date(start).toISOString());
});

test('asking for the map in a finished room is help once the tutor has answered', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const done = `${owner}:finished-room`;
	await maps.linkMap(done, home, room.roomId);
	for (const [id, text] of [['a', 'Map.'], ['b', 'open my map please']]) {
		await judgeSubmission({ store: maps, roomLab, conversationId: done, now: new Date(start), complete: async () => '', submissionId: id, snapshot: afterRoom(id, text) });
	}
	await freshAnswer(maps, roomLab, 'soon', start + 60_000);
	assert.equal((await checks()).at(-1).aided, true);
});

// A library room's first step with no written question after it goes on with the tutor's own questions, so it has not ended.
for (const [name, step, outcome, helped] of [
	['is help after the library room ended', { kind: 'room-next' }, 'completed', true],
	['is no help when the reply that would end the room failed', { kind: 'room-next' }, 'failed', false],
	['is no help while another written question is open', { kind: 'room-next', next: { question: held.prompt, keyIdeas: held.keyIdeas } }, 'completed', false],
	['is no help while the room goes on with the tutor', { kind: 'room-start', move: 'ask', question: held.prompt, keyIdeas: held.keyIdeas }, 'completed', false],
]) test(`the reply to a message stored with no step ${name}`, async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const visit = `${owner}:visit`;
	await maps.linkMap(visit, home, room.roomId);
	const before = { ...step, roomTitle: room.title, ...(step.kind === 'room-next' ? { open: { question: held.prompt, keyIdeas: held.keyIdeas } } : {}) };
	await judgeSubmission({ store: maps, roomLab, conversationId: visit, now: new Date(start), complete: async () => JSON.stringify({ skip: true }), submissionId: 'b',
		snapshot: { submissions: [{ id: 'a', outcome, text: 'An answer.', step: before }, { id: 'b', outcome: 'completed', text: 'Only what happens next matters.' }],
			messages: [{ role: 'assistant', submissionId: 'a', text: 'What matters here?' }, { role: 'assistant', submissionId: 'b', text: 'Only what happens next counts.' }] } });
	await freshAnswer(maps, roomLab, 'soon', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[helped, !helped]]);
});

test('a hint on a later check, then a fresh chat a minute later: the help follows the learner there', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const hinted = `${owner}:hinted-check`;
	await maps.linkMap(hinted, home, room.roomId);
	const help = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due: laterCheck };
	const judged = await judgeSubmission({ store: maps, roomLab, conversationId: hinted, now: new Date(start), submissionId: 'hint',
		complete: async () => { throw new Error('a request for help is never graded'); },
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Hint please', step: help }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Think about what the view looks at.' }] } });
	assert.equal(judged.grade, 'skipped');
	await freshAnswer(maps, roomLab, 'soon', start + 60_000);
	const [check] = await checks();
	assert.deepEqual([check.aided, check.seenHelp, check.unprompted], [true, true, false]);
});

test('a later check whose first reply failed is still that check: the retry is graded on its key, as the learner’s own', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:retried-check`;
	await maps.linkMap(chat, home, room.roomId);
	const prompts = [];
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	const snapshot = (partial) => ({ submissions: [{ id: 'lost', outcome: 'failed', text: 'What matters is what happens next.', step: laterCheck },
		{ id: 'again', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
		messages: partial ? [{ role: 'assistant', submissionId: 'lost', text: 'Nearly: the view judges an act by' }] : [] });
	const judge = (shown) => judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'again',
		complete: async (prompt) => { prompts.push(prompt); return JSON.stringify(grade); }, snapshot: snapshot(shown) });
	assert.equal((await judge(false)).grade, 'recorded');
	assert.ok(prompts[0].includes(held.prompt));
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.unprompted], [0, false, true], 'a reply that showed nothing was no help');
});

test('a later check retried after a stopped reply that had shown words counts as helped', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:stopped-check`;
	await maps.linkMap(chat, home, room.roomId);
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	await judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'again', complete: async () => JSON.stringify(grade),
		snapshot: { submissions: [{ id: 'lost', outcome: 'aborted', text: 'Is it the result?', step: laterCheck }, { id: 'again', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'lost', text: 'Nearly: the view judges an act by what' }] } });
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.seenHelp, check.unprompted], [0, true, true, false]);
});

// Astra's validation of PR 573 (2026-12-18): each of these earned an independent right answer.
const laterHelp = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due: laterCheck };
const rightOnOwn = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };

test('a hint on a later check that was stopped after it showed words is still help, in the same chat and in a fresh one', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:stopped-hint`;
	await maps.linkMap(chat, home, room.roomId);
	const shown = [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts' }];
	const stopped = { id: 'hint', outcome: 'aborted', text: 'Hint please', step: laterHelp };
	const never = async () => { throw new Error('a request for help is never graded'); };
	await judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'hint', complete: never,
		snapshot: { submissions: [stopped], messages: shown } });
	await freshAnswer(maps, roomLab, 'other-chat', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]], 'a fresh chat a minute later');
});

test('a stopped hint with words counts as help on the answer that follows it in the same chat, with no room record to lean on', async (t) => {
	const { maps, checks } = await savedRoom(t);
	const chat = `${owner}:stopped-hint-same`;
	await maps.linkMap(chat, home, room.roomId);
	await judgeSubmission({ store: maps, conversationId: chat, now: new Date(start), submissionId: 'answer', complete: async () => JSON.stringify(rightOnOwn),
		snapshot: { submissions: [{ id: 'hint', outcome: 'aborted', text: 'Hint please', step: laterHelp }, { id: 'answer', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts' }] } });
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp, check.aided, check.unprompted], [0, true, true, false]);
});

test('“just tell me” on a later check is stored with help, and the explanation it got is help for a fresh chat', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:told`;
	await maps.linkMap(chat, home, room.roomId);
	let calls = 0;
	const judged = await judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'tell',
		complete: async () => { calls += 1; return JSON.stringify({ skip: true }); },
		snapshot: { submissions: [{ id: 'tell', outcome: 'completed', text: 'just tell me', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'tell', text: 'Only what happens next counts: the view judges an act by its results.' }] } });
	assert.deepEqual([judged.grade, calls], ['recorded', 0]);
	assert.deepEqual((await checks()).map((check) => [check.later, check.result, check.dontKnow, check.aided, check.unprompted]), [[0, 'wrong', true, true, false]]);
	assert.equal((await freshAnswer(maps, roomLab, 'same-check', start + 60_000)).grade, 'skipped');
	await freshAnswer(maps, roomLab, 'copied', start + 60_000, { ...laterCheck, later: 1 });
	assert.deepEqual((await checks()).filter((check) => check.later === 1).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

test('one later check answered in two chats stores one result', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	assert.equal((await freshAnswer(maps, roomLab, 'first-chat', start)).grade, 'recorded');
	assert.equal((await freshAnswer(maps, roomLab, 'second-chat', start + 1_000)).grade, 'skipped');
	assert.deepEqual((await checks()).map((check) => check.later), [0]);
});

// Astra's second validation (2026-12-18): the reply is on screen before its grade is stored, or when no grade ever is.
const answered = (id, text = 'It is about who acts.') => ({ submissions: [{ id, outcome: 'completed', text, step: laterCheck }],
	messages: [{ role: 'assistant', submissionId: id, text: 'Not quite: only what happens next counts, never who acts.' }] });

test('feedback on a later check is help for a fresh chat even while that answer’s own grade is still on its way', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:slow-grade`;
	await maps.linkMap(chat, home, room.roomId);
	await judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'first', snapshot: answered('first'),
		complete: async () => {
			// The learner copies the visible correction into a second chat before this grade returns.
			await freshAnswer(maps, roomLab, 'copied-fast', start + 5_000);
			return JSON.stringify({ ...rightOnOwn, result: 'wrong' });
		} });
	const copied = (await checks()).find((check) => check.submissionId.endsWith('copied-fast'));
	assert.deepEqual([copied.aided, copied.seenHelp, copied.unprompted], [true, true, false]);
});

test('feedback on a later check is help for a fresh chat when the grade call fails outright', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:grade-down`;
	await maps.linkMap(chat, home, room.roomId);
	await assert.rejects(judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start), submissionId: 'first', snapshot: answered('first'),
		complete: async () => { throw new Error('provider 500'); } }));
	await freshAnswer(maps, roomLab, 'after-outage', start + 60_000);
	assert.deepEqual((await checks()).map((check) => [check.aided, check.unprompted]), [[true, false]]);
});

test('a right answer on a later check stays the learner’s own when its grade arrives late, after its reply and a follow-up', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:late-grade`;
	await maps.linkMap(chat, home, room.roomId);
	const first = { id: 'first', at: start, outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck };
	const why = { id: 'why', at: start + 20_000, outcome: 'completed', text: 'Why is that?', step: { kind: 'room-over', roomTitle: room.title } };
	const messages = [{ role: 'assistant', submissionId: 'first', text: 'Right.' }, { role: 'assistant', submissionId: 'why', text: 'Because the view counts only results.' }];
	const judge = (submissionId, at, complete, catchUp = false) => judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(at), submissionId, catchUp, complete,
		snapshot: { submissions: submissionId === 'first' && !catchUp ? [first] : [first, why], messages: submissionId === 'first' && !catchUp ? messages.slice(0, 1) : messages } });
	const down = async () => { throw new Error('provider 500'); };
	// The first grade fails twice, as the engine tries it; the reply was on screen all along.
	await assert.rejects(judge('first', start, down));
	await assert.rejects(judge('first', start + 50, down));
	await judge('why', start + 30_000, down);
	assert.equal((await judge('first', start + 31_000, async () => JSON.stringify(rightOnOwn), true)).grade, 'recorded');
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp ?? false, check.aided, check.unprompted], [0, false, false, true]);
});

test('a later check answered right after a hint in another chat stays helped when its grade arrives late', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const hinted = `${owner}:hint-first`;
	await maps.linkMap(hinted, home, room.roomId);
	await judgeSubmission({ store: maps, roomLab, conversationId: hinted, now: new Date(start), submissionId: 'hint', complete: async () => '',
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Hint please', step: laterHelp }], messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts.' }] } });
	const chat = `${owner}:then-answer`;
	await maps.linkMap(chat, home, room.roomId);
	const answer = answered('first', 'What matters is what happens next.'), snapshot = { ...answer, submissions: answer.submissions.map((entry) => ({ ...entry, at: start + 60_000 })) };
	await assert.rejects(judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start + 60_000), submissionId: 'first', snapshot, complete: async () => { throw new Error('provider 500'); } }));
	await judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start + 13 * 3_600_000), submissionId: 'first', snapshot, catchUp: true, complete: async () => JSON.stringify(rightOnOwn) });
	const [check] = await checks();
	assert.deepEqual([check.aided, check.unprompted], [true, false], 'the help came before the answer, however late the grade');
});

test('a second try of the same grade after a provider failure does not take its own reply for earlier help', async (t) => {
	const { maps, roomLab, checks } = await savedRoom(t);
	const chat = `${owner}:retried-grade`;
	await maps.linkMap(chat, home, room.roomId);
	let calls = 0;
	const attempt = () => judgeSubmission({ store: maps, roomLab, conversationId: chat, now: new Date(start + calls), submissionId: 'first',
		snapshot: answered('first', 'What matters is what happens next.'),
		complete: async () => { if ((calls += 1) === 1) throw new Error('provider 500'); return JSON.stringify(rightOnOwn); } });
	await attempt().catch(attempt);
	const [check] = await checks();
	assert.deepEqual([check.later, check.aided, check.unprompted], [0, false, true]);
});

// Real-tutor walk, run 50239509575 (2026-12-18): the tutor marks its hint, as its rules say. 5 of 5 answers after such
// a hint stored no grade, on both sides of the run. The fake tutors of the tests above never mark a hint. A marked
// reply made the grade wait on the grader naming the room of the help. Code showed the question, so code knows the room.
test('an answer to a later check after a hint that the tutor marked is graded as practice, and the grader is not asked which room the hint was about', async (t) => {
	const { maps, checks } = await savedRoom(t);
	const chat = `${owner}:marked-hint`;
	await maps.linkMap(chat, home, room.roomId);
	const prompts = [];
	const judged = await judgeSubmission({ store: maps, conversationId: chat, now: new Date(start), submissionId: 'answer',
		complete: async (prompt) => { prompts.push(prompt); return JSON.stringify(rightOnOwn); },
		snapshot: { submissions: [{ id: 'hint', outcome: 'completed', text: 'Can I get a hint?', step: laterHelp }, { id: 'answer', outcome: 'completed', text: 'What matters is what happens next.', step: laterCheck }],
			messages: [{ role: 'assistant', submissionId: 'hint', text: 'Look at what the view counts.', data: { reveal: [{ kind: 'hint', requested: true }] } }] } });
	assert.deepEqual(judged, { grade: 'recorded' });
	assert.equal(prompts.length, 1, 'one grade call');
	assert.doesNotMatch(prompts[0], /helpRoomId/);
	const [check] = await checks();
	assert.deepEqual([check.later, check.seenHelp, check.aided, check.unprompted, check.helpRoomId], [0, true, true, false, room.roomId]);
});
