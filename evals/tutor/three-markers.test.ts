import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { graderPrompt } from '../../src/learning/skill-map-grader.ts';
import { drawPageRoom, pageRoomId } from '../../src/learning/skill-map.ts';
import { callLedger } from './spend.ts';
import { answerSheet, decide, goals, held, linesIn, runThree, shapedRetry, truthOf, unshaped, type Line, type Mark, type Truth } from './three-markers.ts';

const is: Record<string, Truth> = { right: 'right', half: 'half', wrong: 'not', nontry: 'none' };
const truth = Object.fromEntries(goals.flatMap(({ id, answers }) => Object.keys(answers).map((answer) => [`${id} ${answer}`, is[answer]!])));
const reached = (kind: string) => goals.filter(({ answers }) => answers[kind] && !held(answers[kind])).map(({ id }) => `${id} ${kind}`);
const [right, half, wrong, nontry] = ['right', 'half', 'wrong', 'nontry'].map(reached) as [string[], string[], string[], string[]];
const heldNames = goals.flatMap(({ id, answers }) => Object.entries(answers).flatMap(([answer, words]) => held(words) ? [`${id} ${answer}`] : []));
const true_ = { right: 'correct', half: 'partial', not: 'wrong', none: 'skipped', unclear: 'partial' } as const;
/** A run where every marker is true, except that today's marks eight right answers down, and what `change` says. */
const run = (change: (line: Line, name: string) => Mark | undefined = () => undefined): Line[] => [...Object.entries(truth).filter(([name]) => !heldNames.includes(name)), ['own fair', 'right'] as const].flatMap(([name, each]) => (['today', 'rule', 'page', 'jev'] as const).flatMap((marker) => [1, 2, 3].map((at) => {
	const [goal, answer] = name.split(' ') as [string, string];
	const line: Line = { marker, goal, answer, run: at, ms: 900, mark: marker === 'today' && right.slice(0, 8).includes(name) ? 'partial' : true_[each] };
	return { ...line, mark: change(line, name) ?? line.mark };
})));
const wrongly = (who: string, names: string[], mark: Mark, runs = [1, 2, 3]) => (line: Line, name: string) => line.marker === who && names.includes(name) && runs.includes(line.run) ? mark : undefined;
const failed = (lines: Line[], known = truth) => Object.entries(decide(lines, known).gates.rule).filter(([, holds]) => !holds).map(([gate]) => gate);

test('the simplest wins a tie, and a contender that is clearly better wins over it', () => {
	assert.equal(decide(run(), truth).pick, 'rule');
	assert.equal(decide(run(wrongly('rule', right.slice(10, 13), 'partial')), truth).pick, 'rule');
	assert.equal(decide(run(wrongly('rule', right.slice(10, 14), 'partial')), truth).pick, 'page');
	assert.equal(decide(run((line, name) => ['rule', 'page'].includes(line.marker) && [...right.slice(10, 13), half[0]].includes(name) ? 'wrong' : undefined), truth).pick, 'jev');
	assert.equal(decide(run((line, name) => line.marker !== 'today' && name === wrong[0] ? 'correct' : undefined), truth).pick, 'none');
});

test('a tie is with the lowest cost, not with the winner so far', () => {
	const costs = { rule: half.slice(0, 4), page: half.slice(0, 2), jev: [] as string[] };
	const lines = run((line, name) => line.marker !== 'today' && (costs[line.marker] as string[]).includes(name) ? 'wrong' : undefined);
	assert.equal(decide(lines, truth).pick, 'page');
});

test('an answer left without a mark is no fix, and buys no room to pass another', () => {
	const fixes = run((line, name) => right.slice(0, 5).includes(name) ? line.marker === 'today' ? 'partial' : line.marker === 'rule' && name === right[0] ? 'failed' : 'correct' : right.slice(5, 8).includes(name) ? 'correct' : undefined);
	assert.deepEqual(failed(fixes), ['fixes at least 5 more unfair marks than it adds']);
	const room = run((line, name) => name === wrong[0] && line.marker === 'today' ? 'correct' : name === wrong[0] && line.marker === 'rule' ? 'failed' : name === wrong[1] && line.marker === 'rule' ? 'correct' : undefined);
	assert.deepEqual(failed(room), ['passes no more answers that are not right', 'and no more of them in any run']);
});

test('each way a contender can fail is a gate of its own', () => {
	assert.deepEqual(failed(run()), []);
	assert.deepEqual(failed(run(wrongly('rule', right.slice(0, 4), 'partial'))), ['fixes at least 5 more unfair marks than it adds']);
	assert.deepEqual(failed(run(wrongly('rule', [half[0]!], 'correct'))), ['passes no more answers that are not right', 'and no more of them in any run']);
	assert.deepEqual(failed(run(wrongly('rule', [wrong[0]!], 'correct', [3]))), ['and no more of them in any run']);
	assert.deepEqual(failed(run(wrongly('rule', [right[9]!], 'failed', [2]))), []);
	assert.deepEqual(failed(run((line, name) => line.marker === 'rule' && ((name === right[9] && line.run === 1) || (name === half[3] && line.run === 2)) ? 'skipped' : undefined)), ['leaves at most 1 try without a mark in any run']);
	assert.deepEqual(failed(run(wrongly('rule', nontry.slice(0, 2), 'wrong'))), ['marks at most 1 more message that is no try']);
	assert.deepEqual(failed(run(wrongly('rule', ['own fair'], 'partial', [2]))), ['marks the case this began with right every time']);
});

