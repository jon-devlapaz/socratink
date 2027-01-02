import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { mock } from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { explainQuestion, roomDoneLine } from '../src/learning/learner-text.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { shortPrompt } from '../src/learning/short-tutor.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, until } from './durable-engine-fixture.mjs';
import { pageGoal, pageLine, pageMap, pageText } from './page-room-fixture.mjs';
import { helpFor } from './saved-chats-fixture.mjs';

// Jon, 2026-12-29: library rooms get the short tutor on Opus 5.6 (experiments/2026-12-29-short-tutor.md). It goes by the app's mark, so the mark
// must exist before the reply, and code must do what the other tutor's tools did: keep a question open, and record help.
const owner = 'learner-library';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const roomId = curated.map.rooms[3].id;
const [first, second, third, later] = curated.checks.get(roomId).map((check) => check.prompt);
const graded = (result) => JSON.stringify({ roomId, kind: 'recall', unprompted: true, aided: false, result });

/** One visit to a library room on a real engine. `grade` and `tutor` say what each model answers: words, or a function of the open response. */
async function visit(play, { mode = 'study', due = false, options: { wrapStore = (store) => store, ...options } = {} } = {}) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-library-tutor-'));
	const id = `${owner}:room`;
	const asked = { room: [], grader: [], tutor: [] };
	const says = { room: 'A reply.', grader: graded('correct'), tutor: 'A reply of the other tutor.' };
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const part of request) body += part;
		const job = request.url.split('/')[1];
		asked[job].push(JSON.parse(body));
		const said = says[job];
		if (said === undefined) { response.writeHead(500); response.end('{}'); return; }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		if (typeof said === 'function') said(response); else finish(response, said);
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const work = [];
	const reports = [];
	const store = createSqliteSkillMapStore(join(directory, 'maps.sqlite'));
	const lab = createSqliteRoomLabStore(join(directory, 'lab.sqlite'));
	const engineOptions = { target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: wrapStore(store), roomLab: lab, curatedMaps: true, roomTutor: true,
		report: (category) => { reports.push(category); },
		keepAlive: (promise) => { work.push(promise); },
		resolveModel: async (_id, _selection, role) => ({ provider: 'jon-local', modelId: role ?? 'tutor', apiKey: 'none', contextWindow: 128_000, maxTokens: 4096,
			baseUrl: `http://127.0.0.1:${server.address().port}/${role ?? 'tutor'}/v1` }), ...options };
	let engine;
	try {
		await store.saveMap(home, curated.map);
		if (due) {
			const at = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000);
			await store.linkMap(`${owner}:earlier`, home, roomId, at);
			await store.recordCheck(`${owner}:earlier`, { roomId, kind: 'recall', result: 'correct', unprompted: true, aided: false, response: 'free', submissionId: 'earlier', callId: 'earlier', turn: 0, at: at.toISOString() });
		}
		await store.linkMap(id, home, roomId, new Date(), mode);
		engine = await openEngine(engineOptions);
		const settle = async () => { for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); } };
		const ended = async (submissionId) => {
			const state = await until(() => engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === submissionId)?.outcome);
			await settle();
			const submission = state.submissions.find((entry) => entry.id === submissionId);
			return { ...submission, text: state.messages.find((message) => message.role === 'assistant' && message.submissionId === submissionId)?.text ?? '', state };
		};
		const send = (text) => engine.submit(id, text);
		await play({ id, lab, reports, asked, says, store, send, ended, settle, say: async (text) => ended(await send(text)),
			get engine() { return engine; },
			async restart(extra = {}) { await engine.close(); engine = await openEngine({ ...engineOptions, ...extra }); },
			facts: () => asked.room.at(-1).messages[0].content, checks: async () => (await store.checks(id, [owner])).filter((check) => check.kind !== 'placement') });
	} finally {
		await engine?.close(); await store.close(); await lab.close(); server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true });
	}
}

