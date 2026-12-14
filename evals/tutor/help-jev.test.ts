import assert from 'node:assert/strict';
import { test } from 'node:test';
import { auditRows } from '../../experiments/2026-12-12-help-marking.mjs';
import { askJev, decisionBody, gatewayDecide, typesafeDecide, score, taughtProbabilities, type Decide, type Row } from './help-jev.ts';

const rows = (await auditRows()) as Row[];
const taught = { question_or_feedback_only: 0.1, hint: 0.2, new_explanation: 0.7 };
const notTaught = { question_or_feedback_only: 0.9, hint: 0.05, new_explanation: 0.05 };

test('a perfect judge meets the whole keep rule: code or Jev clears every false independent and adds no false assisted', async () => {
	const helped = new Set(rows.filter((row) => row.label === 'H').map((row) => row.tutorTurn?.reply));
	const decide: Decide = async (body) => (helped.has(body.input.split('Tutor reply:\n')[1]) ? taught : notTaught);
	const scores = score(rows, await askJev(rows, decide, 1));
	const pick = (decision: string, mode: string) => scores.find((s) => s.decision === decision && s.mode === mode)!;
	const today = pick('code today', 'G-miss'), candidate = pick('code or Jev', 'G-miss');
	assert.deepEqual([today.falseIndependent, today.helpedCases, today.falseAssisted, today.ownCases], [[1, 2, 6, 15], 9, [10, 14], 4]);
	assert.deepEqual(candidate.falseIndependent, []);
	assert.deepEqual(candidate.falseAssisted, today.falseAssisted, 'cases 10 (a long confirmation, unsure counts as helped) and 14 are inherited from code, and nothing new');
	assert.deepEqual(pick('Jev alone', 'G-miss').falseAssisted, []);
});

test('failed calls are counted, never read as not taught', async () => {
	const verdicts = await askJev(rows, async () => undefined, 1);
	assert.ok(verdicts.every((v) => v.failed === 2 && v.chances.length === 0 && !v.taught));
	assert.ok(score(rows, verdicts).every((s) => s.helpedCases === 0 && s.ownCases === 0));
	const partial = await askJev(rows, async (body) => (body.questions[0]!.choices[0]!.value === 'new_explanation' ? undefined : taught), 1);
	assert.ok(score(rows, partial).every((s) => s.helpedCases === 0), 'a case with one failed call is not scored');
});

test('the reversed order only reverses the options', () => {
	const turn = { request: 'q', reply: 'r' };
	const [forward, reversed] = [decisionBody(turn, 'forward'), decisionBody(turn, 'reversed')];
	assert.deepEqual(forward.questions[0]!.choices.map((c) => c.value).reverse(), reversed.questions[0]!.choices.map((c) => c.value));
	assert.equal('providerOptions' in forward, false, 'synthetic text only; zero data retention needs a paid gateway plan');
});

test('both documented answer shapes are read, and anything else is a failure', async () => {
	assert.deepEqual(taughtProbabilities({ answers: { assisted: { probabilities: taught } } }), taught);
	assert.deepEqual(taughtProbabilities({ answers: [{ name: 'assisted', probabilities: taught }] }), taught);
	assert.equal(taughtProbabilities({ answers: { assisted: { type: 'refusal' } } }), undefined);
	assert.deepEqual(taughtProbabilities({ answers: [{ type: 'choice', name: 'assisted', choice: 'hint', probabilities: [{ value: 'question_or_feedback_only', probability: 0.1 }, { value: 'hint', probability: 0.9 }] }] }),
		{ question_or_feedback_only: 0.1, hint: 0.9 });
	const reasons: string[] = [];
	const http401 = (async () => new Response('{"error":"bad key"}', { status: 401 })) as typeof fetch;
	assert.equal(await gatewayDecide('k', http401, (r) => reasons.push(r))(decisionBody({ request: 'q', reply: 'r' }, 'forward')), undefined);
	const odd = (async () => new Response('{"answers":[{"name":"assisted","type":"refusal"}]}')) as typeof fetch;
	assert.equal(await gatewayDecide('k', odd, (r) => reasons.push(r))(decisionBody({ request: 'q', reply: 'r' }, 'forward')), undefined);
	assert.deepEqual(reasons, ['HTTP 401: {"error":"bad key"}', 'unreadable answer: {"answers":[{"name":"assisted","type":"refusal"}]}'], 'a failed run says why');
});

test('the Typesafe route sends the same question in its own shape, options in order, and reads its answer', async () => {
	let sent: { url: string; body: Record<string, unknown> } | undefined;
	const request = (async (url: string, init: RequestInit) => {
		sent = { url, body: JSON.parse(String(init.body)) };
		return new Response(JSON.stringify({ model: 'jev-1.14.0', answers: { assisted: { type: 'choice', choice: 'hint', probabilities: { question_or_feedback_only: 0.2, hint: 0.7, new_explanation: 0.1 } } } }));
	}) as unknown as typeof fetch;
	const body = decisionBody({ request: 'q', reply: 'r' }, 'reversed');
	assert.deepEqual(await typesafeDecide('k', request)(body), { question_or_feedback_only: 0.2, hint: 0.7, new_explanation: 0.1 });
	assert.equal(sent?.url, 'https://api.typesafe.ai/v1/systemone');
	assert.equal(sent?.body.model, 'jev-latest');
	assert.equal(sent?.body.state, body.input);
	const question = (sent?.body.questions as Record<string, { type: string; criteria: Record<string, string> }>).assisted!;
	assert.equal(question.type, 'choice');
	assert.deepEqual(Object.keys(question.criteria), ['new_explanation', 'hint', 'question_or_feedback_only'], 'the reversed order reaches Jev');
	const reasons: string[] = [];
	const denied = (async () => new Response('{"error":"bad key"}', { status: 401 })) as typeof fetch;
	assert.equal(await typesafeDecide('k', denied, (r) => reasons.push(r))(body), undefined);
	assert.deepEqual(reasons, ['HTTP 401: {"error":"bad key"}']);
});
