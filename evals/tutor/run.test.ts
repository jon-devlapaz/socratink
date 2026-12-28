import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';
import { chunk, finish, finishTool, fixture, until } from '../../scripts/durable-engine-fixture.mjs';
import { engineFixture, pageGoal, pageLine, pageText } from '../../scripts/page-room-fixture.mjs';
import { runEval, transcriptLines, type ScenarioResult } from './run.ts';

// Failure case: a paid run of typed goals cannot be read: the page line the engine picked, how its look ended, or how long it
// held the first reply is missing from the result, or a suggested goal is counted as a pick.
type Pick = (prompt: string) => string | Promise<string>;
// The fixture is plain JavaScript, so its types come from its defaults.
const fakeTutor = engineFixture as unknown as (fake: { pick: Pick }, run: (fixture: { options: globalThis.Pick<Parameters<typeof runEval>[0], 'resolveModel'>; picks: string[] }) => Promise<void>) => Promise<void>;
const page = { id: '00000000-0000-4000-8000-000000000001', name: 'Osmosis.txt', text: pageText };

/** The first turn of a chat that sends one goal with its page, and the prompts that asked for its line. */
async function firstTurn(pick: Pick, goalLine?: string) {
	let result: ScenarioResult | undefined;
	let asked = 0;
	await fakeTutor({ pick }, async ({ options, picks }) => {
		[result] = await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [{ name: 'goal', summary: '', maxTurns: 1, pageRooms: true, setup: async () => {},
			next: () => ({ text: pageGoal, page, ...(goalLine ? { goalLine } : {}) }), expect: () => [] }] });
		asked = picks.length;
	});
	const turn = result?.turns[0];
	assert.equal(turn?.outcome, 'completed');
	return { turn: turn!, asked, log: transcriptLines(result!).join('\n') };
}

test('a typed goal reports the line the engine picked, how its look ended, and the wait before the first words', async () => {
	const { turn, asked, log } = await firstTurn(async () => { await delay(200); return JSON.stringify({ quote: pageLine }); });
	assert.equal(asked, 1);
	assert.deepEqual([turn.goalKept, turn.pickedLine, turn.pick?.outcome], [true, pageLine, 'kept']);
	assert.ok(turn.pick!.ms >= 190, `${turn.pick!.ms} ms`);
	assert.ok(turn.firstWordsMs! >= turn.pick!.ms, 'the first words wait for the pick');
	assert.ok(log.includes(`page line: kept after ${turn.pick!.ms} ms; first words after ${turn.firstWordsMs} ms`), log);
	assert.equal(log.includes(pageLine), false, 'the run log never holds the key');
});

test('a goal with no line on its page reports why, and no line', async () => {
	const { turn } = await firstTurn(() => '{"none":true}');
	assert.deepEqual([turn.goalKept, turn.pickedLine, turn.pick?.outcome], [undefined, undefined, 'none']);
});

test('a suggested goal keeps its line and reports no pick, with its own wait to compare', async () => {
	const { turn, asked, log } = await firstTurn(() => JSON.stringify({ quote: pageLine }), pageLine);
	assert.deepEqual([asked, turn.goalKept, turn.pickedLine, turn.pick], [0, true, undefined, undefined]);
	assert.equal(typeof turn.firstWordsMs, 'number');
	assert.equal(log.includes('page line:'), false);
});

// Failure case: the tutor marks its reply, is asked to go on, and writes it again. The transcript shows one joined reply, so a
// paid run cannot tell where the mark fell: whether a turn ended there would drop a copy or the explanation (2026-12-26).
test('a turn reports each reply the tutor sent, in order, and the log says where its mark fell', async () => {
	let result: ScenarioResult | undefined;
	const calls: [string, number, string][] = [];
	await fixture(async ({ responses, options }: { responses: Parameters<typeof finish>[0][]; options: globalThis.Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => {
		const running = runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, onCall: (model, usage, end) => calls.push([model, usage.input + usage.output + usage.cacheRead + usage.cacheWrite, end]), scenarios: [{ name: 'marked', summary: '', maxTurns: 1,
			next: () => ({ text: 'A list with one number.' }), expect: () => [] }] });
		await until(async () => responses.length, (count: number) => count === 1);
		chunk(responses[0], { content: 'Not quite, the empty list is simpler.' });
		finishTool(responses[0], 'mark_reveal', { kind: 'partial' });
		await until(async () => responses.length, (count: number) => count === 2);
		finish(responses[1], 'It returns zero.');
		[result] = await running;
	});
	assert.deepEqual(result!.turns[0]!.rounds, [{ text: 'Not quite, the empty list is simpler.', tools: ['mark_reveal'] }, { text: 'It returns zero.', tools: [] }]);
	assert.equal(calls.length, 2, 'every call is counted, also one that is not a turn\'s last');
	assert.ok(calls.every(([model, tokens, end]) => model !== 'undefined' && model !== 'an unnamed model' && Number.isFinite(tokens) && end === 'answered'), JSON.stringify(calls));
	assert.ok(transcriptLines(result!).includes('  1 tutor wrote: 7 words + mark_reveal, then 3 words'), transcriptLines(result!).join('\n'));
});

