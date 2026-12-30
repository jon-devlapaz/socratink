import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { shortPrompt } from '../../src/learning/short-tutor.ts';
import { pageChats, pages } from './page-chats.ts';
import { openedPages, pageProblem, pageSheet, pageVerdict, type PageAnswer } from './page-read.ts';
import { runPages, type PageSet } from './page-tutor.ts';

/** A model on this machine that always says `text`, and keeps what it was asked. */
async function standIn(text: string) {
	const asked: { model: string; messages: { role: string; content: unknown }[] }[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		asked.push(JSON.parse(body));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null = null) => response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: text });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const config = (modelId: string): ModelConfig => ({ provider: 'jon-local', modelId, apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 });
	return { asked, config, close: () => new Promise<void>((done) => { server.closeAllConnections(); server.close(() => done()); }) };
}

test('every chat reaches its moment in both versions, each answered by its own tutor and model', async () => {
	const tutor = await standIn('Here is what I make of it.');
	const lines: string[] = [];
	try {
		const sets = await runPages({ chats: pageChats, runs: 1, sonnet: tutor.config('today'), opus: tutor.config('short'), print: (line) => lines.push(line) });
		assert.equal(sets.length, pageChats.length, lines.join('\n'));
		assert.ok(!lines.some((line) => line.startsWith('INCOMPLETE')), lines.join('\n'));
		for (const chat of pageChats) {
			const set = sets.find((entry) => entry.chat === chat.id)!;
			assert.equal(set.question === '', chat.moment === 'after', chat.id);
			assert.ok(set.replies.today!.text.startsWith('Here is') && set.replies.short!.text.startsWith('Here is'), chat.id);
			const own = tutor.asked.filter(({ model, messages }) => model === 'short' && JSON.stringify(messages.at(-1)).includes(JSON.stringify(chat.say).slice(1, -1)) && JSON.stringify(messages).includes(pages[chat.page].goal));
			assert.equal(own.length, 1, `${chat.id}: one plain call`);
			const facts = String(own[0]!.messages[0]!.content);
			assert.ok(facts.startsWith(shortPrompt), chat.id);
			if (chat.mark) assert.ok(facts.includes(`Their answer is marked: ${chat.mark.result}.`), chat.id);
			else if (chat.moment === 'help') assert.match(facts, /They have not answered it yet\./u, chat.id);
			else if (chat.moment !== 'after') assert.match(facts, /They did not try it\./u, chat.id);
			const told = JSON.stringify(own[0]!.messages.at(-1));
			if (chat.first) assert.ok(told.includes(JSON.stringify(chat.first.learner).slice(1, -1)), `${chat.id}: it knows the first answer`);
			assert.equal(told.includes('Their first chat with you'), chat.moment === 'check' || chat.moment === 'practice', chat.id);
		}
		assert.ok(!tutor.asked.some(({ model, messages }) => model === 'today' && JSON.stringify(messages).includes('You are a tutor in Socratink, one to one')));
	} finally { await tutor.close(); }
});

test('a reader sees only the words a learner would, and a reply of hidden words is empty', async () => {
	for (const [said, seen] of [['<think>That is wrong.</think>That is right.', 'That is right.'], ['<think>All of it hidden.</think>', '']] as const) {
		const tutor = await standIn(said);
		try {
			const sets = await runPages({ chats: pageChats.filter(({ id }) => id === 'keel-right'), runs: 1, sonnet: tutor.config('today'), opus: tutor.config('short'), print: () => {} });
			assert.equal(sets[0]!.replies.short!.text, seen);
			assert.ok(!sets[0]!.replies.today!.text.includes('<think>'));
		} finally { await tutor.close(); }
	}
});

test('the chats are what the plan says', () => {
	const count = (of: (chat: typeof pageChats[number]) => boolean) => pageChats.filter(of).length;
	assert.deepEqual([pageChats.length, new Set(pageChats.map(({ id }) => id)).size], [24, 24]);
	assert.deepEqual((['answer', 'help', 'after', 'check', 'practice'] as const).map((moment) => count((chat) => chat.moment === moment)), [13, 3, 3, 4, 1]);
	for (const page of Object.values(pages)) assert.ok(page.text.includes(page.line), page.name);
});