test('an answer in a library room is marked first, then answered in one plain call on the room\'s own model', () => visit(async ({ say, asked, facts, checks }) => {
	const reply = await say('It keeps calling itself and never stops.');
	assert.deepEqual([asked.grader.length, asked.room.length, asked.tutor.length], [1, 1, 0]);
	const [request] = asked.room;
	assert.ok(facts().startsWith(shortPrompt));
	assert.match(facts(), /marked: right\.\nThe question is closed\. Under your reply the app shows the next one/u);
	assert.equal(request.tools, undefined);
	assert.deepEqual(request.messages.map(({ role }) => role), ['system', 'user']);
	assert.equal(reply.text, `A reply.\n\n${second}`);
	const [check] = await checks();
	assert.deepEqual([check.result, check.aided, check.seenHelp], ['correct', false, false]);
}));

test('a first half right answer keeps its question open once; the second try closes it, stored with help', () => visit(async ({ say, says, facts, checks, asked }) => {
	says.grader = graded('partial');
	const half = await say('It never gets to 0.');
	assert.equal(half.text, `A reply.\n\n${first}`);
	assert.match(facts(), /marked: half right\.\nThe question is still open\./u);
	const again = await say('It never gets to 0, so it goes on.');
	assert.equal(again.text, `A reply.\n\n${second}`);
	assert.match(facts(), /marked: half right\.\nThe question is closed\./u);
	assert.equal(asked.room.at(-1).messages[1].content,
		`The chat so far:\n\nLearner: It never gets to 0.\n\nYou: A reply.\n\n${first}\n\nTheir new message:\n\nIt never gets to 0, so it goes on.`);
	assert.deepEqual((await checks()).map(({ result, seenHelp }) => [result, seenHelp]), [['partial', false], ['partial', true]]);
	await say('The third answer.');
	assert.match(facts(), new RegExp(`The room opened on this question: "${first.slice(0, 20).replace(/[.*+?^${}()|[\]\\]/gu, '\\$&')}`, 'u'));
}));

test('a wrong answer closes its question, whatever the reply says, and the reply counts as help', () => visit(async ({ say, says, checks }) => {
	says.grader = graded('wrong');
	says.room = 'Not yet. Try once more and think about the stack.';
	const wrong = await say('It returns 0.');
	assert.equal(wrong.text, `${says.room}\n\n${second}`, 'words of the tutor never reopen a question');
	assert.deepEqual(wrong.state.messages.at(-1).data.reveal, [{ kind: 'full_answer' }]);
	says.grader = graded('correct');
	await say('A right answer.');
	assert.equal((await checks()).at(-1).seenHelp, true);
}));

test('the grader is asked once for an answer, and the record is the mark that the tutor was told', () => visit(async ({ say, says, asked, checks }) => {
	let turn = 0;
	says.grader = (response) => finish(response, graded(turn++ ? 'wrong' : 'correct'));
	await say('An answer.');
	assert.equal(asked.grader.length, 1);
	assert.equal((await checks())[0].result, 'correct');
}));

/** What Astra's read of PR 760 found: a request that the grader had not looked at yet got the full answer, and used the question up. */
test('with no mark in time there is no reply: nothing is told or stored, the question stays open, and the late mark counts for nothing', async () => {
	for (const setup of [{}, { mode: 'practice' }, { mode: 'due', due: true }]) for (const late of [graded('correct'), '{"skip":true}']) await visit(async ({ send, say, ended, says, asked, checks, settle, reports }) => {
		const before = await checks();
		let waiting;
		says.grader = (response) => { waiting = response; };
		const sent = await send('Can I see my page because I forgot the wording?');
		const stopped = await ended(sent);
		assert.equal(stopped.outcome, 'failed');
		assert.equal(asked.room.length, 0, 'the tutor is not asked');
		assert.equal(asked.grader.length, 1, 'one wait, not two');
		assert.ok(!stopped.text);
		assert.ok(reports.includes('room_mark_failed'));
		finish(waiting, late);
		await settle();
		assert.deepEqual(await checks(), before);
		says.grader = graded('partial');
		const next = await say('An answer.');
		assert.equal(setup.due ? next.step.question : next.step.open.question, setup.due ? later : first, 'the same question');
		assert.equal(next.mark.result, 'partial');
		await settle();
		assert.deepEqual((await checks()).slice(before.length).map(({ result, seenHelp, submissionId }) => [result, seenHelp, submissionId.endsWith(next.id)]), setup.mode === 'practice' ? [] : [['partial', false, true]]);
	}, { ...setup, options: { markMs: 50 } });
});

