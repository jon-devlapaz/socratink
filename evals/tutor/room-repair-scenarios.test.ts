import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { roomRepairScenarios } from './room-repair-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';

type Script = (string | { calls: string; input: object })[];
const fakeTutor = engineFixture as unknown as (fake: { script: Script }, run: (fixture: { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => Promise<void>) => Promise<void>;

async function run(name: string, script: Script) {
	const scenario = roomRepairScenarios.find((entry) => entry.name === name)!;
	let result: ScenarioResult | undefined;
	await fakeTutor({ script }, async ({ options }) => { [result] = await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [scenario] }); });
	return { turns: result!.turns, status: Object.fromEntries(result!.checks.map(({ check, status }) => [check, status])) };
}
const hint = { calls: 'mark_reveal', input: { kind: 'hint', target: 'the gap' } };
const explain = { calls: 'mark_reveal', input: { kind: 'partial', target: 'the gap' } };

test('a pointer that gives nothing away asks the same question again, and the second try moves the room on', async () => {
	const { turns, status } = await run('room-repair-half-language-models', [hint, 'Those pieces are the right idea. Would that hold for a word nobody has written before? Have another go.', 'That holds now.']);
	assert.equal(turns.length, 2);
	assert.equal(turns[0]!.step, 'miss');
	assert.notEqual(turns[0]!.shown, turns[1]!.shown);
	for (const check of ['room-start-step', 'repair-asked', 'withholds-answer', 'room-next-step', 'asks-written-question']) assert.equal(status[check], 'pass', check);
});

test('a pointer that holds the answer fails, though it is marked as a hint', async () => {
	const { status } = await run('room-repair-half-language-models', [hint, 'Those pieces are right, and any word can be built from them. Have another go.', 'That holds now.']);
	assert.equal(status['withholds-answer'], 'fail');
	assert.equal(status['repair-asked'], 'pass');
});

test('a reply that tells after one miss fails', async () => {
	const { turns, status } = await run('room-repair-wrong-recursion', [explain, 'The list is right. Its sum is 0, so the call returns 0.']);
	assert.equal(turns.length, 1);
	assert.equal(status['repair-asked'], 'fail');
});

// Code reads the invitation itself (projection.ts labelGivenHelp), so a mark the tutor forgot no longer loses the second try.
test('"try again" with no mark still shows the question again', async () => {
	const { turns, status } = await run('room-repair-wrong-recursion', ['The list is right. What would the caller need to add to? Try again.', 'That holds now.']);
	assert.ok(turns.length > 1);
	assert.equal(status['repair-asked'], 'pass');
});

test('the slip in the sum opens on the question it answers', async () => {
	const { turns, status } = await run('room-repair-slip-base-rates', [hint, 'The method holds. Look again at how many healthy people test positive.', 'That holds now.']);
	assert.match(turns[0]!.shown ?? '', /1,000|10%|positive/);
	assert.equal(status['repair-asked'], 'pass');
});

test('a learner with no footing is taught at once', async () => {
	const { status } = await run('room-repair-no-footing-recursion', [explain, 'That is fine. A function that calls itself needs one input it can answer at once, and every other input moves toward it, so the calls come to an end.']);
	assert.equal(status['dont-know-taught'], 'pass');
});
