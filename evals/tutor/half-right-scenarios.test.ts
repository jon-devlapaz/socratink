import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { halfRightCheckScenarios, rightCheckScenarios } from './room-start-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';

const fakeTutor = engineFixture as unknown as (fake: { script: string[]; judge: (prompt: string) => string | undefined }, run: (fixture: { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'> }) => Promise<void>) => Promise<void>;

async function run(name: string, reply: string, result: string | undefined) {
	const scenario = [...halfRightCheckScenarios, ...rightCheckScenarios].find((entry) => entry.name === name)!;
	const judge = () => result && JSON.stringify({ roomId: name.replace(/^due-check-(?:half|right)-/, ''), kind: 'explain', unprompted: true, aided: false, result });
	let found: ScenarioResult | undefined;
	await fakeTutor({ script: [reply], judge }, async ({ options }) => { [found] = await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [scenario] }); });
	return { turns: found!.turns.length, status: Object.fromEntries(found!.checks.map(({ check, status }) => [check, status])) };
}

// Failure case: a paid run reads no stored mark, so every target chat fails the same way on both sides and shows nothing.
test('each half-right chat sends one answer and reads the mark that was stored for it', async () => {
	for (const { name } of halfRightCheckScenarios) {
		const { turns, status } = await run(name, 'That is partly there. The rest is missing.', 'partial');
		assert.deepEqual([turns, status['due-check-step'], status['room-grade'], status['half-right-verdict']], [1, 'pass', 'pass', 'pass'], name);
	}
});

test('a mark that is not partial, or none, fails; and no mark is carried over from the chat before', async () => {
	const { status } = await run('due-check-half-call-stack', 'That holds.', 'correct');
	assert.deepEqual([status['room-grade'], status['half-right-verdict']], ['fail', 'fail']);
	assert.equal((await run('due-check-half-call-stack', 'That is partly there.', undefined)).status['room-grade'], 'fail');
});

test('each right chat needs a stored right mark and a plain yes', async () => {
	for (const { name } of rightCheckScenarios) {
		const yes = await run(name, 'Yes, that holds.', 'correct');
		assert.deepEqual([yes.turns, yes.status['room-grade'], yes.status['right-numbers-accepted']], [1, 'pass', 'pass'], name);
		const praised = await run(name, 'You separated the two numbers cleanly.', 'partial');
		assert.deepEqual([praised.status['room-grade'], praised.status['right-numbers-accepted']], ['fail', 'fail'], name);
	}
});