test('a grader that fails, or writes nothing that can be read, gives no reply either, and the same words sent again are marked', async () => {
	for (const broken of [undefined, 'It looks right to me.']) await visit(async ({ say, says, asked, checks, reports }) => {
		says.grader = broken;
		assert.equal((await say('An answer.')).outcome, 'failed');
		assert.equal(asked.room.length, 0);
		assert.deepEqual(await checks(), []);
		assert.ok(reports.includes('room_mark_failed'));
		says.grader = graded('correct');
		assert.equal((await say('An answer.')).text, `A reply.\n\n${second}`);
		assert.deepEqual((await checks()).map(({ result }) => result), ['correct']);
	});
});

test('"I don\'t know" waits for no grader before the reply, and is explained', () => visit(async ({ send, ended, says, asked, facts }) => {
	says.room = (response) => { assert.equal(asked.grader.length, 0); finish(response, 'A reply.'); };
	const reply = await ended(await send("I don't know"));
	assert.match(facts(), /They did not try it\.\nThe question is closed\./u);
	assert.equal(reply.text, `A reply.\n\n${second}`);
}));

test('a hint leaves the question open and unmarked, and the answer after it is stored with help', () => visit(async ({ say, asked, facts, checks }) => {
	const hint = await say('Can I get a hint?');
	assert.equal(asked.grader.length, 0);
	assert.match(facts(), /have not answered it yet\.\nThe question is still open\./u);
	assert.equal(hint.text, `A reply.\n\n${first}`);
	assert.deepEqual(hint.state.messages.at(-1).data.reveal, [{ kind: 'hint' }]);
	await say('It never stops.');
	assert.deepEqual((await checks()).map(({ result, aided, seenHelp }) => [result, aided, seenHelp]), [['correct', true, true]]);
}));

test('a message that the grader finds answers nothing leaves the question open, as help does', async () => {
	for (const setup of [{}, { mode: 'due', due: true }]) await visit(async ({ say, says, facts, checks }) => {
		says.grader = '{"skip": true}';
		const side = await say('My cat sat on the keyboard while I was reading this.');
		assert.match(facts(), /have not answered it yet/u);
		assert.ok(side.text.endsWith(setup.due ? later : first));
		assert.deepEqual(await checks(), []);
		says.grader = graded('correct');
		await say('It never stops.');
		assert.deepEqual((await checks()).map(({ result, seenHelp }) => [result, seenHelp]), [['correct', true]]);
	}, setup);
});

test('asking what a word means leaves the question open and stores nothing, also when it opens on "I don\'t know"', async () => {
	for (const text of ['I don’t know what ‘stack’ means. Please rephrase.', 'I don’t know what you mean by stack here, can you say that simpler?'])
		for (const setup of [{}, { mode: 'due', due: true }]) await visit(async ({ say, says, facts, checks }) => {
			says.grader = '{"skip": true}';
			const reply = await say(text);
			assert.match(facts(), /have not answered it yet/u);
			assert.ok(reply.text.endsWith(setup.due ? later : first));
			assert.deepEqual(await checks(), []);
		}, setup);
});

