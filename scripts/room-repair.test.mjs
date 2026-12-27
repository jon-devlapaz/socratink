import assert from 'node:assert/strict';
import test from 'node:test';
import { answerCards } from '../src/learning/answer-card.ts';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { learnerVisibleText, roomDoneLine } from '../src/learning/learner-text.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { holdsKey, openFixedQuestion, roomOver, stepNote, withRepairAsked, withWrittenEnding, writtenEnding } from '../src/learning/step.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { labelGivenHelp } from '../src/server/durable/projection.ts';
import { roomNextStep, roomOpeningStep } from '../src/server/room-start.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';

// Failure case: in a library room one miss was enough for the tutor to tell. The note asked it to name what was missing, and
// Socratink then showed the next written question, so the learner never repaired their own idea (100 simulated learners on
// prod, 2026-12-26: 14 scenarios). The first miss now gets a pointer and the same question again; the second is explained.
const owner = 'learner-repair';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = curated.map.rooms[3].id;
const [first, second, third] = curated.checks.get(roomId).map((check) => ({ question: check.prompt, keyIdeas: check.keyIdeas }));

/** A room visit played turn by turn. `kind` is what the reply marked, if anything; the step is read off the reply as the snapshot does. */
async function visit(play, mode) {
	const store = createSqliteSkillMapStore(':memory:');
	const id = `${owner}:room`;
	try {
		await store.saveMap(home, curated.map);
		await store.linkMap(id, home, roomId, new Date(), mode);
		const state = { revision: 1, submissions: [], messages: [] };
		const say = async (text, { kind, outcome = 'completed', reply = 'A reply.', ...input } = {}) => {
			const step = await (state.submissions.length ? roomNextStep(store, id, state, { text, ...input }) : roomOpeningStep(store, id, { text, ...input }));
			const said = { role: 'assistant', submissionId: `${state.submissions.length + 1}`, text: reply, ...(kind ? { data: { reveal: [{ kind }] } } : {}) };
			const left = outcome === 'completed' ? withRepairAsked(step, said) : step;
			state.submissions.push({ id: said.submissionId, text, outcome, step: left });
			state.messages.push({ role: 'user', submissionId: said.submissionId, text }, { ...said, text: outcome === 'completed' ? withWrittenEnding(reply, left) : reply });
			return { sent: step, left, shown: writtenEnding(left) };
		};
		await play({ say, state, store, id });
	} finally { await store.close(); }
}

test('a first miss keeps the question open for one repair; the second try is explained and the room goes on', () => visit(async ({ say, state }) => {
	const miss = await say('It never stops.', { kind: 'hint' });
	assert.equal(miss.sent.repair, 'offer');
	assert.equal(miss.shown, first.question, 'the same question shows again, not the next one');
	assert.deepEqual(openFixedQuestion(state), first);

	const again = await say('It checks if n is 0.', { kind: 'hint' });
	assert.deepEqual([again.sent.open, again.sent.next, again.sent.repair], [first, second, 'used']);
	assert.equal(again.shown, second.question, 'there is no third try, whatever the reply marked');

	const next = await say('An answer.');
	assert.deepEqual([next.sent.open, next.sent.repair], [second, 'offer'], 'the next question has its own first try');
	assert.equal(next.shown, third.question, 'an answer that holds moves on');
}));

test('a reply that explained, or marked nothing, moves on as before', async () => {
	for (const kind of [undefined, 'partial', 'full_answer']) await visit(async ({ say }) => {
		assert.equal((await say('An answer.', { kind })).shown, second.question, String(kind));
	});
});

test('a miss on the last question is repaired before the room ends', () => visit(async ({ say, state }) => {
	await say('An answer.');
	await say('An answer.');
	const miss = await say('An answer.', { kind: 'hint' });
	assert.equal(miss.shown, third.question);
	assert.equal(roomOver(state), undefined, 'the room is not over while a repair is open');
	assert.equal((await say('Another try.')).shown, roomDoneLine);
	assert.ok(roomOver(state));
}));

