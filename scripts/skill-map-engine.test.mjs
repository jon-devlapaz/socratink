import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { openEngine } from '../src/server/durable/engine.ts';
import { DatabaseSync } from 'node:sqlite';
import { drawMap } from '../src/learning/skill-map.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { createSqliteTraceStore, traceRow } from '../src/server/trace-store.ts';

const id = 'learner-engine:one';
const owners = ['learner-engine'];
const mapReply = JSON.stringify({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
});

const tutorMap = 'Here is where you stand.\n\n```text\nbase case   [####......]  2/5\ncall stack  [##........]  1/5\n```';

/** Tutor replies still to fail, whole (the provider answers 500), for tests of a reply that fails after its message was taken. */
let failingTutorReplies = 0;
/** When set, the next tutor reply streams these words and then waits, so a test can Cancel it after the learner saw them. */
let heldTutorReply;
/** When set, a map or grade call answers only after this settles. */
let judgeWaits;
/** Tutor replies to give, in order, before the default ones. */
const tutorScript = [];

/** A fake provider: the tutor asks one question, except its second reply shows its skill map; map and grade calls get `judge(prompt)`. */
async function fixture(judge, run) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-skill-map-engine-'));
	const requests = { tutor: 0, judge: 0, tutorSystem: [] };
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const { messages } = JSON.parse(body);
		const last = messages.at(-1);
		const prompt = typeof last.content === 'string' ? last.content : last.content.map((part) => part.text ?? '').join('');
		const judging = messages.length === 1 && /^You (plan|grade)/.test(prompt);
		if (!judging && failingTutorReplies > 0) { failingTutorReplies -= 1; response.writeHead(500); response.end(); return; }
		if (!judging && heldTutorReply !== undefined) {
			const { words, until } = heldTutorReply;
			heldTutorReply = undefined;
			response.writeHead(200, { 'content-type': 'text/event-stream' });
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta: { role: 'assistant', content: words }, finish_reason: null }] })}\n\n`);
			await until;
			response.destroy();
			return;
		}
		requests[judging ? 'judge' : 'tutor'] += 1;
		if (judging) await judgeWaits;
		if (!judging) requests.tutorSystem.push(messages.filter((message) => message.role === 'system').map((message) => typeof message.content === 'string' ? message.content : message.content.map((part) => part.text ?? '').join('')).join('\n'));
		// The tutor's second reply ends its diagnostic with its text skill map, as the skill does.
		const reply = judging ? judge(prompt) : tutorScript.length ? tutorScript.shift() : requests.tutor === 2 ? tutorMap : 'What makes a recursion stop?';
		if (reply === undefined) { response.writeHead(500); response.end(); return; }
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
	const background = [];
	const options = { target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, resolveModel: async () => config,
		keepAlive: (work) => background.push(work) };
	try { await run({ options, requests, settle: () => Promise.all(background) }); }
	finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
}

async function turn(engine, settle, text) {
	const submissionId = await engine.submit(id, text);
	for (let attempt = 0; attempt < 500; attempt++) {
		const state = await engine.snapshot(id);
		if (state.submissions.find((entry) => entry.id === submissionId)?.outcome) break;
		await delay(20);
	}
	// keepAlive gets the judge's work after the turn settles, and it may chain more.
	for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
	return submissionId;
}

/** The journal and the grade agree on every answer of `conversation` (structural fix B, Astra 2026-12-21). Expected answers come
 * from the stored steps, not from either reader: each completed message that answered a written question (a room's opening, a
 * room-next's open question, a later check) must have a check whose item is that authored question, and a card on the same
 * question. A card that shows help sits on a helped check, and a practice answer has a card and no check. `ungraded` names
 * answers a test leaves without a grade on purpose (a grader that failed). */
async function agree(store, engine, home, conversation = id, { ungraded = [] } = {}) {
	const { Hono } = await import('hono');
	const { mountJournalRoute } = await import('../src/server/journal-route.ts');
	const { curatedAtHome } = await import('../src/learning/curated-maps.ts');
	const { helpedFor } = await import('../src/learning/help.ts');
	const { noAttempt, writtenDue } = await import('../src/learning/step.ts');
	const app = new Hono();
	mountJournalRoute(app, store, engine);
	const { journal } = await (await app.request(`/${encodeURIComponent(home)}/journal`)).json();
	const cards = [...journal.rooms.flatMap((room) => room.entries), ...journal.other].map((entry) => entry.card)
		.filter((card) => card?.source?.conversationId === conversation);
	const checks = (await store.checks(conversation, owners)).filter((check) => check.kind !== 'placement');
	const authored = curatedAtHome(home).checks;
	const cardOf = (submissionId) => cards.find((card) => card.source.submissionId === submissionId);
	for (const { id: submissionId, text, outcome, step } of (await engine.snapshot(conversation)).submissions) {
		const question = step?.kind === 'room-start' ? step.question : step?.kind === 'room-next' && !step.seeIt && !step.noAttempt ? step.open.question
			: writtenDue(step)?.question;
		if (!question || outcome !== 'completed' || noAttempt({ text }) || ungraded.includes(submissionId)) continue;
		const card = cardOf(submissionId);
		assert.equal(card?.question, question, 'an answer to a written question has a card on that question');
		if (card.practice) continue;
		const check = checks.find((each) => each.submissionId === submissionId);
		assert.ok(check, 'an answer to a written question is graded');
		assert.equal(authored.get(check.roomId)?.[check.item]?.prompt, question, 'the check names the question the screen showed');
	}
	for (const card of cards) {
		const check = checks.find((each) => each.submissionId === card.source.submissionId);
		if (card.practice) { assert.equal(check, undefined, 'a practice answer stores no check'); continue; }
		if (check?.item !== undefined && check.item >= 0) assert.equal(card.question, authored.get(check.roomId)[check.item].prompt, 'the card shows the question the check graded');
		if (card.helpShown && check) assert.equal(helpedFor('roomCredit', check), true, 'help the card shows is help on the check');
	}
	for (const check of checks.filter((each) => each.item !== undefined && each.item >= 0)) {
		assert.ok(cardOf(check.submissionId), 'every graded written answer has a card');
	}
	return { cards, checks };
}

test('the tutor, the grader and the map drafter each run on the model set for their job', async () => fixture(
	(prompt) => prompt.startsWith('You plan') ? mapReply : JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
	async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const asked = [];
		const resolveModel = async (conversationId, selection, role) => { asked.push(role ?? 'tutor'); return { ...await options.resolveModel(), modelId: `the-${role ?? 'tutor'}` }; };
		const engine = await openEngine({ ...options, resolveModel, skillMap: store });
		try {
			for (const text of ['I want to learn recursion.', 'It stops at some point.', 'It just stops after enough runs.']) await turn(engine, settle, text);
			assert.deepEqual((await store.checks(id, owners)).map(({ by }) => by.model), ['the-grader']);
			assert.deepEqual([...new Set(asked)].sort(), ['drafter', 'grader', 'tutor']);
		} finally { await engine.close(); await store.close(); }
	}));

test('a job whose model has no key fails alone: the grader still grades with no drafter, and the drafter still draws with no grader', async () => {
	for (const missing of ['drafter', 'grader']) await fixture(
		(prompt) => prompt.startsWith('You plan') ? mapReply : JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
		async ({ options, settle }) => {
			const store = createSqliteSkillMapStore(':memory:');
			if (missing === 'drafter') await store.saveMap(id, drawMap(JSON.parse(mapReply)).value);
			const logged = [];
			const resolveModel = async (_id, _selection, role) => { if (role === missing) throw new Error('no key'); return options.resolveModel(); };
			const engine = await openEngine({ ...options, resolveModel, skillMap: store, logJudged: ({ judged }) => logged.push(judged) });
			try {
				for (const text of ['I want to learn recursion.', 'It stops at some point.', 'It just stops after enough runs.']) await turn(engine, settle, text);
				if (missing === 'drafter') assert.ok((await store.checks(id, owners)).length > 0, 'graded with no drafter');
				else {
					assert.ok(await store.latestMap(id, owners), 'drawn with no grader');
					assert.deepEqual(await store.checks(id, owners), []);
					assert.ok(logged.some((judged) => judged.error), 'and the missing grade is logged');
				}
			} finally { await engine.close(); await store.close(); }
		});
});

test('with a store, the tutor\'s first skill map draws a map and later answers are graded beside the tutor', async () => fixture(
	(prompt) => prompt.startsWith('You plan') ? mapReply
		: JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
	async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const logged = [];
		const engine = await openEngine({ ...options, skillMap: store, logJudged: (record) => logged.push(record) });
		try {
			await turn(engine, settle, 'I want to learn recursion.');
			assert.equal(await store.latestMap(id, owners), undefined, 'no map before the diagnostic ends');
			await turn(engine, settle, 'It stops at some point.');
			assert.ok(await store.latestMap(id, owners), 'the tutor\'s skill map drew a map');
			const answered = await turn(engine, settle, 'It just stops after enough runs.');
			const checks = await store.checks(id, owners);
			assert.deepEqual(checks.map((check) => [check.submissionId, check.result]), [[answered, 'wrong']]);
			assert.equal(requests.judge, 2);
			assert.deepEqual(logged.map(({ turn, judged }) => [turn, judged]), [[0, { map: 'waiting' }], [1, { map: 'drawn' }], [2, { grade: 'recorded' }]],
				'each judged turn logs its outcome and place, and nothing the learner wrote');
			const learnerSaw = (await engine.snapshot(id)).messages.filter((m) => m.role === 'assistant').map((m) => m.text);
			assert.deepEqual(learnerSaw, ['What makes a recursion stop?', tutorMap, 'What makes a recursion stop?'], 'judging adds nothing the learner sees');
		} finally { await engine.close(); await store.close(); }
	}));

test('each send and each grade reads the map as the conversation\'s learner, resolved once; a failed lookup admits no first message', async () => fixture(
	(prompt) => prompt.startsWith('You plan') ? mapReply
		: JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
	async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const asked = [];
		let down = true;
		const learnerIds = async (owner) => { asked.push(owner); if (down) throw new Error('auth down'); return [owner]; };
		const engine = await openEngine({ ...options, skillMap: store, learnerIds });
		try {
			await assert.rejects(engine.submit(id, 'I want to learn recursion.'), { message: 'Your map could not be checked. Please try again.' });
			assert.deepEqual((await engine.snapshot(id)).submissions, [], 'nothing admitted');
			down = false;
			asked.length = 0;
			await turn(engine, settle, 'I want to learn recursion.');
			await turn(engine, settle, 'It stops at some point.');
			assert.ok(await store.latestMap(id, owners));
			asked.length = 0;
			const answered = await turn(engine, settle, 'It just stops after enough runs.');
			assert.deepEqual((await store.checks(id, owners)).map((check) => check.submissionId), [answered]);
			assert.deepEqual(asked, [owners[0], owners[0]], 'one lookup for the send, one for its grade, both by the conversation\'s owner');
		} finally { await engine.close(); await store.close(); }
	}));

test('with a trace store, every map and grade call keeps its prompt and raw reply, and each judged turn its outcome', async () => fixture(
	(prompt) => prompt.startsWith('You plan') ? mapReply
		: JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' }),
	async ({ options, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const directory = await mkdtemp(join(tmpdir(), 'socratink-judge-trace-'));
		const trace = createSqliteTraceStore(join(directory, 'trace.db'));
		const engine = await openEngine({ ...options, skillMap: store, trace });
		try {
			await turn(engine, settle, 'I want to learn recursion.');
			await turn(engine, settle, 'It stops at some point.');
			const answered = await turn(engine, settle, 'It just stops after enough runs.');
			const database = new DatabaseSync(join(directory, 'trace.db'), { readOnly: true });
			const rows = database.prepare('SELECT * FROM socratink_events ORDER BY rowid').all().map(traceRow);
			database.close();
			const spans = new Set(rows.filter((row) => row.attributes['socratink.operation'] === 'skill_map').map((row) => row.spanId));
			const judging = rows.filter((row) => spans.has(row.spanId));
			assert.deepEqual(judging.map((row) => row.name), ['gen_ai.start', 'gen_ai.end', 'gen_ai.start', 'gen_ai.end'], 'the map call and the grade call');
			const gradeEnd = judging.at(-1);
			assert.equal(gradeEnd.submissionId, answered);
			assert.match(JSON.stringify(gradeEnd.attributes['gen_ai.output.messages']), /base-case/u, 'the raw grader reply is kept');
			assert.match(JSON.stringify(judging.at(-2).attributes['gen_ai.input.messages']), /It just stops after enough runs/u);
			assert.deepEqual(rows.filter((row) => row.name === 'socratink.judge').map((row) => row.attributes),
				[{ map: 'waiting' }, { map: 'drawn' }, { grade: 'recorded', 'socratink.help.marked': false, 'socratink.help.statement_words': 5, 'socratink.help.after_right': false }],
				'a graded turn also says what help code saw in its question');
			const tutorTurn = rows.find((row) => row.attributes['socratink.operation'] === 'tutor' && row.submissionId === answered);
			assert.equal(tutorTurn.traceId, gradeEnd.traceId, 'a turn\'s tutor call and grade call share one trace');
		} finally { await engine.close(); await store.close(); await trace.close(); await rm(directory, { recursive: true, force: true }); }
	}));

// LearnVector idea (2026-12-11): the tutor uses a learner's world 10/10 when the learner says it in chat,
// so where they said they will use the map must reach the tutor on every turn, in every room of that map.
test('where the learner will use the map reaches the tutor on every turn, and nothing else does without one', async () => fixture(() => undefined,
	async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store });
		try {
			const home = 'learner-engine:map';
			await store.linkMap(id, home, 'base-case');
			await turn(engine, settle, 'Without a use yet.');
			assert.doesNotMatch(requests.tutorSystem[0], /where they will use this/);
			await store.saveMapUse(home, 'Pricing at my "bakery"');
			await turn(engine, settle, 'It stops at some point.');
			await turn(engine, settle, 'It just stops after enough runs.');
			for (const system of requests.tutorSystem.slice(1)) {
				assert.match(system, /the learner said where they will use this: "Pricing at my 'bakery'"\. /);
				assert.match(system, /Do not ask where they will use it\. Never mention this note\./);
			}
			const learnerSaw = (await engine.snapshot(id)).messages.map((m) => m.text).join('\n');
			assert.doesNotMatch(learnerSaw, /bakery/, 'the note is in the request only, never in the chat');
		} finally { await engine.close(); await store.close(); }
	}));

test('without a store, no map or grade call is made', async () => fixture(() => mapReply, async ({ options, requests, settle }) => {
	const engine = await openEngine(options);
	try {
		await turn(engine, settle, 'I want to learn recursion.');
		await turn(engine, settle, 'It stops at some point.');
		assert.deepEqual({ tutor: requests.tutor, judge: requests.judge }, { tutor: 2, judge: 0 });
	} finally { await engine.close(); }
}));

test('a failing map call leaves the turn completed and logs an error', async () => fixture(() => undefined, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const logged = [];
	const engine = await openEngine({ ...options, skillMap: store, logJudged: (record) => logged.push(record) });
	try {
		await turn(engine, settle, 'I want to learn recursion.');
		await turn(engine, settle, 'It stops at some point.');
		assert.equal((await engine.snapshot(id)).submissions[1].outcome, 'completed');
		assert.equal(await store.latestMap(id, owners), undefined);
		assert.deepEqual(logged.map((record) => record.judged), [{ map: 'waiting' }, { error: true }]);
	} finally { await engine.close(); await store.close(); }
}));

test('a skill map log line names the hashed session, submission and outcome, never the conversation id', async () => {
	const { logJudged, logTurn } = await import('../src/server/logging.ts');
	const lines = [];
	const log = console.log;
	console.log = (line) => lines.push(line);
	try {
		logJudged({ conversationId: 'guest-user:nonce', submissionId: '7', turn: 2, judged: { grade: 'skipped' } });
		logTurn({ conversationId: 'guest-user:nonce', submissionId: '7', latencyMs: 1, status: 'completed' });
	} finally { console.log = log; }
	const [judged, turned] = lines.map((line) => JSON.parse(line));
	assert.deepEqual(judged, { event: 'socratink_skill_map', session: turned.session, submission: '7', grade: 'skipped' });
	assert.equal(lines[0].includes('guest-user'), false);
});

test('a failed or timed-out due lookup admits no request; a retry still starts from memory', async () => fixture(
	() => JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' }),
	async ({ options, requests, settle }) => {
		const { Hono } = await import('hono');
		const { mountBrowserBridge } = await import('../src/server/durable/browser-bridge.ts');
		const { mountPlacementRoute } = await import('../src/server/placement-route.ts');
		const { curatedHomeId } = await import('../src/learning/placement-view.ts');
		const home = curatedHomeId(owners[0], 'recursion');
		const store = createSqliteSkillMapStore(':memory:');
		const app = new Hono();
		const failures = [];
		const report = (category, detail) => failures.push({ category, detail });
		let fault;
		const engine = await openEngine({ ...options, curatedMaps: true, report, skillMap: { ...store,
			mapChecks(...args) {
				const read = fault;
				fault = undefined;
				return read ? read() : store.mapChecks(...args);
			},
		} });
		try {
			let now = new Date(Date.now() - 48 * 3_600_000);
			mountPlacementRoute(app, { store, snapshot: engine.snapshot, now: () => now, modelFor: async () => ({}) });
			mountBrowserBridge(app, engine, async () => undefined);
			const post = (path, message) => app.request(`/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) });
			await post(`${home}/placement`, { roomId: 'base-case', dontKnow: true });
			// The learner studied the room that day: a spaced check comes back to a room they studied, never one only placed.
			const earlier = `${owners[0]}:earlier`;
			await store.linkMap(earlier, home, 'base-case');
			const [placement] = await store.checks(home, owners);
			await store.recordCheck(earlier, { ...placement, kind: 'recall', submissionId: 'answer-1', callId: 'grade-1', turn: 0 });
			await store.linkMap(id, home, 'base-case');
			now = new Date();
			const opening = async () => (await (await app.request(`/${id}/opening`)).json()).opening;
			assert.equal((await opening()).move, 'due');
			// The room showed the due question, so the first message is the unaided answer.
			const send = () => post(id, { kind: 'user', body: 'It stops when it reaches the base case.' });
			for (const fail of [() => new Promise(() => {}), async () => { throw new Error('map offline'); }]) {
				fault = fail;
				const response = await send();
				assert.equal(response.status, 503);
				assert.match((await response.json()).error.message, /try again/i);
				assert.deepEqual((await engine.snapshot(id)).submissions, []);
				assert.equal((await opening()).move, 'due');
			}
			assert.deepEqual(failures, Array(2).fill({ category: 'due_lookup_failed', detail: { conversationId: id } }));
			assert.equal((await send()).status, 202);
			for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
			await settle();
			assert.equal((await engine.snapshot(id)).submissions[0].outcome, 'completed');
			assert.equal((await engine.snapshot(id)).submissions[0].step?.kind, 'due-check');
			assert.equal(requests.judge, 1, 'the answer is graded once, on the successful retry only');
			assert.equal(failures.length, 2, 'no failure on the successful retry');
			const graded = (await store.checks(id, owners)).filter((check) => check.kind !== 'placement');
			assert.deepEqual(graded.map((check) => [check.roomId, check.aided]), [['base-case', false]], 'graded unaided on the due room');
		} finally { await engine.close(); await store.close(); }
	}));