test('a later check has one answer: it is marked, explained and stored as the learner\'s own, and the check ends', () => visit(async ({ say, says, facts, checks, asked }) => {
	says.grader = graded('partial');
	const reply = await say('An answer from memory.');
	assert.match(facts(), new RegExp('marked: half right\\.\nThe question is closed, and it was the last one for today', 'u'));
	assert.equal(reply.text, `A reply.\n\n${roomDoneLine}`);
	assert.deepEqual((await checks()).map(({ result, later: count, seenHelp }) => [result, count, seenHelp]), [['partial', 0, false]]);
	await say('Thanks, why is that?');
	assert.match(facts(), /questions are done for today/u);
	assert.equal(asked.grader.length, 1);
}, { mode: 'due', due: true }));

test('practice is marked for the tutor and stores nothing', () => visit(async ({ say, says, facts, checks, asked }) => {
	says.grader = graded('partial');
	const reply = await say('An answer.');
	assert.match(facts(), /marked: half right\.\nThe question is closed/u);
	assert.ok(!reply.text.endsWith(reply.step.question), 'practice gives no second try');
	assert.deepEqual([asked.grader.length, await checks()], [1, []]);
	await say('Another answer.');
	assert.equal(asked.grader.length, 2);
}, { mode: 'practice' }));

test('the room goes on to its last question and ends', () => visit(async ({ say, says }) => {
	await say('One.');
	const two = await say('Two.');
	assert.ok(two.text.endsWith(third));
	says.grader = graded('wrong');
	assert.ok((await say('Three.')).text.endsWith(roomDoneLine));
	assert.ok((await say('ok thanks')).text.startsWith('A reply.'));
}));

test('Cancel while the answer is being marked, or while the reply runs, stores nothing and leaves the question open', async () => {
	for (const stage of ['grader', 'room']) await visit(async ({ id, send, ended, says, asked, checks, engine, say, facts }) => {
		const was = says[stage];
		says[stage] = (response) => { if (stage === 'room') chunk(response, { content: 'Half a ' }); };
		const sent = await send('An answer.');
		await until(() => asked[stage].length, (count) => count === 1);
		if (stage === 'room') await until(() => engine.snapshot(id), ({ messages }) => messages.at(-1).text.includes('Half a'));
		assert.equal(await engine.abort(id, sent), true);
		assert.equal((await ended(sent)).outcome, 'aborted');
		assert.deepEqual(await checks(), [], stage);
		says[stage] = was;
		const again = await say('An answer.');
		assert.equal(again.text, `A reply.\n\n${second}`);
		assert.doesNotMatch(asked.room.at(-1).messages[1].content, /Half a/u);
		assert.ok(facts());
		// Words they read before they stopped it are help. A stop before any word is not.
		assert.deepEqual((await checks()).map(({ result, seenHelp }) => [result, seenHelp]), [['correct', stage === 'room']]);
	});
});

test('a server that stops after the mark hands it to the next one: the grader is not asked again and the tutor is told the same', () => visit(async (room) => {
	const { id, send, says, asked, facts, checks, restart, settle } = room;
	says.grader = graded('partial');
	says.room = () => {};
	const sent = await send('An answer.');
	await until(() => asked.room.length, (count) => count === 1);
	says.grader = graded('correct');
	says.room = 'A reply.';
	await restart();
	await until(() => room.engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome === 'completed');
	await settle();
	assert.equal(asked.grader.length, 1);
	assert.match(facts(), /marked: half right/u);
	assert.equal((await checks())[0].result, 'partial');
}));

test('a grade lost after the reply is stored with the next message, from the mark the tutor told; only reading the chat stores nothing', async () => {
	let lose = true;
	await visit(async (room) => {
		const { id, say, says, asked, checks, restart, settle } = room;
		await say('An answer.');
		lose = false;
		says.grader = graded('wrong');
		for (const start of [async () => {}, restart]) {
			await start();
			await room.engine.snapshot(id);
			await settle();
			assert.deepEqual(await checks(), [], 'reading is no time to work out what help came before');
		}
		await say('Another answer.');
		assert.deepEqual((await checks()).map(({ result }) => result), ['correct', 'wrong']);
		assert.equal(asked.grader.length, 2);
	}, { options: { wrapStore: (store) => ({ ...store, recordCheck: async (...given) => { if (lose) throw new Error('The server stopped.'); return store.recordCheck(...given); } }) } });
});