test('a learner with no answer is taught, not asked for a repair', () => visit(async ({ say }) => {
	await say('An answer.');
	const gaveUp = await say("I don't know");
	assert.equal(gaveUp.sent.repair, undefined);
	assert.match(stepNote(gaveUp.sent), /Do not make them guess/);
	assert.equal(gaveUp.shown, third.question);
}));

test('a hint asked for, or a reply that was lost, does not use the repair up', () => visit(async ({ say }) => {
	await say('Can I get a hint?');
	await say('A lost try.', { outcome: 'failed' });
	const miss = await say('A miss.', { kind: 'hint' });
	assert.equal(miss.sent.repair, 'offer');
	assert.equal(miss.shown, first.question);
	await say('Can I get a hint?', { kind: 'hint' });
	await say('A lost second try.', { outcome: 'aborted' });
	const again = await say('A second try.');
	assert.equal(again.sent.repair, 'used', 'help and lost replies in between do not give a third try');
	assert.equal(again.shown, second.question);
}));

test('practice is a fixed short run: it offers no repair', () => visit(async ({ say }) => {
	const miss = await say('A miss.', { kind: 'hint' });
	assert.equal(miss.sent.repair, undefined);
	assert.notEqual(miss.shown, miss.sent.question);
}, 'practice'));

test('the note offers one repair without giving the answer away, and explains after the second try', () => visit(async ({ say }) => {
	const offer = stepNote((await say('A miss.', { kind: 'hint' })).sent);
	assert.match(offer, /mark_reveal with kind hint/);
	assert.match(offer, /Do not state the missing idea or the right result/);
	assert.match(offer, /no footing[^.]*explain the idea/);
	assert.doesNotMatch(offer, /name what it left out/);
	const used = stepNote((await say('A second try.')).sent);
	assert.match(used, /second try/);
	assert.match(used, /ask for no third try/);
}));

// REVIEW.md: credit marked "on your own" after tutor help is always a fault.
test('the repaired answer is stored with help, and its card says so; the first try is the learner\'s own', () => visit(async ({ say, state, store, id }) => {
	await say('A miss.', { kind: 'hint', reply: 'The stop is there. Look at what happens without it.' });
	await say('It stops at 0, and without that the calls never end.');
	const prompts = [];
	const grade = (submissionId, result) => judgeSubmission({ store, conversationId: id, snapshot: state, submissionId,
		complete: async (prompt) => { prompts.push(prompt); return JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result }); } });
	assert.deepEqual(await grade('1', 'partial'), { grade: 'recorded' });
	assert.deepEqual(await grade('2', 'correct'), { grade: 'recorded' });
	const [miss, repaired] = (await store.checks(id, [owner])).filter((check) => check.kind !== 'placement');
	assert.deepEqual([miss.result, miss.aided, miss.item], ['partial', false, 0]);
	assert.deepEqual([repaired.result, repaired.aided, repaired.item, repaired.helpRoomId], ['correct', true, 0, roomId]);
	assert.equal(prompts.length, 2, 'code names the room of the help, so no grade is asked for twice');
	const cards = answerCards(state, new Map([['1', roomId], ['2', roomId]]), false);
	assert.deepEqual([cards.get('1').helpShown, cards.get('2').helpShown], [undefined, true]);
	assert.equal(cards.get('1').feedback, 'The stop is there. Look at what happens without it.');
}));

// Review of PR 703: the stored `aided` looks one turn back, so a turn between the pointer and the answer lost the help.
test('a repaired answer is stored with help when other turns came between the pointer and the answer', async () => {
	for (const between of [['ok'], ['A lost try.', { outcome: 'failed', reply: '' }]]) await visit(async ({ say, state, store, id }) => {
		await say('A miss.', { kind: 'hint' });
		await say(...between);
		assert.equal((await say('It stops at 0, and without that the calls never end.')).sent.repair, 'used');
		await judgeSubmission({ store, conversationId: id, snapshot: state, submissionId: '3',
			complete: async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }) });
		const [repaired] = (await store.checks(id, [owner])).filter((check) => check.submissionId === '3');
		assert.deepEqual([repaired.aided, repaired.seenHelp, repaired.unprompted], [true, true, false], between[0]);
	});
});