/** A room conversation on a saved map: every answer after the first message is graded, and no map is drawn. */
async function roomFixture(judge, run) {
	const { drawMap } = await import('../src/learning/skill-map.ts');
	return fixture(judge, async ({ options, requests, settle }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(`${owners[0]}:home`, drawMap(JSON.parse(mapReply)).value);
		await store.linkMap(id, `${owners[0]}:home`, 'base-case');
		const logged = [];
		const engine = await openEngine({ ...options, skillMap: store, logJudged: (record) => logged.push(record) });
		try { await run({ engine, store, logged, requests, settle }); } finally { await engine.close(); await store.close(); }
	});
}
const rightGrade = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });

test('a grade call the provider fails is made once more in the same turn, so the answer is graded', async () => {
	let calls = 0;
	await roomFixture(() => (calls += 1) === 1 ? undefined : rightGrade, async ({ engine, store, logged, settle }) => {
		await turn(engine, settle, 'I want to practise the base case.');
		const answered = await turn(engine, settle, 'It stops when n reaches zero.');
		assert.deepEqual((await store.checks(id, owners)).map((check) => [check.submissionId, check.result]), [[answered, 'correct']]);
		assert.deepEqual(logged.map((record) => record.judged), [{ grade: 'recorded' }], 'the turn logs its final outcome once');
	});
});