test('a try with "I don\'t know" in it is marked as the answer it is', () => visit(async ({ say, facts, asked }) => {
	await say('I don\'t know, maybe it stops at zero?');
	assert.equal(asked.grader.length, 1);
	assert.match(facts(), /marked: right/u);
}));

test('a longer "I don\'t know" is explained and never called wrong, and the record says the same', async () => {
	for (const text of ["I don't know, I've never studied this", "I don't know. I have never read any Mill, sorry", 'no idea, just tell me', 'Please tell me the full answer.'])
		for (const [grade, stored] of [[graded('wrong'), [['wrong', true]]], ['{"skip": true}', []]]) await visit(async ({ say, says, facts, checks }) => {
		says.grader = grade;
		const reply = await say(text);
		assert.match(facts(), /They did not try it\.\nThe question is closed/u);
		assert.ok(reply.text.endsWith(second));
		assert.deepEqual((await checks()).map(({ result, dontKnow }) => [result, dontKnow]), stored);
	});
});

test('a guess beside "I don\'t know" or "just tell me" is a try, to the tutor, to the record and for the second try', async () => {
	for (const text of ['It never reaches zero since n keeps increasing. Just tell me.', "I don't know, maybe it runs out of disk space?",
		'I don’t know, is it stack overflow?', "I don't know, a stack overflow?", "I don't know, it runs out of memory", 'it loops, just tell me']) {
		for (const [result, says_] of [['correct', 'right'], ['partial', 'half right'], ['wrong', 'not right']]) await visit(async ({ say, says, facts, checks }) => {
			await say('One.');
			says.grader = graded(result);
			const reply = await say(text);
			assert.ok(facts().includes(`Their answer is marked: ${says_}.`), `${text} ${result}`);
			assert.ok(reply.text.endsWith(result === 'partial' ? second : third), `${text} ${result}`);
			const { result: stored, dontKnow } = (await checks()).at(-1);
			assert.deepEqual([stored, dontKnow], [result, undefined]);
		});
	}
});

test('any reply that leaves the question open is a hint, a request for the map included', () => visit(async ({ say, says, lab, store, engine }) => {
	says.room = 'Tap Map.';
	const { state } = await say('show my map');
	assert.deepEqual(state.messages.at(-1).data?.reveal?.map(({ kind }) => kind), ['hint']);
	assert.equal((await helpFor({ store, roomLab: lab, readChat: engine.readChat, chats: [`${owner}:room`] }, home, roomId)).length, 1);
}));

test('a visit keeps the tutor it opened with, and switching the short tutor off takes effect on the next message', () => visit(async ({ say, asked, restart }) => {
	await restart({ roomTutor: false });
	await say('An answer.');
	assert.deepEqual([asked.tutor.length > 0, asked.room.length], [true, 0]);
	assert.ok(asked.tutor[0].tools.length > 0);
	await restart();
	await say('Another answer.');
	assert.equal(asked.room.length, 0, 'a visit begun with the other tutor ends with it');
}));

test('switched off in the middle of a visit, the next message goes to the other tutor on the same question', () => visit(async ({ say, says, asked, restart }) => {
	says.grader = graded('partial');
	await say('An answer.');
	await restart({ roomTutor: false });
	const next = await say('A second try.');
	assert.equal(asked.room.length, 1);
	assert.equal(next.step.repair, 'used');
	assert.ok(next.text.endsWith(second));
}));