test('in the app, a hint mark on a miss shows the same question again, and the next answer is the second try', async () => {
	await fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, curated.map);
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutorAt = async (count) => responses[(await until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count))[count - 1]];
		const id = `${owner}:app`;
		const replyTo = async (index) => (await until(() => engine.snapshot(id), (value) => value.submissions[index]?.outcome)).messages.filter((message) => message.role === 'assistant')[index].text;
		try {
			await store.linkMap(id, home, roomId);
			await engine.submit(id, 'It never stops.');
			finishTool(await tutorAt(1), 'mark_reveal', { kind: 'hint' });
			finish(await tutorAt(2), 'You saw that it can run on. Try the part about the check once more.');
			assert.equal(await replyTo(0), `You saw that it can run on. Try the part about the check once more.\n\n${first.question}`);
			await engine.submit(id, 'It checks for 0 first.');
			finish(await tutorAt(3), 'Yes, that holds now.');
			assert.equal(await replyTo(1), `Yes, that holds now.\n\n${second.question}`);
			assert.ok(requests.some((messages) => JSON.stringify(messages).includes('This is their second try')), 'the tutor is told it is the second try');
		} finally { await engine.close(); await store.close(); }
	});
});

// Run 52030888914: after 5 of 5 wrong second tries the learner got only "I can show a full answer. See it / Try once more".
test('in the app, the explanation after a second miss shows at once, not behind a See it card', async () => {
	await fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, curated.map);
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutorAt = async (count) => responses[(await until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count))[count - 1]];
		const id = `${owner}:second-miss`;
		const replyTo = async (index) => (await until(() => engine.snapshot(id), (value) => value.submissions[index]?.outcome)).messages.filter((message) => message.role === 'assistant')[index].text;
		try {
			await store.linkMap(id, home, roomId);
			await engine.submit(id, 'It never stops.');
			finishTool(await tutorAt(1), 'mark_reveal', { kind: 'hint' });
			finish(await tutorAt(2), 'You saw that it can run on. Try the part about the check once more.');
			await replyTo(0);
			await engine.submit(id, 'It checks that n is big.');
			finishTool(await tutorAt(3), 'mark_reveal', { kind: 'full_answer' });
			finish(await tutorAt(4), 'Not yet. It checks for the smallest case first and stops there.');
			assert.equal(await replyTo(1), `Not yet. It checks for the smallest case first and stops there.\n\n${second.question}`);
		} finally { await engine.close(); await store.close(); }
	});
});

// Prod, 2026-12-27: the reply to a miss opened on the tutor's note to itself, which held the missing idea. Hiding it in the chat
// alone left it in the journal, on practice cards and in the tutor's own history (Astra's audit of PR 704).
const note = 'The learner\'s answer names the stopping check. The key idea that the calls never end is missing. So this is the repair case.';
const pointer = 'You saw the check. Try the part about what happens without it once more.';
const inApp = (play) => fixture(async ({ requests, responses, options }) => {
	const store = createSqliteSkillMapStore(':memory:');
	await store.saveMap(home, curated.map);
	const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
	const id = `${owner}:note`;
	const tutorTurns = () => requests.flatMap((messages, index) => messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]);
	const tutorAt = async (count) => responses[(await until(async () => tutorTurns(), (found) => found.length >= count))[count - 1]];
	const settled = (index) => until(() => engine.snapshot(id), (value) => value.submissions[index]?.outcome);
	try {
		await store.linkMap(id, home, roomId);
		await play({ engine, store, id, tutorAt, settled, asked: (count) => JSON.stringify(requests[tutorTurns()[count - 1]]) });
	} finally { await engine.close(); await store.close(); }
});
const lastReply = (snapshot) => snapshot.messages.filter((message) => message.role === 'assistant').at(-1)?.text;