test('an answer left ungraded in a room is graded when the next turn ends, each answer once', async () => {
	let calls = 0;
	await roomFixture(() => (calls += 1) <= 2 ? undefined : rightGrade, async ({ engine, store, requests, settle }) => {
		await turn(engine, settle, 'I want to practise the base case.');
		const lost = await turn(engine, settle, 'It stops when n reaches zero.');
		assert.deepEqual(await store.checks(id, owners), [], 'both tries of the grade call failed');
		const next = await turn(engine, settle, 'Because zero has no smaller case.');
		assert.deepEqual((await store.checks(id, owners)).map((check) => check.submissionId).sort(), [lost, next].sort());
		const before = requests.judge;
		await turn(engine, settle, 'It returns one there.');
		assert.equal(requests.judge, before + 1, 'a graded answer is not graded again');
	});
});

/** A curated room whose later check is due, opened in the app: the screen shows the held-back written question. */
async function dueRoom(judge, run, wrap = (store) => store, extra = {}) {
	return fixture(judge, async ({ options, requests, settle }) => {
		const { Hono } = await import('hono');
		const { mountBrowserBridge } = await import('../src/server/durable/browser-bridge.ts');
		const { mountPlacementRoute } = await import('../src/server/placement-route.ts');
		const { curatedHomeId } = await import('../src/learning/placement-view.ts');
		const home = curatedHomeId(owners[0], 'recursion');
		const store = createSqliteSkillMapStore(':memory:');
		const app = new Hono();
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: wrap(store), ...extra });
		try {
			let now = new Date(Date.now() - 48 * 3_600_000);
			mountPlacementRoute(app, { store, snapshot: engine.snapshot, now: () => now, modelFor: async () => ({}) });
			mountBrowserBridge(app, engine, async () => undefined);
			const post = (path, message) => app.request(`/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) });
			await post(`${home}/placement`, { roomId: 'base-case', dontKnow: true });
			const earlier = `${owners[0]}:earlier`;
			await store.linkMap(earlier, home, 'base-case');
			const [placement] = await store.checks(home, owners);
			await store.recordCheck(earlier, { ...placement, kind: 'recall', submissionId: 'answer-1', callId: 'grade-1', turn: 0 });
			await store.linkMap(id, home, 'base-case');
			now = new Date();
			const opening = async (conversation = id) => (await (await app.request(`/${conversation}/opening`)).json()).opening;
			const say = async (body, extra = {}) => {
				const response = await post(id, { kind: 'user', body, ...extra });
				if (response.status !== 202) return response;
				const { submissionId } = await response.json();
				for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions.find((entry) => entry.id === submissionId)?.outcome; attempt++) await delay(20);
				for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
				return response;
			};
			const graded = async () => (await store.checks(id, owners)).filter((check) => check.kind !== 'placement');
			// A run names the answers it leaves without a grade on purpose.
			const ungraded = await run({ engine, store, app, home, requests, opening, say, graded, post, settle, options });
			await agree(store, engine, home, id, { ungraded: ungraded ?? [] });
		} finally { await engine.close(); await store.close(); }
	});
}
// A deliberately generous grader: whatever it is shown, it says right, unprompted and unaided.
const generous = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });

test('a later check: a hint keeps the shown question open, the answer after it is graded once on that question as helped, then the test is over', async () => {
	const prompts = [];
	await dueRoom((prompt) => { prompts.push(prompt); return generous; }, async ({ engine, home, store, requests, opening, say, graded }) => {
		const { curatedAtHome, laterQuestion } = await import('../src/learning/curated-maps.ts');
		const { roomDoneLine } = await import('../src/learning/learner-text.ts');
		const shown = await opening();
		assert.equal(shown.move, 'due');
		const replies = async () => (await engine.snapshot(id)).messages.filter((message) => message.role === 'assistant').map((message) => message.text);
		// The learner asks for a hint in words code does not know as a hint: it is still a question of their own, not an answer.
		await say('Can I get a hint?');
		assert.equal(requests.judge, 0, 'a request for help is not sent to the grader');
		assert.deepEqual(await graded(), []);
		assert.deepEqual(await opening(), shown, 'the room still shows the same later check');
		const [help] = await replies();
		assert.ok(help.endsWith(shown.question), 'the same question shows again under the help');
		assert.match(help, /This try will count as practice\./);
		await say('It stops when it reaches the base case, where the function answers without calling itself.');
		assert.equal(requests.judge, 1, 'the hint is not graded on catch-up either');
		assert.ok(prompts[0].includes(shown.question), 'the grader reads the question the screen showed, not the words of the hint');
		const [check] = await graded();
		assert.deepEqual([check.roomId, check.later, check.seenHelp, check.aided, check.unprompted], ['base-case', 0, true, true, false],
			'graded on the due room as this later check, and never as the learner\'s own work');
		assert.equal(laterQuestion(curatedAtHome(home), 'base-case', await store.mapChecks(home, owners)).later, 1, 'the next later check asks the other question');
		assert.ok((await replies())[1].endsWith(roomDoneLine), 'the learner is told the test is over and the tutor stays');
		await say('It returns one there, because zero has no smaller case.');
		const steps = (await engine.snapshot(id)).submissions.map((entry) => entry.step?.kind);
		assert.deepEqual(steps, ['room-help', 'due-check', 'room-over']);
		assert.equal(requests.judge, 1, 'a message after the test is practice: it is not graded');
		assert.equal((await graded()).length, 1);
	});
});

test('a hint is help for the next check in a fresh chat even when the grade\'s learner lookup fails', async () => {
	// Astra re-audit of PR 627: help was noted behind the lookup, so a failed lookup lost it and the fresh chat's answer counted as the learner's own.
	const { createSqliteRoomLabStore } = await import('../src/server/room-lab-store.ts');
	const roomLab = createSqliteRoomLabStore(':memory:');
	let lookups = 0;
	const learnerIds = async (owner) => { lookups += 1; if (lookups === 2) throw new Error('auth down'); return [owner]; };
	try {
		await dueRoom(() => generous, async ({ engine, store, home, say, post, settle }) => {
			await say('Can I get a hint?');
			assert.equal(lookups, 2, 'the send looked the learner up, and the lookup for its grade failed');
			assert.ok((await roomLab.read(owners[0], 'recursion', 'base-case')).record.taughtAt, 'the hint is noted for the room');
			const fresh = `${owners[0]}:fresh`;
			await store.linkMap(fresh, home, 'base-case');
			const response = await post(fresh, { kind: 'user', body: 'It stops when it reaches the base case, where the function answers without calling itself.' });
			assert.equal(response.status, 202);
			const { submissionId } = await response.json();
			for (let attempt = 0; attempt < 500 && !(await engine.snapshot(fresh)).submissions.find((entry) => entry.id === submissionId)?.outcome; attempt++) await delay(20);
			for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
			const [check] = (await store.checks(fresh, owners)).filter((entry) => entry.kind !== 'placement');
			assert.deepEqual([check?.seenHelp, check?.aided, check?.unprompted], [true, true, false], 'never counted as the learner\'s own work');
			assert.equal((await agree(store, engine, home, fresh)).checks.length, 1, 'the fresh chat\'s answer is the one compared');
		}, undefined, { roomLab, learnerIds });
	} finally { await roomLab.close(); }
});

test('a later check answered straight away is one attempt: what the learner writes next is not graded', async () => {
	await dueRoom(() => generous, async ({ engine, requests, say, graded }) => {
		await say('It stops when it reaches the base case.');
		await say('And it returns one there.');
		assert.deepEqual((await engine.snapshot(id)).submissions.map((entry) => entry.step?.kind), ['due-check', 'room-over']);
		assert.equal(requests.judge, 1);
		assert.deepEqual((await graded()).map((check) => [check.later, check.aided, check.unprompted]), [[0, false, true]]);
	});
});

test('a later check left open after a hint: an answer whose learner lookup fails is not taken, and sent again it is that check (#658)', async () => {
	let fail;
	const reports = [];
	await dueRoom(() => generous, async ({ engine, opening, say, graded }) => {
		const shown = await opening();
		const answer = 'It stops when it reaches the base case, where the function answers without calling itself.';
		await say('Can I get a hint?');
		for (const how of [async () => { throw new Error('auth down'); }, () => new Promise(() => {})]) {
			fail = how;
			assert.equal((await say(answer)).status, 503);
			assert.equal(fail, undefined, 'the lookup was the one that failed');
			assert.deepEqual((await engine.snapshot(id)).submissions.map((entry) => entry.step?.kind), ['room-help'], 'nothing was stored');
		}
		assert.deepEqual(reports.filter((category) => category === 'due_lookup_failed'), ['due_lookup_failed', 'due_lookup_failed']);
		assert.equal((await say(answer)).status, 202);
		const { submissions } = await engine.snapshot(id);
		assert.deepEqual(submissions.map((entry) => entry.step?.kind), ['room-help', 'due-check']);
		assert.equal(submissions[1].step.question, shown.question);
		assert.deepEqual((await graded()).map((check) => [check.submissionId, check.later, check.aided]), [[submissions[1].id, 0, true]], 'graded once, with help');
	}, undefined, { report: (category) => reports.push(category), learnerIds: async (owner) => {
		const how = fail;
		fail = undefined;
		return how ? how() : [owner];
	} });
});

test('a later check whose reply fails keeps the answer and leaves the check open, and the retry is its one graded attempt', async () => {
	// Alpha 1 retry: a send that was taken but whose reply failed whole. The learner's words stay in the record, nothing is
	// graded (no result is better than a guessed one), the same question stays open, and the retry is graded once.
	await dueRoom(() => generous, async ({ engine, requests, say, graded, opening }) => {
		const shown = await opening();
		const answer = 'It stops when it reaches the base case, where the function answers without calling itself.';
		failingTutorReplies = 3;
		try { assert.equal((await say(answer)).status, 202); } finally { failingTutorReplies = 0; }
		const first = await engine.snapshot(id);
		assert.deepEqual(first.submissions.map((entry) => [entry.text, entry.outcome, entry.step?.kind]), [[answer, 'failed', 'due-check']]);
		assert.deepEqual(first.messages.filter((message) => message.role === 'user').map((message) => message.text), [answer], 'the answer is kept');
		assert.equal(first.messages.some((message) => message.role === 'assistant' && message.text.trim()), false, 'the failed reply showed nothing');
		assert.deepEqual(await graded(), [], 'no result from an answer whose reply failed');
		assert.equal(requests.judge, 1, 'the answer was marked before the reply failed, and that mark is dropped');
		assert.equal((await opening()).question, shown.question, 'the same question is still open');
		await say(answer);
		const retried = await engine.snapshot(id);
		assert.deepEqual(retried.submissions.map((entry) => entry.step?.kind), ['due-check', 'due-check']);
		assert.deepEqual((await graded()).map((check) => [check.submissionId, check.later, check.aided, check.seenHelp ?? false, check.unprompted]),
			[[retried.submissions[1].id, 0, false, false, true]], 'the retry is graded once, as the learner\'s own: the failure showed nothing');
		await say(answer);
		assert.deepEqual((await engine.snapshot(id)).submissions.map((entry) => entry.step?.kind), ['due-check', 'due-check', 'room-over']);
		assert.equal((await graded()).length, 1, 'exactly one result for the check');
	});
});

test('the same answer sent again by hand after its reply is counted and never graded twice', async () => {
	const reported = [];
	await dueRoom(() => generous, async ({ engine, say, graded }) => {
		const answer = 'It stops when it reaches the base case.';
		await say(answer);
		await say(answer);
		assert.deepEqual((await engine.snapshot(id)).submissions.map((entry) => entry.step?.kind), ['due-check', 'room-over']);
		assert.equal((await graded()).length, 1);
		assert.deepEqual(reported.map((entry) => entry.category), ['repeated_send'], 'the repeat is counted, so it can be watched');
	}, undefined, { report: (category, detail) => reported.push({ category, detail }) });
});

test('a later check whose reply showed the answer and was then stopped: the retry is helped, never the learner\'s own', async () => {
	// Astra audit of PR 629: unaided is right only when the failed reply showed nothing. A supplied answer never earns independent credit.
	await dueRoom(() => generous, async ({ engine, post, say, graded, settle }) => {
		let release;
		heldTutorReply = { words: 'Not quite. It stops at the base case: the function returns without calling itself again.', until: new Promise((resolve) => { release = resolve; }) };
		const response = await post(id, { kind: 'user', body: 'It stops when it gets small enough.' });
		assert.equal(response.status, 202);
		const { submissionId } = await response.json();
		const shown = () => engine.snapshot(id).then((state) => state.messages.some((message) => message.role === 'assistant' && /base case/.test(message.text)));
		for (let attempt = 0; attempt < 500 && !(await shown()); attempt++) await delay(20);
		assert.ok(await shown(), 'the learner saw the answer');
		assert.equal((await (await post(`${id}/abort`, { submissionId })).json()).aborted, true, 'Cancel stopped the reply');
		release();
		for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
		for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
		assert.equal((await engine.snapshot(id)).submissions[0].outcome, 'aborted');
		assert.deepEqual(await graded(), [], 'a stopped answer is not graded');
		await say('It stops at the base case, where the function returns without calling itself again.');
		assert.deepEqual((await graded()).map((check) => [check.aided, check.seenHelp, check.unprompted]), [[true, true, false]]);
	});
});

const partlyRight = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'partial', misconception: 'It leaves out what the base case returns.' });
const dueNote = (requests, at = -1) => requests.tutorSystem.at(at).match(/Socratink step: the learner's check on[\s\S]*?Never mention this note\./u)?.[0] ?? '';

test('a later check is marked before the reply, and the tutor is told the same mark that is stored', async () => {
	const records = [];
	await dueRoom(() => partlyRight, async ({ requests, say, graded }) => {
		await say('It stops at the base case.');
		assert.match(dueNote(requests), /already marked this answer: partly right/, 'the tutor is told the mark');
		assert.match(dueNote(requests), /It leaves out what the base case returns\./);
		assert.deepEqual((await graded()).map((check) => check.result), ['partial'], 'and that mark is the one stored');
		assert.equal(requests.judge, 1, 'one mark, not two that can differ');
		assert.equal(records.at(-1).judged.ahead?.status, 'marked');
	}, undefined, { logJudged: (record) => records.push(record) });
});

test('a later check whose mark is late: the tutor gives no verdict of its own, and the late mark is stored', async () => {
	await dueRoom(() => generous, async ({ requests, say, graded }) => {
		await say('It stops at the base case.');
		assert.match(dueNote(requests), /has not marked this answer yet/);
		assert.doesNotMatch(dueNote(requests), /whether it holds and name|already marked/);
		assert.deepEqual((await graded()).map((check) => check.result), ['correct']);
		assert.equal(requests.judge, 1, 'the late mark is kept, not made again');
	}, undefined, { markAheadMs: 0 });
});

test('a mark the tutor was told but that could not be saved is the one saved with the next message, not a new one', async () => {
	let marks = 0;
	let broken = 2;
	const failsTwice = (store) => new Proxy(store, { get: (target, name) => name === 'recordCheck'
		? async (conversationId, ...rest) => { if (conversationId === id && broken > 0) { broken -= 1; throw new Error('the store is away'); } return target.recordCheck(conversationId, ...rest); }
		: typeof target[name] === 'function' ? target[name].bind(target) : target[name] });
	// A second marker call would disagree with the first.
	await dueRoom(() => (marks += 1) === 1 ? partlyRight : generous, async ({ requests, say, graded }) => {
		await say('It stops at the base case.');
		assert.match(dueNote(requests), /already marked this answer: partly right/);
		assert.deepEqual([broken, await graded()], [0, []], 'both tries to save failed');
		await say('Thanks, that makes sense.');
		assert.deepEqual((await graded()).map((check) => check.result), ['partial'], 'the mark the learner was told');
		assert.equal(marks, 1);
	}, failsTwice);
});

test('a mark that was never saved and that this server does not hold stores nothing, so the check comes back', async () => {
	let marks = 0;
	let broken = 2;
	const failsTwice = (store) => new Proxy(store, { get: (target, name) => name === 'recordCheck'
		? async (conversationId, ...rest) => { if (conversationId === id && broken > 0) { broken -= 1; throw new Error('the store is away'); } return target.recordCheck(conversationId, ...rest); }
		: typeof target[name] === 'function' ? target[name].bind(target) : target[name] });
	await dueRoom(() => (marks += 1) === 1 ? partlyRight : generous, async ({ engine, store, home, opening, say, graded, settle, options }) => {
		const asked = (await opening()).question;
		await say('It stops at the base case.');
		assert.deepEqual([broken, await graded()], [0, []]);
		// Another server with the same database takes the next message.
		const other = await openEngine({ ...options, curatedMaps: true, skillMap: store });
		try { await turn(other, settle, 'Thanks, that makes sense.'); } finally { await other.close(); }
		assert.deepEqual([marks, await graded()], [1, []], 'no second mark that could differ from what the learner was told');
		await store.linkMap(`${owners[0]}:next`, home, 'base-case');
		assert.deepEqual([(await opening(`${owners[0]}:next`)).move, (await opening(`${owners[0]}:next`)).question], ['due', asked], 'the same check is asked again');
		return [(await engine.snapshot(id)).submissions[0].id];
	}, failsTwice);
});

test('Cancel while a later check waits for its mark stops the reply and stores nothing', async () => {
	let reply;
	await dueRoom(() => generous, async ({ engine, post, graded, settle }) => {
		const held = new Promise((resolve) => { reply = resolve; });
		judgeWaits = held;
		const { submissionId } = await (await post(id, { kind: 'user', body: 'It stops at the base case.' })).json();
		await delay(100);
		assert.equal(await engine.abort(id, submissionId), true);
		for (let attempt = 0; attempt < 100 && !(await engine.snapshot(id)).submissions[0].outcome; attempt++) await delay(20);
		assert.equal((await engine.snapshot(id)).submissions[0].outcome, 'aborted', 'the reply stops while the mark is still being made');
		judgeWaits = undefined;
		reply();
		await settle();
		assert.deepEqual(await graded(), []);
	});
});

test('a later check whose grade fails is unknown, never wrong or the learner\'s own, and the answer is graded once when the next turn ends', async () => {
	let calls = 0;
	await dueRoom(() => (calls += 1) <= 3 ? undefined : generous, async ({ engine, say, graded }) => {
		await say('It stops when it reaches the base case.');
		const [answered] = (await engine.snapshot(id)).submissions;
		assert.equal(answered.outcome, 'completed');
		assert.deepEqual(await graded(), [], 'every try of the grade call failed: no result, not a wrong one');
		await say('Thanks, that makes sense.');
		const checks = await graded();
		assert.deepEqual(checks.map((check) => [check.submissionId, check.later]), [[answered.id, 0]], 'the answer itself is graded once, on catch-up');
	});
});

test('a lost receipt: the answer is taken, the response never arrives, and a reload finds one answer, its reply and one check', async () => {
	const { ChatRequestCoordinator } = await import('../src/ui/client/conversation.ts');
	await dueRoom(() => generous, async ({ engine, post, graded, settle }) => {
		const answer = 'It stops when it reaches the base case.';
		let sends = 0;
		const conversation = {
			async send({ message }) {
				sends += 1;
				assert.equal((await post(id, message)).status, 202, 'the server took the answer');
				throw new Error('connection lost');
			},
			async read() { throw new Error('no id to read'); },
			async abort() { return { aborted: false }; },
		};
		const coordinator = new ChatRequestCoordinator(conversation, {});
		const state = await coordinator.start(answer);
		assert.equal(state.kind, 'recovery', 'the page says it cannot tell yet, and does not resend');
		assert.throws(() => coordinator.start(answer), /already active/);
		assert.equal(sends, 1);
		for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
		for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
		// A reload reads the conversation.
		const reloaded = await engine.snapshot(id);
		assert.deepEqual(reloaded.messages.filter((message) => message.role === 'user').map((message) => message.text), [answer], 'one visible answer');
		const [submission] = reloaded.submissions;
		assert.ok(reloaded.messages.some((message) => message.role === 'assistant' && message.submissionId === submission.id && message.text.trim()), 'its reply');
		assert.deepEqual((await graded()).map((check) => [check.submissionId, check.roomId]), [[submission.id, 'base-case']], 'one check, on the right room');
	});
});

test('an answer written on a screen that shows an old question is not admitted: the learner reads the new one first', async () => {
	await dueRoom(() => generous, async ({ engine, store, home, opening, say, graded }) => {
		const shown = await opening();
		// The same check is answered in another conversation while this screen stays open.
		const other = `${owners[0]}:other`;
		await store.linkMap(other, home, 'base-case');
		const [earlier] = await store.checks(`${owners[0]}:earlier`, owners);
		await store.recordCheck(other, { ...earlier, submissionId: 'answer-2', callId: 'grade-2', later: 0, at: new Date().toISOString() });
		const stale = await say('It stops when it reaches the base case.', { shown: shown.question });
		assert.equal(stale.status, 409);
		assert.equal((await stale.json()).error.type, 'opening_changed');
		assert.deepEqual((await engine.snapshot(id)).submissions, [], 'nothing was sent to the tutor or the grader');
		const fresh = await opening();
		assert.notEqual(fresh.question, shown.question);
		assert.equal((await say('It stops when it reaches the base case.', { shown: fresh.question })).status, 202);
		assert.equal((await graded()).length, 1);
	});
});

test('when the screen showed a question and the room cannot be read, the answer is not admitted', async () => {
	let reads = -1;
	await dueRoom(() => generous, async ({ engine, store, home, opening, say }) => {
		const shown = await opening();
		const other = `${owners[0]}:other`;
		await store.linkMap(other, home, 'base-case');
		const [earlier] = await store.checks(`${owners[0]}:earlier`, owners);
		await store.recordCheck(other, { ...earlier, submissionId: 'answer-2', callId: 'grade-2', later: 0, at: new Date().toISOString() });
		// The due lookup answers; the read of the room's own opening after it fails.
		reads = 0;
		const refused = await say('It stops when it reaches the base case.', { shown: shown.question });
		reads = -1;
		assert.equal(refused.status, 503);
		assert.deepEqual((await engine.snapshot(id)).submissions, []);
	}, (store) => ({ ...store, linkedRoom(...args) {
		if (reads >= 0 && (reads += 1) > 1) throw new Error('map offline');
		return store.linkedRoom(...args);
	} }));
});

test('the countdown practice answer reaches the journal as one card: the question shown, its room, the hint seen and only the feedback seen (Alpha 1, Astra PR 630)', async () => {
	const missed = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'wrong' });
	await fixture(() => missed, async ({ options, settle }) => {
		const { Hono } = await import('hono');
		const { curatedHomeId } = await import('../src/learning/placement-view.ts');
		const { curatedAtHome } = await import('../src/learning/curated-maps.ts');
		const { findOpening } = await import('../src/server/room-start.ts');
		const { mountJournalRoute } = await import('../src/server/journal-route.ts');
		const home = curatedHomeId(owners[0], 'recursion');
		const curated = curatedAtHome(home);
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store });
		const send = async (conversation, text) => {
			const submissionId = await engine.submit(conversation, text);
			for (let attempt = 0; attempt < 500 && !(await engine.snapshot(conversation)).submissions.find((entry) => entry.id === submissionId)?.outcome; attempt++) await delay(20);
			for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
		};
		try {
			// The library map with no placement: the learner studies Base case and misses its first written question.
			await store.saveMap(home, curated.map);
			const study = `${owners[0]}:study`;
			await store.linkMap(study, home, 'base-case', new Date(), 'study');
			const studied = await findOpening(store, study);
			assert.equal(studied.question, curated.checks.get('base-case')[0].prompt);
			tutorScript.push('Not quite. It stops at its base case.');
			await send(study, 'It stops when the computer runs out of memory.');
			const before = await store.mapChecks(home, owners);
			assert.deepEqual(before.map((check) => [check.roomId, check.result]), [['base-case', 'wrong']]);
			// Practice before the first due check opens on that missed question; a hint shows, then the learner answers.
			await store.linkMap(id, home, 'base-case', new Date(), 'practice');
			const shown = await findOpening(store, id);
			assert.equal(shown.practice, true);
			tutorScript.push(`HINT: look for the call that does not call itself.\n\n${shown.question}`);
			await send(id, 'Can I get a hint?');
			tutorScript.length = 0;
			tutorScript.push('FEEDBACK: yes, n == 0 returns without another call.');
			await send(id, 'It prints 3 2 1, then stops because n == 0 returns.');
			assert.deepEqual(await store.mapChecks(home, owners), before, 'practice stores no check and moves nothing');
			const app = new Hono();
			mountJournalRoute(app, store, engine);
			const body = await (await app.request(`/${encodeURIComponent(home)}/journal`)).text();
			const { journal } = JSON.parse(body);
			const answer = journal.other.filter((entry) => entry.words === 'It prints 3 2 1, then stops because n == 0 returns.');
			assert.equal(answer.length, 1, 'the answer shows once');
			const room = curated.map.rooms.find((each) => each.id === 'base-case');
			assert.deepEqual(answer[0].card, { question: shown.question, room: { id: 'base-case', title: room.title },
				feedback: 'FEEDBACK: yes, n == 0 returns without another call.', practice: true, helpShown: true,
				source: { conversationId: id, submissionId: answer[0].card.source.submissionId } });
			assert.equal(body.includes('HINT'), false, 'the hint is no card\'s feedback and no learner words');
			for (const idea of shown.keyIdeas) assert.equal(body.includes(idea), false, 'key ideas are never sent');
			const studyEntry = journal.rooms.find((each) => each.id === 'base-case').entries[0];
			assert.deepEqual(studyEntry.card, { question: studied.question, room: { id: 'base-case', title: room.title }, feedback: 'Not quite. It stops at its base case.',
				source: { conversationId: study, submissionId: studyEntry.card.source.submissionId } });
			assert.equal((await agree(store, engine, home, study)).checks.length, 1);
			assert.equal((await agree(store, engine, home, id)).cards.some((card) => card.practice), true);
		} finally { tutorScript.length = 0; await engine.close(); await store.close(); }
	});
});

test('a later check\'s card shows help the learner saw before Cancel stopped it, and no help when the hint only asked the question again (Astra re-audit, PR 630)', async () => {
	const { Hono } = await import('hono');
	const { mountJournalRoute } = await import('../src/server/journal-route.ts');
	const cardFor = async (store, engine, home, words) => {
		const app = new Hono();
		mountJournalRoute(app, store, engine);
		const { journal } = await (await app.request(`/${encodeURIComponent(home)}/journal`)).json();
		return journal.rooms.flatMap((each) => each.entries).find((entry) => entry.words === words);
	};
	const answer = 'It stops at the base case, where the function returns without calling itself again.';
	// A hint whose words showed, then Cancel: the grade counts it as help, and so does the card.
	await dueRoom(() => generous, async ({ engine, store, home, post, say, settle }) => {
		let release;
		heldTutorReply = { words: 'Think about the call that does not call itself.', until: new Promise((resolve) => { release = resolve; }) };
		const { submissionId } = await (await post(id, { kind: 'user', body: 'Can I get a hint?' })).json();
		const shown = () => engine.snapshot(id).then((state) => state.messages.some((message) => message.role === 'assistant' && /does not call itself/.test(message.text)));
		for (let attempt = 0; attempt < 500 && !(await shown()); attempt++) await delay(20);
		assert.equal((await (await post(`${id}/abort`, { submissionId })).json()).aborted, true);
		release();
		for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
		for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
		await say(answer);
		const entry = await cardFor(store, engine, home, answer);
		assert.equal(entry.note.mark, 'helped');
		assert.equal(entry.card.helpShown, true, 'the hint words the learner saw are help shown, though Cancel stopped the reply');
	});
	// A hint whose reply said nothing but the question again: the grade still counts the help turn, the card shows no help.
	await dueRoom(() => generous, async ({ engine, store, home, opening, say }) => {
		tutorScript.push((await opening()).question);
		await say('Can I get a hint?');
		tutorScript.length = 0;
		await say(answer);
		const entry = await cardFor(store, engine, home, answer);
		assert.equal(entry.card.helpShown, undefined, 'the question again and the fixed later-check line are no help shown');
		assert.ok(entry.card.question && entry.card.room.id === 'base-case');
	});
});

// Astra's audits of PRs 633 and 634: the screen shows a room's opening, reading included, and the engine works the opening
// out again when the learner sends. Whether a room shows its reading depends on what other visits have stored, so when
// another visit's check lands between display and send, the same question came back without the reading: the answer was
// admitted, stored and graded as the learner's own work although the reading was on their screen. A grade already in
// flight when this visit opened stores a check stamped before it opened, so the visit's open time alone cannot tell.
async function readingRoom(run) {
	const partial = JSON.stringify({ roomId: 'rights-objection', kind: 'recall', unprompted: true, aided: false, result: 'partial' });
	await fixture(() => partial, async ({ options, settle }) => {
		const { Hono } = await import('hono');
		const { mountBrowserBridge } = await import('../src/server/durable/browser-bridge.ts');
		const { mountPlacementRoute } = await import('../src/server/placement-route.ts');
		const { curatedHomeId } = await import('../src/learning/placement-view.ts');
		const { curatedAtHome } = await import('../src/learning/curated-maps.ts');
		const home = curatedHomeId(owners[0], 'utilitarianism');
		const store = createSqliteSkillMapStore(':memory:');
		const app = new Hono();
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store });
		try {
			mountPlacementRoute(app, { store, snapshot: engine.snapshot, modelFor: async () => ({}) });
			mountBrowserBridge(app, engine, async () => undefined);
			await store.saveMap(home, curatedAtHome(home).map);
			const opened = new Date(Date.now() - 60_000);
			await store.linkMap(id, home, 'rights-objection', opened);
			const shown = (await (await app.request(`/${id}/opening`)).json()).opening;
			assert.ok(shown.reading, 'the screen shows the reading above the question');
			/** Another visit to the room stores a check graded at `at`, while this screen stays open. */
			const otherVisit = async (at) => {
				const other = `${owners[0]}:other`;
				await store.linkMap(other, home, 'rights-objection', new Date(opened.getTime() - 120_000));
				const authored = curatedAtHome(home).checks.get('rights-objection')[0];
				await store.recordCheck(other, { roomId: 'rights-objection', kind: 'recall', result: 'partial', unprompted: true, aided: false,
					submissionId: 'answer-2', callId: 'grade-2', turn: 0, at: at.toISOString(), item: 0, question: authored.prompt });
			};
			/** Sends the answer as the page does and returns the stored check of this visit. */
			const send = async (extra) => {
				const response = await app.request(`/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
					body: JSON.stringify({ kind: 'user', body: 'They saved three by killing one, but he had a right to life.', shown: shown.question, ...extra }) });
				assert.equal(response.status, 202, 'the same question is on the screen, so the answer is admitted');
				for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0]?.outcome; attempt++) await delay(20);
				for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
				const [check] = (await store.checks(id, owners)).filter((entry) => entry.kind !== 'placement');
				assert.ok(check, 'the answer was graded');
				return check;
			};
			await run({ app, opened, shown, otherVisit, send });
			await agree(store, engine, home);
		} finally { await engine.close(); await store.close(); }
	});
}