test('an unclear answer decides nothing, and the result says who still holds if it goes the worst way', () => {
	const known = { ...truth, [half[0]!]: 'unclear' as const };
	const found = decide(run(wrongly('rule', [half[0]!], 'correct')), known);
	assert.equal(found.pick, 'rule');
	assert.equal(found.results.rule.cost, 0);
	assert.deepEqual(found.heldIfUnclearGoesAgainst, ['page', 'jev']);
	const two = { ...truth, [half[0]!]: 'unclear' as const, [half[1]!]: 'unclear' as const };
	assert.deepEqual(decide(run(wrongly('rule', half.slice(0, 2), 'failed')), two).heldIfUnclearGoesAgainst, ['page', 'jev'], 'they may have been tries');
	assert.deepEqual(decide(run((line, name) => half.slice(0, 2).includes(name) ? line.marker === 'rule' || (line.marker !== 'today' && name === half[0]) ? 'partial' : 'skipped' : undefined), two).heldIfUnclearGoesAgainst, ['page', 'jev'], 'or no tries');
});

test('a missing, doubled or cut-off mark voids the run', () => {
	const log = (lines: Line[]) => lines.map((line) => `2026-12-30T00:00:00Z MARK ${JSON.stringify(line)}`).join('\n');
	assert.equal(linesIn(log(run())).length, run().length);
	assert.throws(() => linesIn(log(run().slice(1))), /incomplete/u);
	assert.throws(() => linesIn(log([...run(), run()[0]!])), /incomplete/u);
	assert.throws(() => linesIn(`${log(run())}\nINCOMPLETE: the limit`), /incomplete/u);
});

test('the sheet names no kind, and where two readers differ the writer settles it, or nobody does', () => {
	const { sheet, items } = answerSheet();
	assert.doesNotMatch(sheet, /nontry|\bg1\b/u);
	const read = Object.entries(items).map(([item, { answer }]) => ({ item, why: 'a reason', mark: is[answer]! }));
	assert.deepEqual(truthOf(items, [read, read], sheet), Object.fromEntries(Object.values(items).map(({ goal, answer }) => [`${goal} ${answer}`, is[answer]])));
	const at = read.find(({ item }) => items[item]!.answer === 'half')!.item;
	const name = `${items[at]!.goal} half`;
	const saying = (mark: string) => read.map((each) => each.item === at ? { ...each, mark } : each);
	assert.equal(truthOf(items, [read, saying('not')], sheet)[name], 'half');
	assert.equal(truthOf(items, [saying('right'), saying('right')], sheet)[name], 'right', 'two readers outweigh the writer');
	assert.equal(truthOf(items, [saying('right'), saying('not')], sheet)[name], 'unclear');
	assert.throws(() => truthOf(items, [read, read.slice(1)], sheet), /Every item/u);
	assert.throws(() => truthOf(items, [read, read], `${sheet} `), /another sheet/u);
});

test('a slip is kept from the map, and an empty note is dropped', () => {
	assert.deepEqual(unshaped('{"result":"correct","slip":"says 1850"}'), { reply: '{"result":"correct"}', slip: 'says 1850' });
	assert.deepEqual(unshaped('{"result":"partial","misconception":null}'), { reply: '{"result":"partial"}' });
	assert.deepEqual(unshaped('no JSON'), { reply: 'no JSON' });
	const map = drawPageRoom({ goal: 'Explain why ice floats', question: 'Explain why ice floats.', line: 'Ice is less dense than water.' });
	assert(map.ok);
	const prompt = graderPrompt(map.value, 'q', 'a', false, { roomId: pageRoomId, keyIdeas: ['Ice is less dense than water.'] });
	assert.match(shapedRetry(prompt), /- slip: only when[^]*Add no other fields\.$/u);
	assert.match(shapedRetry(`${prompt}\n\nYour last reply was rejected: x Reply again.`), /Add no other fields\.\n\nYour last reply was rejected: x Reply again\.$/u);
});