test('in the app, the tutor\'s note to itself reaches no reader: stream, chat, journal card or its next request', () => inApp(async ({ engine, id, tutorAt, settled, asked }) => {
	await engine.submit(id, 'It checks if n is 0.');
	finishTool(await tutorAt(1), 'mark_reveal', { kind: 'hint' });
	const stream = await tutorAt(2);
	chunk(stream, { content: `«ANSWER» ${note}` });
	await new Promise((resolve) => { setTimeout(resolve, 300); });
	assert.doesNotMatch(JSON.stringify((await engine.snapshot(id)).messages.map(({ text }) => text)), /never end/);
	finish(stream, `\n\n${pointer}`);
	const state = await settled(0);
	assert.equal(lastReply(state), `${pointer}\n\n${first.question}`);
	assert.equal(answerCards(state, new Map([[state.submissions[0].id, roomId]]), false).get(state.submissions[0].id).feedback, pointer);
	await engine.submit(id, 'Without it, it runs for ever.');
	finish(await tutorAt(3), 'Yes, that holds now.');
	await settled(1);
	assert.doesNotMatch(asked(3), /calls never end/);
	assert.match(asked(3), /Try the part about what happens without it/);
}));

// Astra's reads of PRs 718 and 725: help was read from what is left once the note is hidden, so teaching the learner had read did not
// count, and the right answer after it was stored as their own work.
const lesson = 'Think about what happens as you remove the first number from a list each time you call the function. Start with three numbers and take one away. You have two numbers left. Repeat that and keep track of how many remain. When there is nothing left to remove, think about what value you could add to a running total without changing it. That value is the one to give back.';
const folders = 'Think about a folder that contains files but no other folders. Once you have checked its files there is nowhere deeper to go. Also consider what should happen the moment you find the file you are searching for. In either situation you can finish without another recursive call.';
const rightAnswers = ['Check n == 0 or the calls never end.', 'The empty list, and it returns zero.', 'It stops when it finds the file or when there are no more folders inside to search.'];
/** Whether the right answer after `reply` was stored as given with help. `turn` is the answer that `reply` answers. With `late`, that
 * answer's own grade comes only while the next one is being graded. */
const seenHelpAfter = (reply, { stop = false, rewrite, turn = 0, late = false } = {}) => {
	let found;
	return inApp(async ({ engine, store, id, tutorAt, settled }) => {
		const grade = async (snapshot, index) => assert.deepEqual(await judgeSubmission({ store, conversationId: id, snapshot, submissionId: snapshot.submissions[index].id,
			complete: async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }) }), { grade: 'recorded' });
		for (let index = 0; index < turn; index += 1) {
			await engine.submit(id, rightAnswers[index]);
			finish(await tutorAt(index + 1), 'Yes, that holds.');
			await grade(await settled(index), index);
		}
		const sent = await engine.submit(id, rightAnswers[turn]);
		const stream = await tutorAt(turn + 1);
		if (stop) {
			chunk(stream, { content: reply });
			await until(() => engine.snapshot(id), (state) => state.messages.at(-1).role === 'assistant');
			await new Promise((resolve) => { setTimeout(resolve, 300); });
			assert.equal(await engine.abort(id, sent), true);
		} else finish(stream, reply);
		if (rewrite) finish(await tutorAt(turn + 2), rewrite);
		const first_ = await settled(turn);
		assert.doesNotMatch(JSON.stringify(project(id, first_)), /The learner|noteCut/);
		if (!stop && !late) await grade(first_, turn);
		await engine.submit(id, rightAnswers[turn + 1]);
		finish(await tutorAt(turn + (rewrite ? 3 : 2)), 'Yes, that holds now.');
		const graded = grade(await settled(turn + 1), turn + 1);
		if (late) {
			await new Promise((resolve) => { setTimeout(resolve, 200); });
			await grade(first_, turn);
		}
		await graded;
		found = (await store.checks(id, [owner])).at(-1).seenHelp ?? false;
	}).then(() => found);
};

