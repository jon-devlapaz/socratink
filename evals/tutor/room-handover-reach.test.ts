import assert from 'node:assert/strict';
import { test } from 'node:test';
import { engineFixture } from '../../scripts/page-room-fixture.mjs';
import { roomHandoverScenarios } from './room-handover-scenarios.ts';
import { runEval } from './run.ts';

type Fixture = { options: Pick<Parameters<typeof runEval>[0], 'resolveModel'>; requests: string[] };
const fakeTutor = engineFixture as unknown as (fake: { script: string[]; judge: () => string }, run: (fixture: Fixture) => Promise<void>) => Promise<void>;
const solved: Record<string, string> = { 'room-handover-solved-retries': '3200 a second', 'room-handover-solved-bread': '70% of 500 so 350 g', 'room-handover-solved-queue': '12 times a half, 6 people', 'room-handover-fresh-battery': '60 divided by 15, so 4 hours', 'room-handover-fresh-code': '0 1 2, it stops before 3',
	'room-handover-fresh-evidence': 'look after themselves anyway', 'room-handover-fresh-history': 'all the roads bend to go to the bridge',
	'room-handover-solved-resistance': 'the few resistant ones are left', 'room-handover-more-practice': '3200 a second' };

// The read of earlier work can come back empty without failing the turn. A paid test would then compare two equal sides.
test('every scored turn reaches the tutor with one block of earlier work, and the cut chat with the task it solved', async () => {
	for (const scenario of roomHandoverScenarios) await fakeTutor({ script: ['What would change that?', 'What next?'], judge: () => '{"skip": true}' }, async ({ options, requests }) => {
		await runEval({ resolveModel: options.resolveModel, turnTimeoutMs: 20_000, scenarios: [scenario] });
		assert.equal(requests.length, scenario.maxTurns, scenario.name);
		for (const request of requests) {
			assert.equal(request.split('<earlier-work>').length, 2, scenario.name);
			assert.match(request, /The learner's goal: .+Stored results for this room: (?:right|not right), /u, scenario.name);
			if (solved[scenario.name]) assert.ok(request.includes(solved[scenario.name]!), scenario.name);
			if (scenario.name === 'room-handover-cut') assert.ok(request.includes('newest part only') && request.includes('3200 a second') && request.includes('sends 800 requests') && !request.includes('about part 1 of'));
		}
	});
});