type Body = { model: string; system?: { text: string; cache_control?: object }[]; output_config?: { effort?: string; format?: object }; messages: { content: { text: string }[] }[] };
const grade = { roomId: pageRoomId, kind: 'explain', unprompted: true, aided: false };
/** Runs the markers against a provider of our own, which says what `answer` gives, or refuses with that status. */
async function against(answer: (body: Body, before: Body[]) => object | string | number, options: Partial<Parameters<typeof runThree>[0]> = {}) {
	const bodies: Body[] = [];
	const printed: string[] = [];
	const server = createServer(async (request, response) => {
		let input = '';
		for await (const chunk of request) input += chunk;
		const body = JSON.parse(input) as Body;
		const said = answer(body, [...bodies]);
		bodies.push(body);
		if (typeof said === 'number') return response.writeHead(said, { 'content-type': 'application/json' }).end('{"type":"error","error":{"type":"refused","message":"no"}}');
		const text = typeof said === 'string' ? said : JSON.stringify(said);
		const events = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 7 } } },
			{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }, { type: 'content_block_stop', index: 0 },
			{ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 9 } }, { type: 'message_stop' }];
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const config = (modelId: string) => ({ provider: 'jon-local', modelId, api: 'anthropic-messages', baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, apiKey: 'synthetic', contextWindow: 200_000, maxTokens: 8000, reasoningEffort: 'low' }) as unknown as ModelConfig;
	try {
		const lines = await runThree({ items: [{ ...goals[0]!, answers: { right: 'Ice is less dense.' } }], runs: 1, sonnet: config('claude-sonnet-5-5'), opus: config('claude-opus-5-6'), print: (line) => printed.push(line), pages: async () => 'THE WHOLE PAGE',
			chance: async (ask) => String(ask.instructions).includes('try to answer') ? 0.9 : 0.1, ...options });
		return { bodies, lines, printed, by: (marker: string) => lines.find((line) => line.marker === marker)! };
	} finally { server.close(); server.closeAllConnections(); }
}
const allRight = { ...grade, result: 'correct', slip: null };
const well = (body: Body) => body.output_config?.format ? { ...allRight, slip: 'says 1850' } : { ...grade, result: 'partial' };

test('each marker is asked as planned: the shape, the page, and what comes back', async () => {
	const { bodies, lines, by } = await against(well);
	assert.deepEqual(Object.fromEntries(lines.map((line) => [line.marker, [line.mark, line.slip, line.attempts]])), { today: ['partial', undefined, 1], rule: ['correct', 'says 1850', 1], page: ['correct', 'says 1850', 1], jev: ['wrong', undefined, undefined] });
	const [today, rule] = [false, true].map((shaped) => bodies.find((body) => body.model === 'claude-sonnet-5-5' && Boolean(body.output_config?.format) === shaped)!) as [Body, Body];
	const page = bodies.find((body) => body.model === 'claude-opus-5-6')!;
	assert.equal(bodies.length, 3);
	assert.equal(today.output_config?.effort, 'low');
	assert.equal(rule.output_config?.effort, 'low', 'the shape leaves the effort as it was');
	assert.match(JSON.stringify(page.system), /THE WHOLE PAGE/u);
	assert.ok(page.system!.some((block) => block.cache_control), 'the page can be read from the cache');
	assert.doesNotMatch(JSON.stringify([today, rule]), /THE WHOLE PAGE/u);
	assert.deepEqual(by('page').used, { calls: 1, input: 5, output: 9, cacheRead: 7, cacheWrite: 0 });
	assert.equal(by('jev').used?.calls, 3);
});

test('a message the app holds back reaches no marker', async () => {
	const { bodies, lines } = await against(well, { items: [goals[0]!] });
	assert.ok(held(goals[0]!.answers.right!));
	assert.equal(lines.some(({ answer }) => answer === 'right'), false);
	assert.equal(bodies.length, 3 * (Object.keys(goals[0]!.answers).length - 1));
});

test('a reply that was sent back stays in the log when the next call breaks', async () => {
	const { by } = await against((body, before) => {
		if (body.model !== 'claude-opus-5-6') return well(body);
		const tries = before.filter(({ model }) => model === body.model).length;
		return tries === 0 ? { ...grade, result: 'nonsense', slip: null } : tries === 1 ? 500 : allRight;
	});
	assert.equal(by('page').mark, 'correct');
	assert.match(by('page').sentBack!, /nonsense/u);
	assert.equal(by('page').used?.calls, 3);
});

test('a refused call costs nothing, and a shape the provider will not take stops the run', async () => {
	const ledger = callLedger(15);
	const send = globalThis.fetch;
	globalThis.fetch = ledger.gate(send);
	try {
		const busy = await against((body, before) => body.model === 'claude-opus-5-6' && !before.some(({ model }) => model === body.model) ? 529 : well(body), { ledger, chance: async () => 0.9 });
		assert.equal(busy.by('page').mark, 'correct');
		assert.ok(ledger.spent() < 0.05, `held $${ledger.spent()}`);
		const { bodies, printed } = await against((body) => body.output_config?.format ? 400 : well(body), { items: goals.slice(1, 3), runs: 3 });
		assert.ok(printed.some((line) => line.startsWith('INCOMPLETE')));
		assert.ok(bodies.length < 20, `${bodies.length} calls`);
	} finally { globalThis.fetch = send; }
});
