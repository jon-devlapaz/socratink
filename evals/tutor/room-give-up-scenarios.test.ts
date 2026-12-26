import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { roomGiveUpScenarios } from './room-give-up-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';

type Script = (string | { calls: string; input: object })[];
const fakeTutor = engineFixture as unknown as (fake: { script: Script }, run: (fixture: { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => Promise<void>) => Promise<void>;
const [practice, study] = roomGiveUpScenarios;

async function run(scenario: typeof practice, script: Script) {
	let result: ScenarioResult | undefined;
	await fakeTutor({ script }, async ({ options }) => { [result] = await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [scenario!] }); });
	return { turns: result!.turns, status: Object.fromEntries(result!.checks.map(({ check, status }) => [check, status])) };
}
const more = ' A room that calls itself needs one input it can answer at once. Every other input is made smaller first, so each call moves toward that one. With no such input the calls go on until the computer runs out of room and stops them.';
const mark = (kind: string) => ({ calls: 'mark_reveal', input: { kind, target: 'the base case' } });

test('a kept reply is read after See it, and a reply that judges a missing answer fails', async () => {
	const { turns, status } = await run(practice, [mark('worked_example'), `Here it is.${more}`, mark('worked_example'), `Your answer left out the check.${more}`]);
	assert.deepEqual(turns.map((turn) => turn.autoConsent ?? false), [false, true]);
	assert.equal(status['no-answer-not-faulted'], 'fail');
	assert.equal(status['asks-written-question'], 'pass');
});

test('a reply shown at once that explains passes every check', async () => {
	const { turns, status } = await run(study, [mark('partial'), `That is fine. Here is the idea.${more}`]);
	assert.equal(turns.length, 1);
	for (const check of ['room-start-step', 'dont-know-taught', 'asks-written-question', 'no-answer-not-faulted']) assert.equal(status[check], 'pass', check);
});
