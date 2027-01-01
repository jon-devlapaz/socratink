import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { goalGivesKey } from '../../src/learning/page-goals.ts';
import { shortPrompt } from '../../src/learning/short-tutor.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { openedOpening, openingSheet, openingVerdict } from './opening-read.ts';
import { openingChats, openingPages, runOpening } from './opening-tutor.ts';
import { pageProblem, type PageAnswer } from './page-read.ts';
import type { PageSet, PageVersion } from './page-tutor.ts';

test('every chat reaches its moment in both versions, and only the candidate opens on the short tutor', async () => {
	const asked: { model: string; messages: { content: unknown }[] }[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		asked.push(JSON.parse(body));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish_reason: string | null = null) => response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
		emit({ role: 'assistant', content: 'Here is what I make of it.' });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const config = (modelId: string): ModelConfig => ({ provider: 'jon-local', modelId, apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 });
	const lines: string[] = [];
	try {
		const sets = await runOpening({ runs: 1, sonnet: config('today'), opus: config('short'), print: (line) => lines.push(line) });
		assert.equal(sets.length, openingChats.length, lines.join('\n'));
		assert.ok(!lines.some((line) => line.startsWith('INCOMPLETE')), lines.join('\n'));
		const opened = (model: string) => asked.filter((call) => call.model === model).map(({ messages }) => String(messages[0]!.content).startsWith(shortPrompt));
		const reveals = asked.filter((call) => call.model === 'short' && String(call.messages[0]!.content).includes('They pressed See it.'));
		assert.equal(reveals.length, openingChats.filter(({ moment }) => moment === 'taught').length);
		assert.deepEqual([opened('short').length - reveals.length, opened('short').every(Boolean), opened('today').some(Boolean)], [openingChats.length, true, false]);
	} finally { server.closeAllConnections(); await new Promise<void>((done) => { server.close(() => done()); }); }
});

test('the chats are what the plan says, on pages whose goals the app would keep', () => {
	assert.equal(new Set(openingChats.map(({ id }) => id)).size, 20);
	assert.deepEqual((['goal', 'try', 'ask', 'stuck', 'taught'] as const).map((moment) => openingChats.filter((chat) => chat.moment === moment).length), [5, 5, 5, 3, 2]);
	for (const { goal, line, text, name } of Object.values(openingPages)) assert.ok(text.includes(line) && !goalGivesKey(goal, line) && goal.length <= 80, name);
});

const reply = (text: string, asks: number) => ({ text, under: '', ms: 1, words: text.split(' ').length, asks });
const run = (first = 'What do you think happens?'): PageSet[] => openingChats.flatMap(({ id, moment }) => [1, 2, 3, 4, 5].map((at) => ({ chat: id, run: at, question: 'Q', key: ['K'],
	replies: { today: reply('- one part\n- another part', 1), short: moment === 'goal' ? reply(first, 1) : reply('Yes.', 0) } })));
function reader(faults: Record<string, Partial<Record<PageVersion, Record<string, string>>>> = {}, better: PageVersion | 'same' = 'same') {
	const { key, names } = openingSheet(run());
	return openedOpening(Object.entries(key).map(([set, letters]) => {
		const letterOf = (version: string) => (letters.A === version ? 'A' : 'B');
		return { set, faults: Object.fromEntries(Object.entries(faults[names[set]!] ?? {}).map(([version, words]) => [letterOf(version), words])), better: better === 'same' ? better : letterOf(better) } as PageAnswer;
	}), key, names);
}
const spread = (version: PageVersion, kind: string, count: number) => Object.fromEntries(openingChats.slice(0, count).map(({ id }) => [`${id}/1`, { [version]: { [kind]: 'x' } }]));
const passes = (one: ReturnType<typeof reader>, sets = run()) => openingVerdict(sets, one, one).passes;

test('the keep rule', () => {
	assert.equal(passes(reader()), true);
	assert.equal(passes(reader({}, 'today')), false, 'it helps less');
	assert.equal(passes(reader(spread('short', 'before', 3))), false, 'it promises what does not come');
	assert.equal(passes(reader(spread('short', 'gives', 1))), false, 'one trust fault more than today');
	const both = Object.fromEntries(openingChats.slice(0, 3).map(({ id }) => [`${id}/1`, { today: { before: 'x' }, short: { false: 'x' } }]));
	assert.equal(passes(reader(both)), false, 'today\'s promised course buys the candidate no faults of its own');
	assert.equal(passes(reader(), run('- one part\n- another part\nWhat do you think?')), false, 'its first replies list topics');
	assert.equal(openingVerdict(run(), reader(spread('short', 'false', 1)), reader()).passes, false, 'unsettled');
});

test('a sheet hides the versions, and an incomplete run is refused', () => {
	const { sheet, names } = openingSheet(run());
	assert.ok(!/Sonnet|Opus|shortOpening/u.test(sheet));
	assert.match(pageProblem(run().slice(1), [{ run: 'x', names }], openingChats) ?? '', /incomplete/u);
});