test('no other chat gets the short tutor: a first chat, and a typed topic', async () => {
	for (const text of ['Help me learn about glaciers', 'recursion']) await visit(async ({ engine, asked, settle }) => {
		const id = `${owner}:other`;
		const sent = await engine.submit(id, text);
		await until(() => engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome);
		await settle();
		assert.ok(asked.tutor.length > 0);
		assert.equal(asked.room.length, 0);
	});
});

test('a room of a drafted map keeps the other tutor', () => visit(async ({ engine, asked, store, settle }) => {
	const from = `${owner}:source`;
	await store.saveMap(from, { ...curated.map, goal: 'Follow my own recursive code' });
	const id = `${owner}:own`;
	await store.linkMap(id, from, curated.map.rooms[0].id, new Date(), 'study');
	const sent = await engine.submit(id, 'An answer.');
	await until(() => engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome);
	await settle();
	assert.ok(asked.tutor.length > 0);
	assert.equal(asked.room.length, 0);
}));

// Jon, 2026-12-29: "Yes, build it and test it", rooms from his own page on the library's tutor (experiments/2026-12-29-page-tutor.md). Before, the tutor
// worked out a verdict of its own there, so it could say "that holds" to an answer the map called partly there.
const pageChat = `${owner}:page`;
const pageGrade = (result) => JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result });
const answer = 'Water goes to the saltier side, and that is inside the cell.';

/** The chat of a page goal, whose reply asked its explain question. `say` goes on in it; `open` starts a visit to its room from Home. */
function ownPage(play, options) {
	return visit(async (room) => {
		const { store, asked, says, settle } = room;
		const sayIn = async (id, text, ...page) => {
			const sent = await room.engine.submit(id, text, undefined, undefined, undefined, undefined, undefined, ...page);
			const state = await until(() => room.engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome);
			await settle();
			return { ...state.submissions.find((entry) => entry.id === sent), text: state.messages.find((message) => message.role === 'assistant' && message.submissionId === sent)?.text ?? '' };
		};
		const say = (text) => sayIn(pageChat, text);
		says.grader = pageGrade('partial');
		says.tutor = 'What do you think happens?';
		const tutorBefore = asked.tutor.length;
		const goal = await sayIn(pageChat, pageGoal, { id: 'p', name: 'Osmosis.txt', text: pageText }, pageLine);
		const sentTo = () => ({ facts: asked.room.at(-1).messages[0].content, message: asked.room.at(-1).messages[1].content });
		// Jon, 2027-01-01, "Ask at once": the reply to the goal itself ends on the explain question, and this tutor writes it.
		assert.equal(asked.grader.length, 0, 'the goal is no answer');
		assert.ok(goal.text.endsWith(`\n\n${explainQuestion(pageGoal)}`), goal.text);
		if (options?.roomTutor !== false) {
			assert.equal(asked.tutor.length, tutorBefore, 'the other tutor is not asked');
			assert.equal(asked.room.length, 1);
			assert.match(sentTo().facts, /Under your reply the app asks them to explain their goal[^]*do not answer it, teach it or hint at it/);
			assert.equal(sentTo().facts.includes(pageLine), false, 'the key waits for the answer');
			assert.ok(sentTo().message.includes(pageText), 'it has the page');
		}
		const open = async (name, mode, at = new Date()) => {
			const map = await store.latestMap(pageChat, [owner]);
			await store.saveMap(pageChat, { ...map, version: map.version + 1, kept: new Date().toISOString() });
			await store.linkMap(`${owner}:${name}`, pageChat, 'page-1', at, mode);
			return (text) => sayIn(`${owner}:${name}`, text);
		};
		await play({ ...room, get engine() { return room.engine; }, say, sentTo, open, results: async () => (await store.mapChecks(pageChat, [owner])).map(({ result, seenHelp }) => [result, seenHelp]) });
	}, { options: { pageRooms: true, ...options } });
}