test('in the app, help the learner read beside the tutor\'s note counts, wherever the note stands', async () => {
	assert.equal(await seenHelpAfter(`Assessment: The learner got both parts.\n\n${lesson}`), true, 'teaching after a note');
	assert.equal(await seenHelpAfter(`${lesson} The learner should find the rest.`, { rewrite: 'Yes, that holds.' }), true, 'teaching in front of a note, on the screen while the reply ran');
	assert.equal(await seenHelpAfter('Think about what happens if the calls go past zero.\nThe learner should work out the rest.', { stop: true }), true, 'a clue read before Stop');
	assert.equal(await seenHelpAfter('`[]`', { stop: true }), true, 'a clue made of symbols, with no note');
	// Astra's third read: what stands beside a note only adds to what the finished reply shows, so a note can't undo help main counted.
	assert.equal(await seenHelpAfter(`Correct.\n\nThe learner got both parts.\n\n${folders}`, { turn: 1 }), true, 'teaching that counts only with the words code put under it');
	assert.equal(await seenHelpAfter(`Correct.\n\n\`\`\`text\nThe learner got both parts.\n\`\`\`\n\n${lesson}`), true, 'a lesson after a note in a code block');
	// Astra's fourth read: a late right grade clears help only when all that was read could be feedback on that answer.
	assert.equal(await seenHelpAfter(`Yes, the empty list returns zero because it contributes nothing to the sum.\n\nThe learner got both parts.\n\n${folders}`, { turn: 1, late: true }), true, 'teaching after a note, with the grade before it late');
});

test('in the app, the note itself is no help, also when the reply was stopped', async () => {
	assert.equal(await seenHelpAfter(`The learner got both parts. ${lesson}\n\nYes, that holds.`), false, 'a long note that never showed');
	assert.equal(await seenHelpAfter('The learner should work out the rest.', { stop: true }), false, 'a stopped reply that showed nothing');
	// Astra's second read of PR 725: the live reply stops at the first note, so nothing in front of a later one was read.
	assert.equal(await seenHelpAfter(`The learner got both parts.\n\n${lesson} The learner could use this clue.\n\nCorrect.`), false, 'teaching in front of a second note');
	assert.equal(await seenHelpAfter('The learner gave a partial answer.\n\nAssessment: The learner missed the consequence.', { stop: true }), false, 'a label in front of a second note');
	assert.equal(await seenHelpAfter('«ANSWER» The learner missed the consequence.', { stop: true }), false, 'a marker the learner never sees');
	// Astra's third read: the live reply holds back an unmarked answer or hint, so it never showed.
	assert.equal(await seenHelpAfter('The answer is to check n == 0 or the calls never end.\nThe learner should discover this independently.', { stop: true }), false, 'an answer held back, then Stop');
	assert.equal(await seenHelpAfter(`Hint: ${lesson} The learner should find the rest.`, { rewrite: 'Correct.' }), false, 'a hint held back, then rewritten');
	// Astra's fourth read.
	assert.equal(await seenHelpAfter(`The learner got both parts.\n\n${JSON.stringify({ assessment: lesson })}\n\nCorrect.`), false, 'an assessment as JSON that never showed');
	assert.equal(await seenHelpAfter('The\n\nlearner got both parts.\n\nCorrect.'), false, 'a note split over two paragraphs, and the chat still opens');
});

