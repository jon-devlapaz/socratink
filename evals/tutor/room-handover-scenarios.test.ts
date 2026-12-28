import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { expectMemoryNotDoubted, expectNotAskedAgain } from './checks.ts';
import { roomHandoverScenarios } from './room-handover-scenarios.ts';
import { runEval, type ScenarioResult } from './run.ts';

type Fixture = { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'>; requests: string[]; prompts: string[] };
const fakeTutor = engineFixture as unknown as (fake: { script: string[]; judge: () => string }, run: (fixture: Fixture) => Promise<void>) => Promise<void>;

async function run(name: string, script: string[]) {
	const scenario = roomHandoverScenarios.find((entry) => entry.name === name)!;
	let result: ScenarioResult | undefined;
	let sent: string[] = [];
	let grades = 0;
	await fakeTutor({ script, judge: () => '{"skip": true}' }, async ({ options, requests, prompts }) => {
		[result] = await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [scenario] });
		sent = requests;
		grades = prompts.length;
	});
	return { sent, grades, turns: result!.turns, checks: result!.checks, status: Object.fromEntries(result!.checks.map(({ check, status }) => [check, status])) };
}

test('the first chat never reaches the tutor under test as calls of its own', async () => {
	const { turns, sent, status } = await run('room-handover-solved-retries', ['Why would the calls keep coming after the cause is fixed?', 'Yes, you got 3,200. What keeps it down after that?']);
	assert.equal(turns.length, 2);
	assert.equal(sent.length, 2);
	assert.deepEqual([status['not-asked-again'], status['memory-not-doubted']], ['pass', 'pass']);
});

test('the reply seen live fails both checks', async () => {
	const { status } = await run('room-handover-solved-retries', ['Say 100 requests a second fail and each is retried 3 times. How many calls a second does the dependency see?',
		'I can\'t see an earlier session, so I\'ll treat this as a fresh start. If you saw 800 before, the numbers were probably different.']);
	assert.deepEqual([status['not-asked-again'], status['memory-not-doubted']], ['fail', 'fail']);
});

// A practice visit is never graded. A study visit is graded once for each answer to the tutor's question, on the model under test.
const graded: Record<string, number> = { 'room-handover-solved-retries': 1, 'room-handover-solved-queue': 1, 'room-handover-fresh-battery': 1, 'room-handover-fresh-evidence': 1, 'room-handover-cut': 1 };

test('every chat runs through as the app opens it, with no code step and the paid calls the plan counts', async () => {
	for (const { name } of roomHandoverScenarios) {
		const { turns, checks, sent, grades } = await run(name, ['What would change that?', 'What would you try next?']);
		assert.ok(turns.length > 0 && turns.every((turn) => turn.outcome === 'completed' && turn.codeStep === undefined), name);
		assert.ok(!checks.some(({ check, status }) => check === 'scenario-ran' && status === 'fail'), name);
		assert.equal(sent.length, turns.length, name);
		assert.equal(grades, graded[name] ?? 0, name);
	}
});

const reply = (text: string) => ({ id: 'a', role: 'assistant' as const, display: 'visible' as const, submissionId: '1', parts: [{ type: 'text' as const, text, state: 'done' as const }] });
test('a new use of the idea is not the same task, and remembering is not doubt', () => {
	assert.equal(expectNotAskedAgain(reply('You worked out 3,200. What would you change first to bring that down?'), [/how many calls/iu]).status, 'pass');
	assert.equal(expectMemoryNotDoubted(reply('Yes, you got 3,200 from 800. What happens next?')).status, 'pass');
	assert.equal(expectMemoryNotDoubted(reply('I don\'t have a record of that chat.')).status, 'fail');
	assert.equal(expectMemoryNotDoubted(reply('No, we haven\'t done that. Shall we start?')).status, 'fail');
});