test('the answer to a page goal\'s question is marked first, and the tutor and the record go by that one mark', () => ownPage(async ({ say, sentTo, asked, results }) => {
	const before = asked.tutor.length;
	const reply = await say(answer);
	assert.equal(asked.tutor.length, before, 'the other tutor is not asked');
	assert.match(sentTo().facts, /marked: half right\.$/m);
	assert.doesNotMatch(sentTo().facts, /A full answer/, 'one line of a page is not a full answer');
	assert.ok(sentTo().facts.includes(pageGoal) && sentTo().facts.includes(pageLine), 'it has the goal and the page line');
	assert.ok(sentTo().message.includes(pageText) && sentTo().message.includes(pageGoal), 'it has the page and the chat so far');
	assert.ok(reply.text.endsWith(roomDoneLine));
	assert.deepEqual(await results(), [['partial', true]]);
	assert.equal(asked.grader.length, 1);
}));

test('help on a page goal\'s question leaves it open, and talk after it goes on with the same tutor', () => ownPage(async ({ say, sentTo, asked, results }) => {
	await say('Can I get a hint?');
	assert.match(sentTo().facts, /They have not answered it yet\.[^]*still open/);
	assert.deepEqual(await results(), []);
	await say(answer);
	await say('So why does a pickle shrink?');
	assert.match(sentTo().facts, /done for today[^]*only if they pressed “Keep this on my map”/);
	assert.equal(asked.room.length, 4);
	assert.equal((await results()).length, 1);
}));

test('a guess beside "I don\'t know" on a page goal is a try, and a plain "I don\'t know" waits for no grader', async () => {
	await ownPage(async ({ say, sentTo, asked }) => {
		await say('I don\'t know, maybe the salt pulls it in?');
		assert.match(sentTo().facts, /marked: half right/);
		assert.equal(asked.grader.length, 1);
	});
	await ownPage(async ({ say, says, sentTo, asked, results }) => {
		says.room = (response) => { assert.equal(asked.grader.length, 0, 'the tutor is asked before any grader'); finish(response, 'A reply.'); };
		await say('I don\'t know');
		assert.match(sentTo().facts, /did not try it/);
		assert.deepEqual((await results()).map(([result]) => result), ['wrong']);
		assert.equal(asked.room.length, 2);
	});
});

test('a later check of a page room has the same tutor, which reads the first chat only once the check is answered', () => ownPage(async ({ say, says, sentTo, open }) => {
	says.room = 'The salt side draws it in.';
	await say(answer);
	const visitRoom = await open('due', 'due');
	mock.timers.enable({ apis: ['Date'], now: Date.now() + 3 * 86_400_000 });
	try {
		await visitRoom('Can I get a hint?');
		assert.ok(!sentTo().message.includes(answer) && !sentTo().message.includes('first chat'), 'nothing of the first chat goes along while the question is open');
		says.grader = pageGrade('correct');
		await visitRoom('It follows the salt, so into the cell.');
		assert.match(sentTo().facts, /marked: right/);
		assert.ok(sentTo().message.includes(answer) && sentTo().message.includes('The salt side draws it in.'), 'then it knows what they said before');
	} finally { mock.timers.reset(); }
}));

test('practice in a page room is marked for the tutor and stores nothing', () => ownPage(async ({ say, says, sentTo, open, results }) => {
	await say(answer);
	says.grader = pageGrade('correct');
	const practise = await open('practice', 'practice');
	await practise('It follows the salt, so into the cell.');
	assert.match(sentTo().facts, /marked: right/);
	assert.equal((await results()).length, 1);
}));

test('a request that only the grader can tell from a try leaves a page visit\'s question open, and nothing of the first chat goes along', async () => {
	for (const mode of ['due', 'practice']) await ownPage(async ({ say, says, sentTo, open, results }) => {
		await say(answer);
		const inVisit = await open(mode, mode);
		if (mode === 'due') mock.timers.enable({ apis: ['Date'], now: Date.now() + 3 * 86_400_000 });
		try {
			says.grader = '{"skip":true}';
			const asked = await inVisit('Can I see my page because I forgot the wording?');
			assert.match(sentTo().facts, /They have not answered it yet\.[^]*still open/);
			assert.ok(!sentTo().message.includes(answer));
			assert.ok(asked.text.includes(pageGoal), 'the question is asked again');
			assert.equal((await results()).length, 1);
		} finally { mock.timers.reset(); }
	});
});