test('an answer sent under a reading stays helped when another visit is graded after this one opened', async () => {
	await readingRoom(async ({ opened, shown, otherVisit, send }) => {
		await otherVisit(new Date(opened.getTime() + 30_000));
		assert.equal((await send({ shownReading: shown.reading.title })).seenHelp, true, 'the reading was on the screen above the question');
	});
});

test('an answer sent under a reading stays helped when a grade in flight before this visit opened lands before the send', async () => {
	await readingRoom(async ({ opened, shown, otherVisit, send }) => {
		// The other visit's grade started before this visit opened and stored its check after the screen showed the reading.
		await otherVisit(new Date(opened.getTime() - 30_000));
		const check = await send({ shownReading: shown.reading.title });
		assert.equal(check.seenHelp, true, 'the reading was on the screen above the question');
		assert.equal(check.helpFrom, 'reading');
	});
});

test('the page sends the reading it showed with the first answer, and the server refuses a reading with no question', async () => {
	const { ChatRequestCoordinator } = await import('../src/ui/client/conversation.ts');
	const sent = [];
	const conversation = { async send({ message }) { sent.push(message); throw new Error('stop here'); }, async read() { throw new Error('no read'); }, async abort() { return { aborted: false }; } };
	await new ChatRequestCoordinator(conversation, {}).start('An answer.', { shown: 'The question?', shownReading: 'A reading' });
	assert.deepEqual([sent[0].shown, sent[0].shownReading], ['The question?', 'A reading']);
	await readingRoom(async ({ app, shown }) => {
		const response = await app.request(`/${id}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify({ kind: 'user', body: 'An answer.', shownReading: shown.reading.title }) });
		assert.equal(response.status, 400, 'a reading is only ever shown above a question');
	});
});

// Astra's review of structural fix B (2026-12-21): a study room's first message asks for a hint and Cancel stops it. The
// opening question stays on the screen, so the next message answers it: it must keep that question as its step, so the
// journal shows it as a card on the question shown, and the grade and the card agree on the help the learner saw.
test('an answer after a stopped first hint in a study room answers the opening question: same question on the step, the check and the card', async () => {
	const { Hono } = await import('hono');
	const { mountBrowserBridge } = await import('../src/server/durable/browser-bridge.ts');
	const { mountPlacementRoute } = await import('../src/server/placement-route.ts');
	const { mountJournalRoute } = await import('../src/server/journal-route.ts');
	const { curatedHomeId } = await import('../src/learning/placement-view.ts');
	const { curatedAtHome } = await import('../src/learning/curated-maps.ts');
	const { helpedFor } = await import('../src/learning/help.ts');
	const right = JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	const answer = 'It stops at the base case, where the function returns without calling itself again.';
	for (const words of ['Think about the call that does not call itself.', '']) {
		await fixture(() => right, async ({ options, settle }) => {
			const home = curatedHomeId(owners[0], 'recursion');
			const store = createSqliteSkillMapStore(':memory:');
			const app = new Hono();
			const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store });
			try {
				mountPlacementRoute(app, { store, snapshot: engine.snapshot, modelFor: async () => ({}) });
				mountBrowserBridge(app, engine, async () => undefined);
				mountJournalRoute(app, store, engine);
				const post = (path, message) => app.request(`/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(message) });
				const done = async (submissionId) => {
					for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions.find((entry) => entry.id === submissionId)?.outcome; attempt++) await delay(20);
					for (let round = 0; round < 3; round++) { await delay(50); await settle(); }
				};
				await store.saveMap(home, curatedAtHome(home).map);
				await store.linkMap(id, home, 'base-case', new Date(), 'study');
				const shown = (await (await app.request(`/${id}/opening`)).json()).opening;
				const authored = curatedAtHome(home).checks.get('base-case');
				assert.equal(shown.question, authored[0].prompt);
				let release;
				heldTutorReply = { words, until: new Promise((resolve) => { release = resolve; }) };
				const { submissionId: hint } = await (await post(id, { kind: 'user', body: 'Can I get a hint?', shown: shown.question })).json();
				const visible = () => engine.snapshot(id).then((state) => state.messages.some((message) => message.role === 'assistant' && message.submissionId === hint));
				for (let attempt = 0; words && attempt < 500 && !(await visible()); attempt++) await delay(20);
				if (!words) await delay(200);
				assert.equal((await (await post(`${id}/abort`, { submissionId: hint })).json()).aborted, true);
				release();
				await done(hint);
				const { submissionId: answered } = await (await post(id, { kind: 'user', body: answer })).json();
				await done(answered);
				const step = (await engine.snapshot(id)).submissions.find((entry) => entry.id === answered).step;
				assert.equal(step?.kind === 'room-next' ? step.open.question : undefined, shown.question, 'the answer keeps the question the screen showed');
				const [check] = (await store.checks(id, owners)).filter((each) => each.kind !== 'placement');
				assert.equal(check?.submissionId, answered, 'the answer is graded');
				assert.equal(check.item, 0, 'the record names the opening question');
				assert.equal(helpedFor('roomCredit', check), Boolean(words), words ? 'hint words that showed are help' : 'a hint that showed nothing is no help');
				const { journal } = await (await app.request(`/${encodeURIComponent(home)}/journal`)).json();
				const entry = journal.rooms.flatMap((each) => each.entries).find((each) => each.words === answer);
				assert.equal(entry?.card?.question, authored[check.item].prompt, 'the card shows the question the record graded');
				assert.equal(entry.card.helpShown, words ? true : undefined, 'the card shows the same help the grade counted');
				await agree(store, engine, home);
			} finally { heldTutorReply = undefined; await engine.close(); await store.close(); }
		});
	}
});

