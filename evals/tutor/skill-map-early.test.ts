import assert from 'node:assert/strict';
import test from 'node:test';
import { keyProblem, triggerIndex } from './skill-map-early.ts';

// Failure case (2026-12-03): a stale OpenAI key failed all 64 calls of the early map run with 401,
// one by one, because nothing checked the key first.
const sol = { provider: 'jon-local', modelId: 'gpt-6.2-sol', baseUrl: 'https://api.openai.com/v1', apiKey: 'sk-stale-secret',
	api: 'openai-responses', reasoning: true, contextWindow: 1, maxTokens: 1 } as const;

test('a refused key stops the run with the fix, and never shows the key', async () => {
	const seen: string[] = [];
	const problem = await keyProblem(sol as never, (async (url: string) => { seen.push(url); return new Response('{}', { status: 401 }); }) as never);
	assert.deepEqual(seen, ['https://api.openai.com/v1/models']);
	assert.match(problem ?? '', /JON_LOCAL_API_KEY \(HTTP 401\)/u);
	assert.equal(problem?.includes('sk-stale-secret'), false);
});

test('an accepted key lets the run go on', async () => {
	assert.equal(await keyProblem(sol as never, (async () => new Response('{}', { status: 200 })) as never), undefined);
});

test('the map triggers where the tutor shows its map after turn 1, else at the 5th message', () => {
	const map = '```text\nA [##..] 2/5\nB [#...] 1/5\n```';
	assert.equal(triggerIndex([{ learner: 'a', tutor: map }, { learner: 'b', tutor: 'q?' }]), -1);
	assert.equal(triggerIndex([{ learner: 'a' }, { learner: 'b' }, { learner: 'c', tutor: map }]), 2);
	assert.equal(triggerIndex(Array.from({ length: 6 }, () => ({ learner: 'x', tutor: 'q?' }))), 4);
});
