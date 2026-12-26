import assert from 'node:assert/strict';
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
	await fixture(async ({ responses, options }: { responses: Parameters<typeof finish>[0][]; options: globalThis.Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => {
		const running = runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [{ name: 'marked', summary: '', maxTurns: 1,
			next: () => ({ text: 'A list with one number.' }), expect: () => [] }] });
		await until(async () => responses.length, (count: number) => count === 1);
		chunk(responses[0], { content: 'Not quite, the empty list is simpler.' });
		finishTool(responses[0], 'mark_reveal', { kind: 'partial' });
		await until(async () => responses.length, (count: number) => count === 2);
		finish(responses[1], 'It returns zero.');
		[result] = await running;
	});
	assert.deepEqual(result!.turns[0]!.rounds, [{ text: 'Not quite, the empty list is simpler.', tools: ['mark_reveal'] }, { text: 'It returns zero.', tools: [] }]);
	assert.ok(transcriptLines(result!).includes('  1 tutor wrote: 7 words + mark_reveal, then 3 words'), transcriptLines(result!).join('\n'));
});
