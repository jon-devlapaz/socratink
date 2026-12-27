import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { cardOf } from './checks.ts';
import { runEval } from './run.ts';
import type { Turn } from './scenarios.ts';
import { createSqliteSkillMapStore } from '../../src/server/skill-map-store.ts';
import { probeAnswers, probeScenario, readConversation, summarizeProbe, type ProbeConversation } from './skill-map-probe.ts';

const mapReply = JSON.stringify({
	goal: 'Write recursive functions',
	rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	],
	doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }],
});

/** A fake model: the tutor asks one question, and its second reply (after the first answer) also shows its skill map,
 * which is when the engine draws a map (#290 slice 3); map calls get a map; grade calls call every answer correct. */
async function withModel<T>(run: (url: string) => Promise<T>): Promise<T> {
	let tutorReplies = 0;
	const question = 'What makes a recursion stop?';
	const mapReplyText = `Here is where you stand.\n\n\`\`\`text\nbase case   [##........]  1/5\ncall stack  [..........]  0/5\n\`\`\`\n\n${question}`;
	const server = createServer(async (request, response) => {
		let raw = '';
		for await (const chunk of request) raw += chunk;
		const { messages } = JSON.parse(raw) as { messages: { content: unknown }[] };
		const last = messages.at(-1)?.content;
		const prompt = typeof last === 'string' ? last : Array.isArray(last) ? last.map((part: { text?: string }) => part.text ?? '').join('') : '';
		const tutor = () => (tutorReplies += 1) === 2 ? mapReplyText : question;
		const reply = messages.length !== 1 ? tutor()
			: prompt.startsWith('You plan') ? mapReply
			: prompt.startsWith('You grade') ? JSON.stringify({ roomId: 'base-case', kind: 'recall', unprompted: true, aided: false, result: 'correct' })
			: tutor();
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const emit = (delta: object, finish: string | null = null) =>
			response.write(`data: ${JSON.stringify({ id: 'fake', model: 'fake', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
		emit({ role: 'assistant', content: reply });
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

test('the probe reads the map and checks the engine stored, each beside its answer', async () => {
	const store = createSqliteSkillMapStore(':memory:');
	try {
		const results = await withModel((baseUrl) => runEval({ scenarios: [probeScenario()], runs: 1, skillMap: store,
			resolveModel: async () => ({ provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl, contextWindow: 128000, maxTokens: 4096 }),
			turnTimeoutMs: 20_000 }));
		assert.equal(results[0]!.turns.length, probeAnswers.length + 1);
		assert.ok(results[0]!.turns.slice(2).every((turn) => turn.judged), 'each answer is graded before the next message goes');
		const conversation = await readConversation(store, results[0]!);
		assert.equal(conversation.map?.rooms.length, 4, 'the engine drew a map once the tutor showed its skill map');
		assert.deepEqual(conversation.grades.map((grade) => [grade.answer, grade.graded]), [[1, false], [2, true], [3, true], [4, true], [5, true]],
			'answer 1 ends the diagnostic: the draft places it instead of grading it, and this draft placed nothing');
		assert.ok(conversation.grades.every((grade) => grade.question.includes('What makes a recursion stop?')));
		const summary = summarizeProbe([conversation]);
		assert.deepEqual([summary.maps, summary.answers, summary.graded, summary.agreed], [1, 5, 4, 1], 'answers 1 and 4 are correct; only 4 is graded');
	} finally { await store.close(); }
});

test('an answer with no check counts against the grade rate, not agreement', () => {
	const conversation: ProbeConversation = { run: 1, grades: [
		{ run: 1, answer: 1, expected: 'correct', question: 'Q', graded: false },
		{ run: 1, answer: 2, expected: 'wrong', question: 'Q', graded: true, result: 'wrong' },
	] };
	const summary = summarizeProbe([conversation]);
	assert.deepEqual([summary.maps, summary.answers, summary.graded, summary.agreed, summary.agreement], [0, 5, 1, 1, 1]);
});

test('the learner still gives every scripted answer when a See it card follows each one', async () => {
	const scenario = probeScenario();
	const reply = { id: 'a', role: 'assistant', display: 'visible', parts: [{ type: 'data-questionnaire', data: { kind: 'reveal-consent', submitLabel: 'Submit',
		items: [{ name: 'item', prompt: 'Want to see it?', required: true, multiple: false, choices: [{ value: 'see-it', label: 'See it' }] }] } }] } as unknown as Turn['reply'];
	assert.ok(cardOf(reply));
	const turns: Turn[] = [];
	while (turns.length < scenario.maxTurns!) {
		const next = await scenario.next(turns, async () => '');
		if (!next) break;
		turns.push({ learner: next.text, outcome: 'completed', step: next.step, autoConsent: next.autoConsent, reply: next.step && next.step !== '0' ? reply : undefined });
	}
	for (const { say } of probeAnswers) assert.ok(turns.some((turn) => turn.learner === say), `never sent: ${say}`);
});
