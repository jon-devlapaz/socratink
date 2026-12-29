import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { laterHelpLine, roomDoneLine } from '../src/learning/learner-text.ts';
import { helpOf } from '../src/learning/help.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { shortPrompt } from '../src/learning/short-tutor.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { project } from '../src/server/durable/browser-projection.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, until } from './durable-engine-fixture.mjs';
import { pageMap } from './page-room-fixture.mjs';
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
	assert.deepEqual((await checks()).map(({ result, aided }) => [result, aided]), [['partial', false], ['partial', true]]);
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

test('with no mark in time the tutor gives no verdict, the room moves on, and the late mark is still stored without a second call', async () => {
	await visit(async ({ send, ended, says, asked, facts, checks }) => {
		let late;
		says.grader = (response) => { late = response; };
		const sent = await send('An answer.');
		await until(() => asked.room.length, (count) => count === 1);
		assert.match(facts(), /has no mark yet\. Do not say or hint whether it is right/u);
		assert.doesNotMatch(facts(), /marked:/u);
		finish(late, graded('partial'));
		const reply = await ended(sent);
		assert.equal(reply.text, `A reply.\n\n${second}`);
		assert.equal(asked.grader.length, 1);
		assert.equal((await checks())[0].result, 'partial');
	}, { options: { markMs: 50 } });
});

test('a grader that fails gives no verdict either, and the answer is graded after the reply when it works again', () => visit(async ({ say, says, facts, checks, reports }) => {
	says.grader = undefined;
	says.room = (response) => { says.grader = graded('correct'); finish(response, 'A reply.'); };
	await say('An answer.');
	assert.match(facts(), /has no mark yet/u);
	assert.equal((await checks())[0].result, 'correct');
	assert.deepEqual(reports, ['room_mark_failed']);
}));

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

test('a mark still on its way when the next answer comes is waited for, and the grader is not asked again about the same words', () => visit(async ({ id, send, says, asked, checks, engine, settle }) => {
	let late;
	says.grader = (response) => { if (late) finish(response, graded('wrong')); else late = response; };
	const done = async (text) => {
		const sent = await send(text);
		await until(() => engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome);
	};
	await done('An answer.');
	await done('Another answer.');
	finish(late, graded('correct'));
	await settle();
	assert.deepEqual((await checks()).map(({ result }) => result), ['correct', 'wrong']);
	assert.equal(asked.grader.length, 2);
}, { options: { markMs: 50 } }));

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

test('asking for the map before an answer in the same visit takes no credit from it, unless the reply says more', async (t) => {
	for (const due of [false, true]) for (const [reply, helped] of [['Tap Map.', false], ['Tap Map. It never gets to an end.', true]]) await t.test(`${due ? 'later check' : 'study'}: ${reply}`, () => visit(async ({ say, says, checks }) => {
		says.room = reply;
		assert.equal((await say('show my map')).text.includes(laterHelpLine), due && helped);
		says.room = 'A reply.';
		await say('An answer of my own.');
		assert.equal(helpOf((await checks()).at(-1)) !== 'own', helped);
	}, { due, ...(due && { mode: 'due' }) }));
});

test('asking for the map is no help unless the reply teaches', async () => {
	for (const [reply, help] of [['Tap Map.', undefined], [`${'The function calls itself again and never gets to an end. '.repeat(8)}`, true]]) await visit(async ({ say, says, lab, store, engine }) => {
		says.room = reply;
		const { state } = await say('show my map');
		assert.equal(state.messages.at(-1).data?.reveal, undefined);
		assert.equal((await helpFor({ store, roomLab: lab, readChat: engine.readChat, chats: [`${owner}:room`] }, home, roomId)).length, help ? 1 : 0);
	});
});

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

test('a room from the learner\'s own page and a room of a drafted map keep the other tutor', async () => {
	const drafted = { ...curated.map, goal: 'Follow my own recursive code' };
	for (const map of [pageMap(), drafted]) await visit(async ({ engine, asked, store, settle }) => {
		const from = `${owner}:source`;
		await store.saveMap(from, map);
		const id = `${owner}:own`;
		await store.linkMap(id, from, map.rooms[0].id, new Date(), 'study');
		const sent = await engine.submit(id, 'An answer.');
		await until(() => engine.snapshot(id), ({ submissions }) => submissions.find((entry) => entry.id === sent)?.outcome);
		await settle();
		assert.ok(asked.tutor.length > 0);
		assert.equal(asked.room.length, 0);
	});
});

test('a failed lookup of the room leaves the visit to the other tutor, and says so in the log', () => {
	// Only the read that picks the tutor fails: when the reads before it fail, the message itself is refused.
	let opened = 0;
	return visit(async ({ say, asked, reports }) => {
		await say('An answer.');
		assert.equal(asked.room.length, 0);
		assert.ok(asked.tutor.length > 0 && reports.includes('room_tutor_lookup_failed'));
	}, { options: { wrapStore: (store) => new Proxy(store, { get: (target, name) => name !== 'linkedRoom' ? Reflect.get(target, name)
		: async (...args) => { if (new Error().stack.includes('opensLibraryRoom') && !opened++) throw new Error('down'); return target.linkedRoom(...args); } }) } });
});

test('the mark never reaches the browser', () => visit(async ({ id, say, engine }) => {
	await say('An answer.');
	assert.doesNotMatch(JSON.stringify(project(id, await engine.snapshot(id))), /"result"|unprompted|wait_ms/u);
}));