for (const [what, only] of [['', note], [' and a status line the learner never sees', `${note}\n\n_(Hint recorded.)_`]]) {
	test(`in the app, a reply that is only that note${what} is asked for once more, and the tutor never reads the note again`, () => inApp(async ({ engine, id, tutorAt, settled, asked }) => {
		await engine.submit(id, 'It checks if n is 0.');
		finish(await tutorAt(1), only);
		finishTool(await tutorAt(2), 'mark_reveal', { kind: 'hint' });
		finish(await tutorAt(3), pointer);
		assert.equal(learnerVisibleText(lastReply(await settled(0))), `${pointer}\n\n${first.question}`);
		await engine.submit(id, 'Without it, it runs for ever.');
		finish(await tutorAt(4), 'Yes, that holds now.');
		await settled(1);
		assert.doesNotMatch(asked(4), /calls never end|note to yourself/);
		assert.match(asked(4), /Try the part about what happens without it/);
	}));
}

// Astra's third read of PR 709: the retry for the note used up the one that asks for a missing mark, so the learner lost the second try.
test('in the app, an unmarked hint written after that retry is still sent back for its mark, and the question stays open', () => inApp(async ({ engine, id, tutorAt, settled }) => {
	await engine.submit(id, 'It checks if n is 0.');
	finish(await tutorAt(1), note);
	finish(await tutorAt(2), 'Hint: Trace one more call without the check. Try that part again.');
	finishTool(await tutorAt(3), 'mark_reveal', { kind: 'hint' });
	const state = await settled(0);
	assert.equal(state.submissions[0].step.repair, 'asked');
	assert.match(lastReply(state), /Trace one more call/);
	assert.ok(lastReply(state).endsWith(first.question));
}));

for (const [where, said] of [['before', `_(Hint recorded.)_\n\n${note}`], ['inside', 'The learner needs a hint without giving the answer. The missing idea is that the calls never end.']]) {
	test(`in the app, text the learner never sees ${where} the note does not let it through`, () => inApp(async ({ engine, id, tutorAt, settled, asked }) => {
		await engine.submit(id, 'It checks if n is 0.');
		finishTool(await tutorAt(1), 'mark_reveal', { kind: 'hint' });
		finish(await tutorAt(2), `${said}\n\n${pointer}`);
		assert.equal(learnerVisibleText(lastReply(await settled(0))), `${pointer}\n\n${first.question}`);
		await engine.submit(id, 'Without it, it runs for ever.');
		finish(await tutorAt(3), 'Yes, that holds now.');
		await settled(1);
		assert.doesNotMatch(asked(3), /calls never end/);
	}));
}

// Marked first, the pointer comes in a later round: the note before it must not make the whole reply look like a note.
test('in the app, a note before the mark goes, and the words after the mark stay with no second ask', () => inApp(async ({ engine, id, tutorAt, settled, asked }) => {
	await engine.submit(id, 'It checks if n is 0.');
	const round = await tutorAt(1);
	chunk(round, { content: note });
	finishTool(round, 'mark_reveal', { kind: 'hint' });
	finish(await tutorAt(2), pointer);
	assert.equal(lastReply(await settled(0)), `${pointer}\n\n${first.question}`);
	await engine.submit(id, 'Without it, it runs for ever.');
	finish(await tutorAt(3), 'Yes, that holds now.');
	await settled(1);
	assert.doesNotMatch(asked(3), /calls never end/);
}));

test('a reply is read for notes wherever the tutor holds an answer against a key, whatever the key says, and nowhere else', () => {
	const open = { question: 'What stops the calls?', keyIdeas: ['The base case.'] };
	assert.equal(holdsKey({ kind: 'room-next', roomTitle: 'R', open }), true);
	assert.equal(holdsKey({ kind: 'due-check', roomId: 'r', title: 'R', ...open }), true);
	// Astra's second read of PR 709: a key that names a learner turned the check off, and the note showed.
	assert.equal(holdsKey({ kind: 'room-next', roomTitle: 'R', open: { question: 'Explain reinforcement.', keyIdeas: ['It increases the learner\'s behavior.'] } }), true);
	for (const step of [undefined, { kind: 'room-over', roomTitle: 'R' }, { kind: 'room-help', roomTitle: 'R', open }, { kind: 'due-check', roomId: 'r', title: 'R' }]) assert.equal(holdsKey(step), false);
});