// Failure case: code drops the tutor's own copy of the next question, and the log shows only the finished reply. A reply with no tool
// call had no word count, so 112 of 310 room replies in four runs could not say whether anything was dropped (2026-12-28).
test('the log says how many words the tutor wrote in a reply with no tool call too', () => {
	const turn = { learner: 'The empty list.', outcome: 'completed', reply: undefined, rounds: [{ text: 'Yes, that holds.', tools: [] }] };
	assert.ok(transcriptLines({ turns: [turn] }).includes('  1 tutor wrote: 3 words'), transcriptLines({ turns: [turn] }).join('\n'));
});

// Failure case: the provider accepts the call, starts the reply and drops the connection. No HTTP status says so, and the sweep
// ranked the failed conversation as the tutor's own (Astra's read of PR 744).
test('a turn that failed because its reply broke off says so, and a model learner whose reply broke off ends the scenario', async () => {
	const server = createServer((request, response) => { request.resume(); request.on('end', () => {
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.write('data: {"id":"x","model":"fake","choices":[{"index":0,"delta":{"role":"assistant","content":"Half a sen"},"finish_reason":null}]}\n\n', () => setTimeout(() => response.destroy(), 20));
	}); });
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		const model = { provider: 'jon-local' as const, modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, contextWindow: 128000, maxTokens: 4096 };
		const run = (next: (turns: unknown, ask: (prompt: string) => Promise<string>) => { text: string } | Promise<{ text: string }>) => runEval({ turnTimeoutMs: 20_000, resolveModel: async () => model,
			scenarios: [{ name: 'any', summary: '', maxTurns: 1, next, expect: () => [] }] });
		const [tutor] = await run(() => ({ text: 'Hello' }));
		const [learner] = await run(async (_turns, ask) => ({ text: await ask('Answer as a learner.') }));
		assert.match(tutor!.turns[0]!.error ?? '', /request errors: .*the reply broke off/u);
		assert.deepEqual(learner!.checks.map(({ check, status }) => `${check} ${status}`), ['scenario-ran fail']);
		assert.match(learner!.checks[0]!.detail ?? '', /learner's reply broke off/u);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
});

// Failure cases: a paid run went on through every chat on a dead key, each failed turn said only "turn ended failed", and the
// scenario's own checks were left out of the count.
test('a refused key stops the run at its first chat, which says why and keeps its own checks', async () => {
	const server = createServer((request, response) => { request.resume(); response.writeHead(401, { 'content-type': 'application/json' }).end('{"error":{"message":"synthetic dead key"}}'); });
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		const scenario = { name: 'any', summary: '', next: () => ({ text: 'Hello' }), expect: () => [{ check: 'room-done' as const, status: 'skip' as const }] };
		const stops: string[] = [];
		const results = await runEval({ scenarios: [scenario, scenario], runs: 2, turnTimeoutMs: 20_000, onStop: (reason) => stops.push(reason), resolveModel: async () => ({ provider: 'jon-local',
			modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, contextWindow: 128000, maxTokens: 4096 }) });
		assert.deepEqual([results.length, stops.length], [1, 1]);
		assert.deepEqual(results[0]!.checks.map(({ check, status }) => `${check} ${status}`), ['turn-completed fail', 'room-done skip']);
		assert.match(results[0]!.checks[0]!.detail ?? '', /provider status 401 request errors: HTTP 401: .*synthetic dead key/);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
});
