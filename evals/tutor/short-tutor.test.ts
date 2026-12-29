import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { shortChats, type ShortChat } from './short-chats.ts';
import { opened, setName, setsIn, sheetFor, verdict, type Answer } from './short-read.ts';
import { openIn, runShort, shortPrompt, shortRequest, openToday, versions, type ShortSet, type Version } from './short-tutor.ts';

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
		assert.match(short.systemPrompt, /marked: half right\. Missing: the false-alarm rate/u);
		assert.ok(!('tools' in short));
		assert.equal(openIn(moment.step).keyIdeas.every((idea) => short.systemPrompt.includes(idea)), true);
	} finally { await today.close(); await tutor.close(); }
});

test('a hint keeps the same question open, and a reply kept behind See it is read after the press', async () => {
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
		assert.equal(pressed.reply.card, true);
		assert.match(pressed.reply.text, /^The search is only the first half/u);
	} finally { await today.close(); await todayKept.close(); await hinting.close(); await kept.close(); }
});

const reply = (text: string) => ({ text, under: '', ms: 1, words: 1 });
const sets: ShortSet[] = shortChats.flatMap(({ id }) => [1, 2, 3, 4, 5].map((run) => ({ chat: id, run, question: 'Q', key: ['K'], replies: { today: reply('one'), short: reply('two'), todayOpus: reply('three'), shortOpus: reply('four') } })));

/** A reader who puts versions in the order `rank` gives for a set, and finds the faults `bad` names. */
function reader(rank: (chat: ShortChat, run: number) => Version[][], bad: (chat: string, run: number, version: Version) => boolean = () => false) {
	const { key, names } = sheetFor(sets);
	const answers: Answer[] = Object.entries(key).map(([set, own]) => {
		const [chat, run] = names[set]!.split('/') as [string, string];
		const letter = (version: Version) => (['A', 'B', 'C', 'D'] as const).find((each) => own[each] === version)!;
		return { set, order: rank(chatNamed(chat), Number(run)).map((tie) => tie.map(letter)), faults: Object.fromEntries(versions.filter((version) => bad(chat, Number(run), version)).map((version) => [letter(version), 'words'])) };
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

test('a fault in three of five replies to one chat stops it, though the total is within the limit', () => {
	const bad = (chat: string, run: number, version: Version) => version === 'short' && chat === 'cabs-wrong' && run <= 3;
	const result = verdict(reader(level, bad), reader(level, bad));
	assert.equal(result.faults.short, 3);
	assert.deepEqual(result.short.worse, ['cabs-wrong']);
	assert.equal(result.short.passes, false);
	assert.equal(result.pick, 'shortOpus');
});

test('a fault only one reader found counts only when the third finds it too, and readers who differ too often settle nothing', () => {
	const bad = (_chat: string, run: number, version: Version) => version === 'shortOpus' && run === 1;
	const one = verdict(reader(level, bad), reader(level));
	assert.deepEqual([one.faults.shortOpus, one.unsettled], [0, 24]);
	assert.equal(verdict(reader(level, bad), reader(level), reader(level, bad)).faults.shortOpus, 24);
	const apart = verdict(reader(level, (_chat, _run, version) => version !== 'today'), reader(level));
	assert.equal(apart.usable, false);
	assert.equal(apart.pick, undefined);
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
	assert.throws(() => opened([whole, { set: '2', faults: {}, order: [['A'], ['A', 'B']] }], key, names), /once/u);
});
