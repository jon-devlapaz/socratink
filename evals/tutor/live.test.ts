import assert from 'node:assert/strict';
import { test } from 'node:test';
import { livePlan } from './live.ts';

test('a long paid run keeps a Mac awake, and says so where it cannot', () => {
	const plan = (platform: NodeJS.Platform) => livePlan({ only: 'a', runs: '3' }, [{ name: 'a', maxTurns: 4 }], platform);
	const evalRun = ['evals/tutor/cli.ts', '--live', '--only', 'a', '--runs', '3'];
	assert.deepEqual([plan('darwin').command, plan('darwin').args], ['caffeinate', ['-is', 'node', ...evalRun]]);
	assert.deepEqual([plan('linux').command, plan('linux').args], ['node', evalRun]);
	assert.match(plan('linux').scope.join('\n'), /keep this machine awake/);
});
