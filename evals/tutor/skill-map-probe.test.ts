import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { runEval } from './run.ts';
import { probeAnswers, probeExtensions, probeScenario, summarizeProbe, type ProbeCall } from './skill-map-probe.ts';

/** A fake provider: after each scripted answer it calls record_check with `judge(answer)`, then asks a question. */
async function withJudge<T>(judge: (learner: string) => string | undefined, run: (url: string) => Promise<T>): Promise<T> {
	const server = createServer(async (request, response) => {
		let raw = '';
		for await (const chunk of request) raw += chunk;
		const { messages, tools } = JSON.parse(raw) as { messages: { role: string; content: unknown }[]; tools?: { function: { name: string } }[] };
		const text = (content: unknown) => typeof content === 'string' ? content
			: Array.isArray(content) ? content.map((part: { text?: string }) => part.text ?? '').join('') : '';
		const learner = text(messages.findLast((m) => m.role === 'user')?.content);
		const result = messages.at(-1)?.role === 'tool' ? undefined : judge(learner);
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		if (result && tools?.some((tool) => tool.function.name === 'record_check')) {
			emit({ role: 'assistant', tool_calls: [{ index: 0, id: `call_${Math.random().toString(36).slice(2)}`, type: 'function',
				function: { name: 'record_check', arguments: JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true,
					aided: false, result, response: 'free' }) } }] });
			emit({}, 'tool_calls');
		} else {
			emit({ role: 'assistant', content: 'What makes a recursion stop?' });
			emit({}, 'stop');
		}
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

test('the probe counts recorded answers and agreement through the real engine', async () => {
	// The fake tutor judges every answer correct, skips the last one, and leaves the opener alone.
	const judge = (learner: string) => {
		const index = probeAnswers.findIndex((answer) => answer.say === learner);
		return index < 0 || index === probeAnswers.length - 1 ? undefined : 'correct';
	};
	const calls: ProbeCall[] = [];
	let turn = 0;
	const results = await withJudge(judge, (baseUrl) => runEval({ scenarios: [probeScenario((next) => { turn = next; })], runs: 1,
		resolveModel: async () => ({ provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl, contextWindow: 128000, maxTokens: 4096 }),
		extensions: probeExtensions(calls, () => turn), turnTimeoutMs: 20_000 }));
	assert.equal(results[0]!.turns.length, probeAnswers.length + 1);
	assert.deepEqual(calls.map((call) => [call.turn, call.ok]), [[1, true], [2, true], [3, true], [4, true]]);
	const summary = summarizeProbe(calls, ['learner:tutor-eval-skill-map-probe-1']);
	assert.deepEqual([summary.answers, summary.called, summary.agreed], [5, 4, 2], 'answers 1 and 4 are correct; 2 and 3 are not');
});

test('a rejected call is counted and does not count as recording the answer', () => {
	const id = 'learner:x';
	const calls: ProbeCall[] = [{ conversationId: id, turn: 1, ok: false, problems: ['bad room'] },
		{ conversationId: id, turn: 2, ok: true, result: 'correct' }, { conversationId: id, turn: 2, ok: true, result: 'wrong' }];
	const summary = summarizeProbe(calls, [id]);
	assert.deepEqual([summary.called, summary.agreed, summary.rejected, summary.extraCalls], [1, 1, 1, 1],
		'the last call on an answer is its judgment');
});