// Astra's audit of PR 635: before that fix, the answer after a stopped first hint was stored with no step, and the tutor
// went on to ask its own question. That answer closed the opening question: the next answer must not be keyed to it.
test('a stopped first hint stored before the fix does not reopen its question past the answer that was stored with no step', async () => {
	const { openFixedQuestion } = await import('../src/learning/step.ts');
	const opening = { question: 'What must it check first?', keyIdeas: ['a base case'] };
	const help = { kind: 'room-help', roomTitle: 'Base case', open: opening };
	const said = (submissionId, role, text) => ({ role, submissionId, text });
	const stopped = { id: '1', text: 'Can I get a hint?', outcome: 'aborted', step: help };
	assert.deepEqual(openFixedQuestion({ submissions: [stopped], messages: [said('1', 'user', 'Can I get a hint?')] }), opening,
		'after the stopped hint the opening question is still open');
	const failed = { id: '2', text: 'Another hint?', outcome: 'failed', step: help };
	assert.deepEqual(openFixedQuestion({ submissions: [stopped, failed], messages: [] }), opening, 'and stays open across more stopped tries');
	const legacy = { id: '3', text: 'It returns at n == 0.', outcome: 'completed' };
	assert.equal(openFixedQuestion({ submissions: [stopped, failed, legacy], messages: [said('3', 'assistant', 'Right. Now, what does the stack hold?')] }), undefined,
		'the answer stored with no step closed it');
});
