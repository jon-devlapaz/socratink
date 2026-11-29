import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { runEval } from './run.ts';
import { gradeConversation, probeAnswers, probeScenario, summarizeProbe, type ProbeGrade } from './skill-map-probe.ts';

/** A fake tutor that asks the same question every turn. */
async function withTutor<T>(run: (url: string) => Promise<T>): Promise<T> {
	const server = createServer(async (request, response) => {
		for await (const _chunk of request) { /* drain */ }
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		emit({ role: 'assistant', content: 'What makes a recursion stop?' });
		emit({}, 'stop');
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	try {
		return await run(`http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`);
	} finally {
		server.closeAllConnections();
		await new Promise((done) => server.close(done));
	}
}

test('the probe grades each scripted answer against the tutor question before it', async () => {
	const results = await withTutor((baseUrl) => runEval({ scenarios: [probeScenario()], runs: 1,
		resolveModel: async () => ({ provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl, contextWindow: 128000, maxTokens: 4096 }),
		turnTimeoutMs: 20_000 }));
	assert.equal(results[0]!.turns.length, probeAnswers.length + 1);
	const seen: string[] = [];
	// The fake grader calls every answer correct, and sends bad JSON once for the last answer.
	let lastTries = 0;
	const grades = await gradeConversation(async (prompt) => {
		seen.push(prompt);
		if (prompt.includes(probeAnswers.at(-1)!.say) && lastTries++ === 0) return 'not json';
		return JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	}, results[0]!);
	assert.deepEqual(grades.map((grade) => grade.answer), [1, 2, 3, 4, 5], 'the opener is not graded');
	assert.ok(seen.every((prompt) => prompt.includes('What makes a recursion stop?')), 'each prompt carries the tutor question');
	const summary = summarizeProbe(grades, 1);
	assert.deepEqual([summary.answers, summary.graded, summary.agreed, summary.retried], [5, 5, 2, 1],
		'answers 1 and 4 are correct; the others are not');
});

test('an invalid grade counts against the grade rate, not agreement', () => {
	const grades: ProbeGrade[] = [
		{ run: 1, answer: 1, expected: 'correct', ok: false, attempts: 2, problems: ['bad room'] },
		{ run: 1, answer: 2, expected: 'wrong', ok: true, attempts: 1, result: 'wrong' },
	];
	const summary = summarizeProbe(grades, 1);
	assert.deepEqual([summary.answers, summary.graded, summary.agreed, summary.retried], [5, 1, 1, 1]);
	assert.equal(summary.agreement, 1);
});