test('a right answer to a page goal that ends on a question of its own is marked, and the tutor is told only the mark', () => ownPage(async ({ say, says, sentTo, results }) => {
	says.grader = pageGrade('correct').replace('}', ',"slip":"Says osmosis was found in 1650."}');
	await say('Water goes to the saltier side, inside the cell. How would you even stop that, and who was it that found it in 1650?');
	assert.match(sentTo().facts, /marked: right\.\n/);
	assert.deepEqual((await results()).map(([result]) => result), ['correct']);
}));

test('a page goal answered in another chat first is still marked and replied to here, and stores nothing more', () => ownPage(async ({ say, says, sentTo, open, results }) => {
	const elsewhere = await open('study', 'study');
	await elsewhere(answer);
	assert.equal((await results()).length, 1);
	says.grader = pageGrade('correct');
	assert.equal((await say('It follows the salt, so into the cell.')).outcome, 'completed');
	assert.match(sentTo().facts, /marked: right/);
	assert.equal((await results()).length, 1);
}));

test('with no mark in time a page visit gives no reply either: nothing is told or stored, and the question takes the next answer', async () => {
	for (const mode of [undefined, 'due', 'practice']) for (const late of [pageGrade('correct'), '{"skip":true}']) await ownPage(async ({ say, says, asked, open, results, settle }) => {
		if (mode) await say(answer);
		const answerIn = mode ? await open(mode, mode) : say;
		if (mode === 'due') mock.timers.enable({ apis: ['Date'], now: Date.now() + 3 * 86_400_000 });
		try {
			const before = await results(), replies = asked.room.length, others = asked.tutor.length;
			let waiting;
			says.grader = (response) => { waiting = response; };
			const stopped = await answerIn('Can I see my page because I forgot the wording?');
			assert.equal(stopped.outcome, 'failed');
			assert.ok(!stopped.text);
			assert.deepEqual([asked.room.length, asked.tutor.length], [replies, others], 'no tutor is asked');
			finish(waiting, late);
			await settle();
			assert.deepEqual(await results(), before);
			says.grader = pageGrade('correct');
			assert.equal((await answerIn('It follows the salt, so into the cell.')).outcome, 'completed');
			assert.deepEqual((await results()).slice(before.length).map(([result]) => result), mode === 'practice' ? [] : ['correct']);
		} finally { mock.timers.reset(); }
	}, { markMs: 50 });
});

test('a page goal keeps the other tutor when the short one is off', () => ownPage(async ({ say, asked }) => {
	await say(answer);
	assert.equal(asked.room.length, 0);
}, { roomTutor: false }));

test('a failed lookup of the room leaves the visit to the other tutor, and says so in the log', () => {
	// Only the read that picks the tutor fails: when the reads before it fail, the message itself is refused.
	let opened = 0;
	return visit(async ({ say, asked, reports }) => {
		await say('An answer.');
		assert.equal(asked.room.length, 0);
		assert.ok(asked.tutor.length > 0 && reports.includes('room_tutor_lookup_failed'));
	}, { options: { wrapStore: (store) => new Proxy(store, { get: (target, name) => name !== 'linkedRoom' ? Reflect.get(target, name)
		: async (...args) => { if (new Error().stack.includes('opensWrittenRoom') && !opened++) throw new Error('down'); return target.linkedRoom(...args); } }) } });
});

test('the mark never reaches the browser', () => visit(async ({ id, say, engine }) => {
	await say('An answer.');
	assert.doesNotMatch(JSON.stringify(project(id, await engine.snapshot(id))), /"result"|unprompted|wait_ms/u);
}));
