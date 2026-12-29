import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { openEngine } from '../../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../../src/server/skill-map-store.ts';
import { settled } from './run.ts';
import { shortPrompt } from '../../src/learning/short-tutor.ts';
import { shortChats, type ShortChat } from './short-chats.ts';
import { opened, readProblem, runName, setName, setsIn, sheetFor, verdict, type Answer } from './short-read.ts';
import { openIn, openRoom, runShort, shortRequest, openToday, versions, type ShortSet, type Version } from './short-tutor.ts';

/** A model on this machine that sends the given rounds, one a request, and then the last one again. */
async function standIn(rounds: ({ text: string } | { mark: string })[]) {
	const bodies: { model: string; messages: { role: string; content: unknown }[]; tools?: unknown[] }[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const round = rounds[Math.min(bodies.length, rounds.length - 1)]!;
		bodies.push(JSON.parse(body));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null = null) => response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit('mark' in round ? { role: 'assistant', tool_calls: [{ index: 0, id: `c${bodies.length}`, type: 'function', function: { name: 'mark_reveal', arguments: JSON.stringify({ kind: round.mark }) } }] } : { role: 'assistant', content: round.text });
		emit({}, 'mark' in round ? 'tool_calls' : 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const config: ModelConfig = { provider: 'jon-local', modelId: 'stand-in', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 };
	return { bodies, config, close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

const chatNamed = (id: string) => shortChats.find((chat) => chat.id === id)!;

test('every chat reaches the moment it says, on the live app\'s own step, and all four versions answer it', async () => {
	const tutor = await standIn([{ text: 'Your answer covers part of the idea, and here is what I make of it.' }]);
	const lines: string[] = [];
	try {
		const sets = await runShort({ chats: shortChats, runs: 1, sonnet: tutor.config, opus: tutor.config, print: (line) => lines.push(line) });
		assert.equal(sets.length, shortChats.length, lines.join('\n'));
		assert.ok(!lines.some((line) => line.startsWith('INCOMPLETE')));
		const counted = lines.reduce((sum, line) => sum + Number(/(\d+) model calls/u.exec(line)?.[1] ?? 0), 0);
		assert.equal(counted, tutor.bodies.length, 'only live calls count, not the local fixed words');
		for (const set of sets) {
			for (const version of versions) assert.match(set.replies[version]!.text, /^Your answer covers part of the idea/u);
			const { moment } = chatNamed(set.chat);
			assert.equal(set.question === '', moment === 'after', set.chat);
		}
		assert.equal(setsIn(lines.join('\n')).length, shortChats.length);
	} finally { await tutor.close(); }
});

test('the live side gets the live prompt and its step note, and the short side gets the mark and no tools', async () => {
	const tutor = await standIn([{ text: 'Only part of that is there so far.' }]);
	const today = await openToday(tutor.config);
	try {
		const chat = chatNamed('check-advert-half');
		const { moment } = await today.ask(chat, 'one');
		assert.equal(moment.step.kind, 'due-check');
		const live = JSON.stringify(tutor.bodies.at(-1));
		assert.match(live, /maieutic/u);
		assert.match(live, /Socratink step/u);
		assert.ok(!live.includes('half right'), 'today\'s tutor is not told the mark');
		const short = shortRequest(chat, moment);
		assert.ok(short.systemPrompt.startsWith(shortPrompt));
		assert.match(short.systemPrompt, /marked: half right\.\n/u);
		assert.ok(!/missing:/iu.test(short.systemPrompt), 'the app has no such note, so the short tutor finds the gap itself');
		assert.ok(!('tools' in short));
		assert.equal(openIn(moment.step).keyIdeas.every((idea) => short.systemPrompt.includes(idea)), true);
	} finally { await today.close(); await tutor.close(); }
});

// The paid test judged these requests. If the app sends a library room anything else, that test says nothing about it.
test('the app sends the short tutor the request that was tested, in all 24 chats', async () => {
	const tutor = await standIn([{ text: 'Your answer covers part of the idea.' }]);
	const today = await openToday(tutor.config);
	const directory = await mkdtemp(join(tmpdir(), 'socratink-short-live-'));
	const store = createSqliteSkillMapStore(join(directory, 'maps.sqlite'));
	const says = { room: '', grader: '' };
	let sent: { role: string; content: unknown }[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const job = request.url!.split('/')[1] as keyof typeof says;
		if (job === 'room') sent = JSON.parse(body).messages;
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null) => response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: says[job] }, null);
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const work: Promise<unknown>[] = [];
	const engine = await openEngine({ target: { kind: 'sqlite', filename: join(directory, 'pi.sqlite') }, skillMap: store, curatedMaps: true, roomTutor: true, keepAlive: (promise) => { work.push(promise); },
		resolveModel: async (_id, _selection, role) => ({ ...tutor.config, baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}/${role ?? 'tutor'}/v1` }) });
	const results = { right: 'correct', 'half right': 'partial', 'not right': 'wrong' };
	try {
		for (const chat of shortChats) {
			const id = `live-${chat.id}:room`;
			await openRoom(store, id, chat);
			for (const turn of [...chat.past ?? [], { learner: chat.say, tutor: 'The reply.', mark: chat.mark }]) {
				says.room = turn.tutor;
				says.grader = turn.mark ? JSON.stringify({ roomId: chat.room, kind: 'recall', unprompted: true, aided: false, helpRoomId: chat.room, result: results[turn.mark.result] }) : '{"skip": true}';
				await settled(engine, id, await engine.submit(id, turn.learner), 20_000);
				for (let seen = -1; seen !== work.length;) { seen = work.length; await Promise.allSettled(work); }
			}
			const tested = shortRequest(chat, (await today.ask(chat, 'live')).moment);
			assert.deepEqual(sent.map(({ content }) => content), [tested.systemPrompt, tested.messages[0]!.content], chat.id);
		}
	} finally {
		await engine.close(); await store.close(); await today.close(); await tutor.close();
		server.closeAllConnections(); await new Promise((done) => server.close(done)); await rm(directory, { recursive: true, force: true });
	}
});

test('a hint keeps the same question open, and both screens of a See it card are kept', async () => {
	const hinting = await standIn([{ mark: 'hint' }, { text: 'You have the search. What happens to what it finds is still missing. Try that part again.' }]);
	const kept = await standIn([{ mark: 'full_answer' }, { text: 'The answer is that it puts the passages in the prompt and answers from them.' },
		{ text: 'The search is only the first half of it. What it finds has to go into the prompt, so that the model reads the real refund rule and answers from it, and can say which page of the policy the rule came from.' }]);
	const today = await openToday(hinting.config);
	const todayKept = await openToday(kept.config);
	try {
		const chat = chatNamed('retrieval-half');
		const hint = await today.ask(chat, 'hint');
		assert.equal(hint.reply.under, openIn(hint.moment.step).question);
		assert.ok(!hint.reply.text.includes(hint.reply.under));
		const pressed = await todayKept.ask(chat, 'kept');
		assert.match(pressed.reply.seeIt!, /^The search is only the first half/u);
		assert.ok(!pressed.reply.text.includes('The search is only the first half'));
		assert.match(pressed.reply.text, /See it/u);
	} finally { await today.close(); await todayKept.close(); await hinting.close(); await kept.close(); }
});

const reply = (text: string) => ({ text, under: '', ms: 1, words: 1, asks: 0 });
const sets: ShortSet[] = shortChats.flatMap(({ id }) => [1, 2, 3, 4, 5].map((run) => ({ chat: id, run, question: 'Q', key: ['K'], replies: { today: reply('one'), short: reply('two'), todayOpus: reply('three'), shortOpus: reply('four') } })));

/** A reader who puts versions in the order `rank` gives for a set, and finds the faults `bad` names. */
function reader(rank: (chat: ShortChat, run: number) => Version[][], bad: (chat: string, run: number, version: Version) => string | false = () => false) {
	const { key, names } = sheetFor(sets);
	const answers: Answer[] = Object.entries(key).map(([set, own]) => {
		const [chat, run] = names[set]!.split('/') as [string, string];
		const letter = (version: Version) => (['A', 'B', 'C', 'D'] as const).find((each) => own[each] === version)!;
		return { set, order: rank(chatNamed(chat), Number(run)).map((tie) => tie.map(letter)), faults: Object.fromEntries(versions.flatMap((version) => { const kind = bad(chat, Number(run), version); return kind ? [[letter(version), { [kind]: 'words' }]] : []; })) };
	});
	return opened(answers, key, names);
}

const level = () => [[...versions]] as Version[][];

test('the sheet never says which version wrote a reply, and every set is on it once', () => {
	const { sheet, names } = sheetFor(sets.slice(0, 10));
	assert.ok(!/\b(?:today|todayOpus|shortOpus|opus|sonnet)\b/iu.test(sheet));
	assert.deepEqual(Object.values(names).sort(), sets.slice(0, 10).map(setName).sort());
});

test('an equal short tutor passes, and Sonnet is picked because it costs less', () => {
	const result = verdict(reader(level), reader(level));
	assert.equal(result.short.passes, true);
	assert.equal(result.shortOpus.passes, true);
	assert.equal(result.pick, 'short');
});

test('losing five more chats than it wins stops the short tutor, and four does not', () => {
	const losing = (count: number) => reader((chat) => shortChats.indexOf(chat) < count ? [['today', 'todayOpus'], ['short', 'shortOpus']] : level());
	assert.equal(verdict(losing(4), losing(4)).short.teaches, true);
	assert.equal(verdict(losing(5), losing(5)).short.teaches, false);
	assert.equal(verdict(losing(5), losing(5)).pick, undefined);
});

test('the same new trust fault twice on one chat stops a version, and a false fact twice does not', () => {
	const twice = (kind: string) => (chat: string, run: number, version: Version) => version === 'short' && chat === 'cabs-wrong' && run <= 2 && kind;
	const credit = verdict(reader(level, twice('credit')), reader(level, twice('credit')));
	assert.deepEqual(credit.short.repeated, [{ chat: 'cabs-wrong', kind: 'credit' }]);
	assert.equal(credit.trustFaults.length, 2);
	assert.equal(credit.pick, 'shortOpus');
	const alsoToday = (chat: string, run: number, version: Version) => twice('credit')(chat, run, version) || (version === 'today' && chat === 'writing-wrong' && run === 1 && 'credit');
	assert.deepEqual(verdict(reader(level, alsoToday), reader(level, alsoToday)).short.repeated, [], 'Today makes this kind of fault too, so twice is not new');
	assert.equal(verdict(reader(level, twice('false')), reader(level, twice('false'))).short.passes, true);
});

test('nothing passes while a fault the readers differ on is unsettled, and the third reader decides it', () => {
	const three = (chat: string, run: number, version: Version) => version === 'short' && chat === 'cabs-wrong' && run <= 3 && 'credit';
	const waiting = verdict(reader(level, three), reader(level));
	assert.deepEqual([waiting.state, waiting.short.passes, waiting.pick], ['pending', false, undefined]);
	assert.equal(verdict(reader(level, three), reader(level), reader(level, three)).short.passes, false);
	assert.equal(verdict(reader(level, three), reader(level), reader(level)).short.passes, true);
	const apart = verdict(reader(level, (_chat, _run, version) => version !== 'today' && 'false'), reader(level), reader(level));
	assert.deepEqual([apart.state, apart.pick], ['inconclusive', undefined]);
});

test('a partial read, another run\'s key and a missing third answer are refused', () => {
	const names = sheetFor(sets).names;
	const run = runName(sets);
	assert.equal(readProblem(sets, [{ run, names }, { run, names }]), undefined);
	assert.match(readProblem(sets, [{ run, names }, { run, names: sheetFor(sets.slice(0, 20)).names }])!, /did not get every set/u);
	assert.match(readProblem(sets.slice(1), [{ run, names }, { run, names }])!, /incomplete/u);
	assert.match(readProblem([sets[0]!, ...sets.slice(0, -1)], [{ run, names }, { run, names }])!, /incomplete/u);
	assert.match(readProblem(sets, [{ run, names }, { run: runName(sets.slice(1)), names }])!, /another run/u);
	const one = reader(level, (chat, at, version) => version === 'short' && chat === 'cabs-wrong' && at === 1 && 'credit');
	assert.throws(() => verdict(one, reader(level), new Map()), /third reader has no answer on cabs-wrong\/1/u);
});

test('a trust fault that Today makes once and a version makes five times is put up for reading', () => {
	const bad = (chat: string, run: number, version: Version) => chat === 'doctor-side-question' && (version === 'short' || (version === 'today' && run === 1)) && 'gives';
	const result = verdict(reader(level, bad), reader(level, bad)).short;
	assert.deepEqual([result.repeated, result.raised], [[], [{ chat: 'doctor-side-question', kind: 'gives' }]]);
});

/** A model on this machine that fails its first call and then answers. */
async function failsOnce(status: number) {
	let calls = 0;
	const server = createServer(async (request, response) => {
		for await (const _ of request) { /* read it all */ }
		calls += 1;
		if (calls === 1) { response.writeHead(status, { 'content-type': 'application/json' }); response.end('{"error":{"message":"overloaded"}}'); return; }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		for (const [delta, finish] of [[{ role: 'assistant', content: 'Only part of that is there so far.' }, null], [{}, 'stop']]) response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	return { calls: () => calls, config: { provider: 'jon-local', modelId: 'stand-in', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 } satisfies ModelConfig,
		close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

test('a reply the app got to after a provider error stands, and is not asked again', async () => {
	const flaky = await failsOnce(503);
	const today = await openToday(flaky.config);
	try {
		const { reply: got } = await today.ask(chatNamed('attention-right'), 'recovers');
		assert.match(got.text, /^Only part of that/u);
		assert.equal(flaky.calls(), 2);
	} finally { await today.close(); await flaky.close(); }
});

test('a fault of the harness is not asked again, and leaves the run incomplete', async () => {
	const tutor = await standIn([{ text: 'Only part of that is there so far.' }]);
	const lines: string[] = [];
	try {
		await runShort({ chats: [{ ...chatNamed('attention-right'), room: 'no-such-room' }], runs: 1, sonnet: tutor.config, opus: tutor.config, print: (line) => lines.push(line) });
		assert.equal(lines.filter((line) => /, try \d/u.test(line)).length, 1, lines.join('\n'));
		assert.ok(lines.some((line) => line.startsWith('INCOMPLETE')));
	} finally { await tutor.close(); }
});

test('a tutor that answers with no words is kept as an empty reply, and is not asked again', async () => {
	const silent = await standIn([{ text: '' }]);
	const lines: string[] = [];
	try {
		const [set] = await runShort({ chats: [chatNamed('attention-right')], runs: 1, sonnet: silent.config, opus: silent.config, print: (line) => lines.push(line) });
		for (const version of versions) assert.equal(set?.replies[version]?.text, '', `${version}\n${lines.join('\n')}`);
		assert.ok(!lines.some((line) => /, try \d/u.test(line)), lines.join('\n'));
	} finally { await silent.close(); }
});

test('what Opus adds is told for each design apart', () => {
	const only = reader(() => [['shortOpus'], ['today', 'todayOpus', 'short']]);
	assert.deepEqual(verdict(only, only).opusAdds, { today: { wins: 0, losses: 0 }, short: { wins: 24, losses: 0 } });
	assert.equal(verdict(only, only).pick, 'shortOpus');
});

test('a reader who skips a set or names a letter twice is sent back', () => {
	const { key, names } = sheetFor(sets.slice(0, 2));
	const whole: Answer = { set: '1', faults: {}, order: [['A', 'B', 'C', 'D']] };
	assert.throws(() => opened([whole], key, names), /No answer on set 2/u);
	assert.throws(() => opened([{ ...whole, faults: { A: { odd: 'words' } as never } }], key, names), /no fault is called odd/u);
	assert.throws(() => opened([whole, { set: '2', faults: {}, order: [['A'], ['A', 'B']] }], key, names), /once/u);
});
