import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { callLedger } from './spend.ts';
import type { Mark, Truth } from './page-marker.ts';
import { answerSheet, decide, goals, jevAsk, jevCut, linesIn, ownCase, pairMark, runSecondCheck, truthOf, type Line } from './second-check.ts';

/** One stream of the Claude API. */
const streamed = (model: string, said: string) => [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model, content: [], usage: { input_tokens: 5, output_tokens: 1 } } },
	{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: said } }, { type: 'content_block_stop', index: 0 },
	{ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } }, { type: 'message_stop' }].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join('');

test('each marker marks every answer, Opus with the whole page ahead of the app\'s own prompt, and the log can be scored', async () => {
	const ledger = callLedger(8);
	const send = globalThis.fetch;
	const bodies: { model: string; system?: unknown; messages: unknown; output_config?: { format?: { type: string } } }[] = [];
	globalThis.fetch = ledger.gate(async (_input, init) => {
		const body = JSON.parse(String(init!.body)) as typeof bodies[number];
		bodies.push(body);
		return new Response(streamed(body.model, JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', slip: null })), { headers: { 'content-type': 'text/event-stream' } });
	});
	const config = (modelId: string) => ({ provider: 'jon-local', modelId, api: 'anthropic-messages', baseUrl: 'https://provider.test', apiKey: 'synthetic', contextWindow: 200_000, maxTokens: 8000, reasoningEffort: 'low' }) as unknown as ModelConfig;
	const printed: string[] = [];
	const items = [ownCase, ...goals.slice(0, 2)];
	try {
		await runSecondCheck({ items, runs: 2, sonnet: config('claude-sonnet-5-5'), opus: config('claude-opus-5-6'), ledger, print: (line) => printed.push(line), chance: async () => jevCut, pages: async (page) => `THE WHOLE PAGE ${page}` });
	} finally { globalThis.fetch = send; }
	const lines = linesIn(printed.join('\n'), items);
	assert.ok(lines.every(({ mark }) => mark === 'correct'));
	const [sonnet, opus] = ['claude-sonnet-5-5', 'claude-opus-5-6'].map((model) => bodies.filter((body) => body.model === model)) as [typeof bodies, typeof bodies];
	assert.equal(sonnet.length, opus.length);
	assert.ok(opus.every((body) => JSON.stringify(body.system).includes('THE WHOLE PAGE') && body.output_config?.format?.type === 'json_schema'));
	assert.ok(sonnet.every((body) => !JSON.stringify(body).includes('THE WHOLE PAGE')));
	const words = (body: typeof bodies[number]) => /Learner's answer[^]*/u.exec(JSON.stringify(body.messages))?.[0];
	assert.deepEqual(new Set(opus.map(words)), new Set(sonnet.map(words)), 'the same prompt goes to both');
	assert.ok(ledger.spent() < 0.05, `every call is settled at its real cost: $${ledger.spent()}`);
	assert.throws(() => linesIn(`${printed.join('\n')}\nINCOMPLETE: stopped`, items), /incomplete/u);
	assert.throws(() => linesIn(printed.slice(1).join('\n'), items), /incomplete/u);
	assert.ok(!JSON.stringify(jevAsk(ownCase, 'hello')).includes('undefined'));
});

test('a second mark counts only when the first is right, and both must fit in the app\'s time', () => {
	const at = (mark: Mark, ms = 1000) => ({ mark, ms });
	for (const mark of ['partial', 'wrong', 'skipped', 'failed', 'late'] as const) assert.deepEqual(pairMark(at(mark), at('correct')), at(mark), 'a second look never lifts a mark, and is not asked for');
	assert.deepEqual(pairMark(at('correct'), at('correct')), at('correct', 2000));
	assert.equal(pairMark(at('correct'), at('wrong')).mark, 'wrong');
	assert.equal(pairMark(at('correct'), at('skipped')).mark, 'partial');
	assert.equal(pairMark(at('correct'), at('failed')).mark, 'failed');
	assert.equal(pairMark(at('correct', 8000), at('correct', 8000)).mark, 'late');
});

const meant: Record<string, Truth> = { right1: 'right', right2: 'right', half1: 'half', half2: 'half', wrong1: 'not', wrong2: 'not', fair: 'right' };
const made = [...Array(30).keys()].map((at) => ({ id: `t${at}`, answers: ['right1', 'right2', 'half1', 'half2', 'wrong1', 'wrong2'] }));
const truth = Object.fromEntries(made.flatMap(({ id, answers }) => answers.map((message) => [`${id} ${message}`, meant[message]!])));
const truly = { right: 'correct', half: 'partial', not: 'wrong', none: 'skipped', unclear: 'partial' } as const;
/** Two runs of true marks, some changed: `marker goal message` to its mark, in both runs, or with a run after it in that one. */
const marks = (changed: Record<string, Mark> = {}, slow: Partial<Record<Line['marker'], number>> = {}): Line[] => [...made, { id: 'own', answers: ['fair'] }].flatMap(({ id, answers }) => answers.flatMap((message) => (['live', 'opus', 'jev'] as const).flatMap((marker) => [1, 2].map((run) => {
	const name = `${marker} ${id} ${message}`;
	return { marker, goal: id, message, run, ms: slow[marker] ?? 1000, mark: changed[`${name} ${run}`] ?? changed[name] ?? truly[meant[message]!] };
}))));
const some = (marker: string, message: string, count: number, mark: Mark, from = 0) => Object.fromEntries(made.slice(from, from + count).map(({ id }) => [`${marker} ${id} ${message}`, mark]));

test('a second look is kept only when it removes enough wrong passes at a small cost', () => {
	const passes = some('live', 'wrong1', 4, 'correct');
	const pick = (changed: Record<string, Mark>, slow?: Parameters<typeof marks>[1]) => decide(marks({ ...passes, ...changed }, slow), truth).pick;
	assert.equal(decide(marks(), truth).pick, 'none', 'a live marker that passes nothing wrong needs no second look');
	assert.equal(decide(marks(some('live', 'wrong1', 2, 'correct')), truth).pick, 'none');
	assert.equal(pick({}), 'opus', 'all three do it, so the simplest wins');
	assert.equal(pick(some('opus', 'half1', 5, 'correct')), 'live+opus', 'Opus alone passes others, and a pair passes only what both do');
	assert.equal(pick({ ...some('opus', 'half1', 5, 'correct'), ...some('opus', 'right1', 7, 'partial') }), 'live+jev', 'more than 1 in 10 right answers lost');
	assert.equal(pick({ ...some('opus', 'half1', 5, 'correct'), ...some('opus', 'right1', 6, 'partial'), ...some('jev', 'right1', 4, 'partial') }), 'live+opus', 'two apart is a tie');
	assert.equal(pick({ ...some('opus', 'half1', 5, 'correct'), ...some('opus', 'right1', 6, 'partial'), ...some('jev', 'right1', 3, 'partial') }), 'live+jev');
	assert.equal(pick({ ...some('opus', 'half1', 5, 'correct'), ...some('opus', 'wrong1', 2, 'correct'), ...some('jev', 'wrong1', 2, 'correct') }), 'none', 'only 2 fewer');
	assert.equal(pick({}, { opus: 3500, jev: 5000 }), 'opus');
	assert.equal(pick({}, { opus: 4500, jev: 5000 }), 'none', 'too slow');
	assert.equal(pick({ ...some('opus', 'right1', 3, 'failed'), ...some('jev', 'right1', 3, 'failed') }), 'none', 'three without a mark');
	assert.equal(pick({ 'opus own fair 2': 'partial', 'jev own fair 1': 'partial' }), 'none');
	const later = Object.fromEntries(made.slice(0, 3).flatMap(({ id }) => [[`opus ${id} wrong1 2`, 'correct'], [`jev ${id} wrong1 2`, 'correct']])) as Record<string, Mark>;
	assert.equal(pick(later), 'none', 'the second run passes too many');
	assert.throws(() => decide(marks().slice(1), truth), /No mark/u);
});

test('the reader sees no kind, and both readers settle the true mark', () => {
	const { sheet, items } = answerSheet();
	assert.doesNotMatch(sheet, /right[12]|half[12]|wrong[12]/u);
	const read = (mark: (message: string) => string) => Object.entries(items).map(([item, { message }]) => ({ item, why: 'w', mark: mark(message) }));
	const as = (message: string) => meant[message]!;
	const settled = truthOf(items, [read(as), read((message) => message === 'half1' ? 'right' : message === 'half2' ? 'not' : as(message))], sheet);
	assert.ok(goals.every(({ id }) => settled[`${id} half1`] === 'half' && settled[`${id} half2`] === 'half'), 'the writer settles it when one reader agrees');
	assert.ok(goals.every(({ id }) => truthOf(items, [read(as), read(as)], sheet)[`${id} wrong2`] === 'not'));
	const apart = truthOf(items, [read((message) => message === 'right1' ? 'half' : as(message)), read((message) => message === 'right1' ? 'not' : as(message))], sheet);
	assert.ok(goals.every(({ id }) => apart[`${id} right1`] === 'unclear'));
	assert.throws(() => truthOf(items, [read(as), read(as)], `${sheet} `), /another sheet/u);
	assert.throws(() => truthOf(items, [read(as), read(as).slice(1)], sheet), /one mark/u);
});

test('the answers are whole: 30 new goals, each line word for word in its document', async () => {
	const { readFile } = await import('node:fs/promises');
	const used = new Set((await import('./page-marker.ts')).goals.map(({ goal }) => goal));
	assert.equal(goals.length, 30);
	assert.equal(new Set(goals.map(({ id }) => id)).size, 30);
	for (const { id, page, goal, line, answers } of goals) {
		assert.ok(!used.has(goal), `${id} is new`);
		assert.ok(line.length <= 300 && (await readFile(new URL(`./pages/${page}.txt`, import.meta.url), 'utf8')).includes(line), `${id}'s line`);
		assert.deepEqual(Object.keys(answers), ['right1', 'right2', 'half1', 'half2', 'wrong1', 'wrong2']);
	}
});