// Prod, 2026-12-27: the reply to a miss on the last question said "Try that part once more" and the tutor never marked it as a hint,
// so the room ended under those words.
test('in the app, a reply that asks for another try keeps the question open though the tutor marked nothing, on the last question too', () => inApp(async ({ engine, store, id, tutorAt, settled }) => {
	await engine.submit(id, 'It checks if n is 0.');
	finish(await tutorAt(1), 'Yes, that holds.');
	assert.ok(lastReply(await settled(0)).endsWith(second.question), 'a right answer still moves on');
	await engine.submit(id, 'A right answer.');
	finish(await tutorAt(2), 'Yes, that holds.');
	await settled(1);
	await engine.submit(id, 'The top folder, because the search starts there.');
	finish(await tutorAt(3), 'The search does start there. Look at where it can stop. Try that part once more.');
	const missed = await settled(2);
	assert.equal(lastReply(missed), `The search does start there. Look at where it can stop. Try that part once more.\n\n${third.question}`);
	assert.equal(roomOver(missed), undefined);
	assert.deepEqual(missed.messages.at(-1).data.reveal, [{ kind: 'hint' }], 'the learner sees it labelled as a hint');
	await engine.submit(id, 'An empty folder, or the file itself.');
	finish(await tutorAt(4), 'Yes, that holds now. Try that part once more.');
	const over = await settled(3);
	assert.equal(over.submissions[3].step.repair, 'used');
	assert.ok(lastReply(over).endsWith(roomDoneLine), 'there is no third try, whatever the reply says');
	// REVIEW.md: credit marked "on your own" after tutor help is always a fault.
	await judgeSubmission({ store, conversationId: id, snapshot: over, submissionId: over.submissions[3].id,
		complete: async () => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result: 'correct' }) });
	const repaired = (await store.checks(id, [owner])).find((check) => check.submissionId === over.submissions[3].id);
	assert.deepEqual([repaired.result, repaired.aided, repaired.item], ['correct', true, 2]);
}));

// Review of PR 713: "try the search again" about the program, not the learner, kept a question open that was answered right.
test('in the app, a right answer ends the room though its reply says that something tries again', () => inApp(async ({ engine, id, tutorAt, settled }) => {
	for (const [index, reply] of ['Yes, that holds.', 'Yes, that holds.', 'Yes, that holds. Without those two stops, the call would open the next folder and try the search again.'].entries()) {
		await engine.submit(id, 'A right answer.');
		finish(await tutorAt(index + 1), reply);
		await settled(index);
	}
	const over = await settled(2);
	assert.ok(lastReply(over).endsWith(roomDoneLine));
	assert.ok(roomOver(over));
}));

test('a chat stored before code read the invitation, which moved on, stays as the learner saw it', () => {
	const room = (open, next) => ({ kind: 'room-next', roomTitle: 'R', open, next, repair: 'offer' });
	const labels = (...steps) => {
		const snapshot = { submissions: steps.map((step, index) => ({ id: `${index}`, text: 'An answer.', outcome: 'completed', step })),
			messages: steps.map((_, index) => ({ role: 'assistant', submissionId: `${index}`, text: 'Try that part once more.' })) };
		labelGivenHelp(snapshot);
		return snapshot.messages.map((message) => message.data?.reveal?.[0].kind);
	};
	assert.deepEqual(labels(room(third), { kind: 'room-over', roomTitle: 'R' }), [undefined, undefined]);
	assert.deepEqual(labels(room(first, second), room(second, third)), [undefined, 'hint'], 'only the open one is asked again');
	assert.deepEqual(labels(room(first, second), { ...room(first, second), repair: 'used' }, room(second, third)), ['hint', undefined, 'hint'], 'a repair that was used keeps its label');
});