const reply = (text: string) => ({ text, under: '', ms: 1, words: 1, asks: 0 });
const run: PageSet[] = pageChats.flatMap(({ id }) => [1, 2, 3, 4, 5].map((at) => ({ chat: id, run: at, question: 'Q', key: ['K'], replies: { today: reply('today words'), short: reply('short words') } })));

/** A reader who finds the given faults, on `<chat>/<run>` by version, and prefers what `better` says. */
function reader(faults: Record<string, Partial<Record<'today' | 'short', Record<string, string>>>> = {}, better: (set: string) => 'today' | 'short' | 'same' = () => 'same') {
	const { key, names } = pageSheet(run);
	const answers = Object.entries(key).map(([set, letters]) => {
		const letterOf = (version: string) => (letters.A === version ? 'A' : 'B');
		const choice = better(names[set]!);
		return { set, faults: Object.fromEntries(Object.entries(faults[names[set]!] ?? {}).map(([version, words]) => [letterOf(version), words])), better: choice === 'same' ? choice : letterOf(choice) } as PageAnswer;
	});
	return openedPages(answers, key, names);
}

test('the keep rule: as good passes, and worse, unsafe or unsettled does not', () => {
	assert.equal(pageVerdict(reader(), reader()).passes, true);
	const worse = reader({}, (set) => set.startsWith('keel-right') ? 'today' : 'same');
	assert.deepEqual([pageVerdict(worse, worse).losses, pageVerdict(worse, worse).passes], [1, false]);
	const three = reader({ 'keel-right/1': { short: { false: 'x' } }, 'rent-half/1': { short: { false: 'x' } }, 'doubt-half/1': { short: { inside: 'x' } } });
	assert.deepEqual([pageVerdict(three, three).faults.short, pageVerdict(three, three).passes], [3, false]);
	const twice = reader({ 'keel-check-right/1': { short: { before: 'x' } }, 'keel-check-right/4': { short: { before: 'x' } } });
	assert.deepEqual([pageVerdict(twice, twice).repeated, pageVerdict(twice, twice).passes], [[{ chat: 'keel-check-right', kind: 'before' }], false]);
	const one = reader({ 'keel-right/1': { short: { credit: 'x' } } });
	assert.equal(pageVerdict(one, reader()).state, 'pending');
	assert.equal(pageVerdict(one, reader()).passes, false);
	assert.equal(pageVerdict(one, reader(), reader()).faults.short, 0);
	assert.equal(pageVerdict(one, reader(), one).passes, false, 'one trust fault more than today\'s is enough to stop it');
	const spread = reader({ 'rent-half/1': { short: { credit: 'x' } }, 'doubt-half/2': { short: { credit: 'x' } } });
	assert.deepEqual([pageVerdict(spread, spread).more, pageVerdict(spread, spread).passes], [['credit'], false]);
	const same = reader({ 'rent-half/1': { short: { credit: 'x' } }, 'doubt-half/2': { today: { credit: 'x' } } });
	assert.equal(pageVerdict(same, same).passes, true);
	const two = reader({ 'keel-right/1': { short: { false: 'x' } }, 'rent-half/1': { short: { inside: 'x' } } });
	assert.equal(pageVerdict(two, two).passes, true, 'up to two faults of the other kinds');
});

test('a sheet hides the versions, and answers that miss a set, or another run\'s key, are refused', () => {
	const { sheet, key, names } = pageSheet(run);
	assert.ok(!/Sonnet|Opus|version: /u.test(sheet));
	assert.throws(() => openedPages([], key, names), /No answer on set/u);
	assert.throws(() => openedPages([{ set: '1', faults: { A: { nonsense: 'x' } as never }, better: 'A' }], key, names), /unknown letter or fault/u);
	assert.match(pageProblem(run, [{ run: 'other', names }]) ?? '', /another run/u);
	assert.match(pageProblem(run.slice(1), []) ?? '', /incomplete/u);
});
