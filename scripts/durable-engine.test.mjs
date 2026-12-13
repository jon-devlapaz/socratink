import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { Hono } from 'hono';
import { mountBrowserBridge } from '../src/server/durable/browser-bridge.ts';
import { BACKGROUND_CONTEXT as context } from '@earendil-works/chord/context';
import { openEngine } from '../src/server/durable/engine.ts';
import { createDurableStorage } from '../src/server/durable/storage.ts';
import { readSnapshot } from '../src/server/durable/projection.ts';
import { steeringMessages } from '../src/config/chat-message.ts';
import { executeLearningTool } from '../src/learning/tools.ts';
import { learnerVisibleText } from '../src/learning/learner-text.ts';
import { markRevealRetryBodies } from '../src/learning/mark-reveal.ts';
import { formatQuestionnaireAnswers, questionnaireFromReplyData } from '../src/questionnaire.ts';
import { visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';

async function fixture(run, failures = 0) {
	const directory = await mkdtemp(join(tmpdir(), 'socratink-durable-engine-'));
	const target = { kind: 'sqlite', filename: join(directory, 'pi.sqlite') };
	const responses = [];
	const requests = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		requests.push(JSON.parse(body).messages);
		responses.push(response);
		if (Array.isArray(failures) ? failures.includes(responses.length) : responses.length <= failures) {
			response.writeHead(500, { 'content-type': 'application/json' });
			response.end(JSON.stringify({ error: { message: 'Synthetic private provider error.' } }));
			return;
		}
		response.writeHead(200, { 'content-type': 'text/event-stream', 'x-routed-via': 'synthetic-route' });
		chunk(response, { role: 'assistant', reasoning_content: 'Checking the accepted request.' });
	});
	await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
	const config = { provider: 'jon-local', modelId: 'synthetic', apiKey: 'synthetic-key',
		baseUrl: `http://127.0.0.1:${server.address().port}/v1`, reasoning: true, contextWindow: 128000, maxTokens: 4096 };
	try { await run({ target, requests, responses, config, options: { target, resolveModel: async () => config } }); }
	finally { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); await rm(directory, { recursive: true, force: true }); }
}
function chunk(response, delta, finish_reason = null) {
	response.write(`data: ${JSON.stringify({ id: 'synthetic', model: 'synthetic', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
}
function finish(response, text = 'Completed reply.') { chunk(response, { content: text }); chunk(response, {}, 'stop'); response.end('data: [DONE]\n\n'); }
async function until(read, predicate) {
	for (let attempt = 0; attempt < 750; attempt++) { const value = await read(); if (predicate(value)) return value; await delay(20); }
	throw new Error('Expected durable state was not reached.');
}

test('another instance reads live reasoning, rejects a competing turn, and ownership closes after settlement', async () => fixture(async ({ target, responses, options }) => {
	const reports = [];
	const turns = [];
	const background = [];
	const first = await openEngine({ ...options, keepAlive: (work) => background.push(work), report: (category) => reports.push(category),
		logTurn: (turn) => turns.push(turn) });
	const second = await openEngine(options);
	const manager = createDurableStorage(target);
	try {
		assert.equal(await manager.exists('learner:one'), false);
		assert.deepEqual(await first.snapshot('learner:one'), { revision: 0, messages: [], submissions: [] });
		assert.equal(await manager.exists('learner:one'), false);
		const id = await first.submit('learner:one', 'Help.');
		const live = await until(() => second.snapshot('learner:one'), (value) => !!value.messages[1]?.reasoning);
		assert.equal(live.submissions[0].id, id);
		assert.equal(live.submissions[0].outcome, undefined);
		await assert.rejects(second.submit('learner:one', 'Duplicate.'), /busy/i);
		assert.equal(responses.length, 1);
		finish(responses[0]);
		await Promise.all(background);
		const completed = await second.snapshot('learner:one');
		assert.equal(completed.submissions[0].outcome, 'completed');
		assert.equal(completed.messages[1].reasoning, 'Checking the accepted request.');
		assert.equal(completed.messages[1].metadata.socratink.routedModel, 'synthetic-route');
		const owner = await manager.acquire('learner:one');
		assert.ok(owner, 'a settled conversation must not retain execution ownership');
		await owner.close(context);
		assert.deepEqual(reports, []);
		assert.equal(turns.length, 1, 'one log record per executed turn');
		const { latencyMs, ...turn } = turns[0];
		assert.ok(Number.isInteger(latencyMs) && latencyMs >= 0);
		assert.deepEqual(turn, { conversationId: 'learner:one', submissionId: id, status: 'completed', model: 'synthetic-route' });
	} finally { await first.close(); await second.close(); await manager.close(); }
}));

test('a follower opened before the conversation exists matches a fresh snapshot at every step of a turn', async () => fixture(async ({ responses, options }) => {
	const background = [];
	const first = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	const second = await openEngine(options);
	const follower = second.follow('learner:follow');
	// Commits may land between the two reads; compare only at one revision.
	const matched = async () => {
		for (;;) {
			const followed = await follower.snapshot();
			const full = await second.snapshot('learner:follow');
			if (followed.revision === full.revision) { assert.deepEqual(followed, full); return followed; }
		}
	};
	try {
		assert.deepEqual(await matched(), { revision: 0, messages: [], submissions: [] });
		await first.submit('learner:follow', 'Help.');
		await until(matched, (value) => !!value.messages[1]?.reasoning);
		finish(responses[0]);
		await Promise.all(background);
		const settled = await matched();
		assert.equal(settled.submissions[0].outcome, 'completed');
		assert.equal(settled.messages[1].text, 'Completed reply.');
		assert.deepEqual(await follower.snapshot(), settled, 'a poll with no new commits returns the same state');
	} finally { await follower.close(); await first.close(); await second.close(); }
}));

test('cross-instance cancellation persists and does not abort the next admission', async () => fixture(async ({ responses, options }) => {
	const first = await openEngine(options);
	const second = await openEngine(options);
	try {
		const stopped = await first.submit('learner:abort', 'Stop this.');
		await until(() => second.snapshot('learner:abort'), (value) => !!value.messages[1]?.reasoning);
		assert.equal(await second.abort('learner:abort', stopped), true);
		await until(() => second.snapshot('learner:abort'), (value) => value.submissions[0]?.outcome === 'aborted');
		await first.close();
		await second.submit('learner:abort', 'Next turn.');
		await until(async () => responses.length, (value) => value === 2);
		finish(responses[1]);
		const completed = await until(() => second.snapshot('learner:abort'), (value) => value.submissions[1]?.outcome === 'completed');
		assert.equal(completed.submissions.length, 2);
	} finally { await first.close(); await second.close(); }
}));

test('a canceled turn stays out of the tutor\'s context for every later turn (#124)', async () => fixture(async ({ requests, responses, options }) => {
	const engine = await openEngine(options);
	const id = 'learner:cancel-context';
	const userTexts = (messages) => messages.filter((message) => message.role === 'user').map((message) => JSON.stringify(message.content));
	const assistantTexts = (messages) => messages.filter((message) => message.role === 'assistant').map((message) => JSON.stringify(message));
	try {
		await engine.submit(id, 'Kept question.');
		await until(async () => responses.length, (value) => value === 1);
		finish(responses[0], 'Kept reply.');
		await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
		const stopped = await engine.submit(id, 'Canceled question.');
		await until(() => engine.snapshot(id), (value) => !!value.messages[3]?.reasoning);
		chunk(responses[1], { content: 'Partial canceled reply.' });
		await until(() => engine.snapshot(id), (value) => value.messages[3]?.text === 'Partial canceled reply.');
		assert.equal(await engine.abort(id, stopped), true);
		await until(() => engine.snapshot(id), (value) => value.submissions[1]?.outcome === 'aborted');
		for (const [index, text] of [[2, 'Next question.'], [3, 'Later question.']]) {
			await engine.submit(id, text);
			await until(async () => responses.length, (value) => value === index + 1);
			finish(responses[index]);
			await until(() => engine.snapshot(id), (value) => value.submissions[index]?.outcome === 'completed');
			const sent = requests[index];
			assert.ok(userTexts(sent).some((content) => content.includes('Kept question.')), 'a completed turn stays');
			assert.ok(assistantTexts(sent).some((content) => content.includes('Kept reply.')), 'a completed reply stays');
			assert.ok(userTexts(sent).some((content) => content.includes(text)));
			assert.equal(JSON.stringify(sent).includes('Canceled question.'), false, 'the canceled message is not sent');
			assert.equal(JSON.stringify(sent).includes('Partial canceled reply.'), false, 'the canceled reply is not sent');
		}
		const saved = await engine.snapshot(id);
		assert.equal(saved.messages.find((message) => message.submissionId === stopped && message.role === 'user').text, 'Canceled question.',
			'the learner still sees what they canceled');
	} finally { await engine.close(); }
}));

test('a late Cancel for a settled reply leaves the next reply from another tab running', async () => fixture(async ({ responses, options }) => {
	const background = [];
	const first = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	const second = await openEngine(options);
	try {
		const earlier = await first.submit('learner:two-tabs', 'First tab.');
		await until(async () => responses.length, (value) => value === 1);
		finish(responses[0]);
		await until(() => second.snapshot('learner:two-tabs'), (value) => value.submissions[0]?.outcome === 'completed');
		await Promise.all(background);
		const later = await first.submit('learner:two-tabs', 'Second tab.');
		await until(() => second.snapshot('learner:two-tabs'), (value) => !!value.messages[3]?.reasoning);
		assert.equal(await second.abort('learner:two-tabs', earlier), false, 'the earlier reply had already settled');
		await delay(300);
		assert.equal((await second.snapshot('learner:two-tabs')).submissions[1].outcome, undefined, 'the later reply keeps running');
		finish(responses[1]);
		const settled = await until(() => second.snapshot('learner:two-tabs'), (value) => !!value.submissions[1]?.outcome);
		assert.equal(settled.submissions[1].id, later);
		assert.equal(settled.submissions[1].outcome, 'completed');
	} finally { await first.close(); await second.close(); }
}));

test('an execution slice leaves accepted work pending, releases ownership, and a later request recovers it', async () => fixture(async ({ target, responses, options }) => {
	const background = [];
	const reports = [];
	const turns = [];
	const first = await openEngine({ ...options, executionMs: 180, keepAlive: (work) => background.push(work), report: (category) => reports.push(category),
		logTurn: (turn) => turns.push(turn.status) });
	const second = await openEngine({ ...options, report: (category) => reports.push(category), logTurn: (turn) => turns.push(turn.status) });
	const manager = createDurableStorage(target);
	try {
		const id = await first.submit('learner:slice', 'Continue after interruption.');
		await Promise.all(background);
		const reader = await manager.read('learner:slice');
		const pending = await readSnapshot(reader);
		await reader.close(context);
		assert.equal(pending.submissions[0].outcome, undefined);
		assert.deepEqual(reports, []);
		await second.snapshot('learner:slice');
		await until(async () => responses.length, (value) => value === 2);
		finish(responses[1], 'Recovered reply.');
		const recovered = await until(() => second.snapshot('learner:slice'), (value) => value.submissions[0]?.outcome === 'completed');
		assert.equal(recovered.submissions[0].id, id);
		assert.equal(recovered.messages.filter((message) => message.role === 'user').length, 1);
		assert.deepEqual(reports, ['submission_recovery']);
		await until(async () => turns.length, (count) => count === 2);
		assert.deepEqual(turns, ['interrupted', 'completed'], 'the stopped slice and its recovery each log once');
	} finally { await first.close(); await second.close(); await manager.close(); }
}));

for (const failures of [1, 3]) test(`native retry monitoring: ${failures === 1 ? 'transient failure recovers' : 'exhausted retries settle once'}`, async () => fixture(async ({ responses, options }) => {
	const reports = [];
	const details = [];
	const turns = [];
	const background = [];
	const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work),
		report: (category, detail) => { reports.push(category); details.push(detail); }, logTurn: (turn) => turns.push(turn) });
	try {
		await engine.submit('learner:failure', 'Synthetic private learner text.');
		if (failures === 1) {
			await until(async () => responses.length, (count) => count === 1);
			const failedAt = Date.now();
			await until(async () => responses.length, (count) => count === 2);
			assert.ok(Date.now() - failedAt >= 1_500, 'a failed model request waits before it retries, so a rate limit can clear');
			finish(responses[1]);
		}
		await Promise.all(background);
		const completed = await engine.snapshot('learner:failure');
		assert.equal(completed.submissions[0].outcome, failures === 1 ? 'completed' : 'failed');
		assert.equal(responses.length, failures === 1 ? 2 : 3);
		assert.deepEqual(reports, failures === 1 ? ['submission_recovery']
			: ['submission_recovery', 'submission_recovery', 'submission_failed']);
		if (failures === 3) assert.equal(completed.submissions[0].error, 'Your message is saved. Try again.');
		for (const detail of details) assert.equal(detail.conversationId, 'learner:failure', 'each failure names its conversation for hashing');
		if (failures === 3) assert.deepEqual(details.at(-1), { conversationId: 'learner:failure', submissionId: turns[0].submissionId,
			model: 'synthetic', providerStatus: 500 }, 'a failed submission reports the submission, model and provider status its turn logs');
		assert.deepEqual(turns.map((turn) => turn.status), [failures === 1 ? 'completed' : 'failed']);
		assert.equal(turns[0].model, failures === 1 ? 'synthetic-route' : 'synthetic', 'a turn without a routed reply logs the configured model');
		assert.equal(turns[0].providerStatus, failures === 1 ? undefined : 500, 'a failed turn records the provider HTTP status');
		assert.equal(JSON.stringify(turns).includes('Synthetic private'), false, 'turn records carry no learner or provider text');
	} finally { await engine.close(); }
}, failures));

for (const retryAfterCrash of [false, true]) test(`SIGKILL recovery logs once${retryAfterCrash ? ' and still reports a later provider retry' : ''}`, async () => fixture(async ({ target, responses, config, options }) => {
	const reports = [];
	const engineUrl = new URL('../src/server/durable/engine.ts', import.meta.url).href;
	const child = spawn(process.execPath, ['--input-type=module', '--eval', `
		import { openEngine } from ${JSON.stringify(engineUrl)};
		const { target, config } = JSON.parse(process.env.DURABLE_ENGINE_FIXTURE);
		const engine = await openEngine({ target, resolveModel: async () => config });
		await engine.submit('learner:crash', 'Synthetic accepted request.');
		await new Promise(() => {});
	`], { env: { ...process.env, DURABLE_ENGINE_FIXTURE: JSON.stringify({ target, config }) }, stdio: 'ignore' });
	const engine = await openEngine({ ...options, report: (category) => reports.push(category) });
	try {
		await until(async () => responses.length, (count) => count === 1);
		const exited = once(child, 'exit'); child.kill('SIGKILL'); await exited;
		await engine.snapshot('learner:crash');
		const expectedCalls = retryAfterCrash ? 3 : 2;
		await until(async () => responses.length, (count) => count === expectedCalls);
		finish(responses.at(-1));
		const completed = await until(() => engine.snapshot('learner:crash'), (value) => value.submissions[0]?.outcome === 'completed');
		assert.equal(completed.submissions.length, 1);
		assert.equal(completed.messages.filter((message) => message.role === 'user').length, 1);
		assert.deepEqual(reports, retryAfterCrash ? ['submission_recovery', 'submission_recovery'] : ['submission_recovery']);
	} finally { child.kill('SIGKILL'); await engine.close(); }
}, retryAfterCrash ? [2] : 0));

for (const [name, streamed, hidden] of [
	['a closed block', '<think>Rayleigh scattering explains it.</think>\n\nWhat do you notice at sunset?', 'Rayleigh'],
	['an unbalanced block', '<think> ∝ 1/λ</think>\n<think>⁴)\n- The sky would look black.</think>\n\nWhat do you notice at sunset?', 'black'],
	['an unclosed block', 'What do you notice at sunset?<think>The sky would look black.', 'black'],
]) test(`reasoning that a provider sends in <think> tags (${name}) never shows as reply text`, async () => fixture(async ({ responses, options }) => {
	const background = [];
	const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	try {
		await engine.submit('learner:think', 'Hello.');
		await until(async () => responses.length, (count) => count === 1);
		finish(responses[0], streamed);
		const settled = await until(() => engine.snapshot('learner:think'), (value) => value.submissions[0]?.outcome === 'completed');
		const reply = settled.messages.find((message) => message.role === 'assistant');
		assert.equal(reply.text, 'What do you notice at sunset?');
		assert.ok(reply.reasoning.includes(hidden), 'the tagged text stays available as reasoning');
	} finally { await engine.close(); }
}));

test('a literal "(no text)" reply, written after a mark check, never shows', async () => fixture(async ({ responses, options }) => {
	const background = [];
	const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	try {
		await engine.submit('learner:empty', 'Hello.');
		await until(async () => responses.length, (count) => count === 1);
		finish(responses[0], '(no text)');
		const settled = await until(() => engine.snapshot('learner:empty'), (value) => value.submissions[0]?.outcome === 'completed');
		assert.equal(JSON.stringify(settled.messages).includes('(no text)'), false);
	} finally { await engine.close(); }
}));

test('a reply that ends on an instruction after its question settles with the question last (#163)', async () => fixture(async ({ responses, options }) => {
	const engine = await openEngine(options);
	try {
		await engine.submit('learner:trailing', 'Hello.');
		await until(async () => responses.length, (count) => count === 1);
		chunk(responses[0], { content: 'Imagine the fee doubles. What happens to the graph?' });
		const live = await until(() => engine.snapshot('learner:trailing'), (value) => value.messages.at(-1)?.text?.endsWith('graph?'));
		assert.equal(live.submissions[0].outcome, undefined);
		finish(responses[0], ' Explain your prediction.');
		const settled = await until(() => engine.snapshot('learner:trailing'), (value) => value.submissions[0]?.outcome === 'completed');
		assert.equal(settled.messages.at(-1).text, 'Imagine the fee doubles. Explain your prediction. What happens to the graph?');
	} finally { await engine.close(); }
}));

test('a card written as JSON text is retried as a real card and never shows as text (#164)', async () => fixture(async ({ responses, options }) => {
	const background = [];
	const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	const json = '{"prompt":"After checking the middle element, what happens next?","choices":["Search the left half only","Recheck the full list"],"reasoning":true}';
	try {
		await engine.submit('learner:json-card', 'Teach me binary search.');
		await until(async () => responses.length, (count) => count === 1);
		finish(responses[0], `Each check halves the list.\n\n${json}`);
		await until(async () => responses.length, (count) => count === 2);
		chunk(responses[1], { tool_calls: [{ index: 0, id: 'card_1', type: 'function',
			function: { name: 'present_question', arguments: json } }] });
		chunk(responses[1], {}, 'tool_calls');
		responses[1].end('data: [DONE]\n\n');
		const settled = await until(() => engine.snapshot('learner:json-card'), (value) => value.submissions[0]?.outcome === 'completed');
		const reply = settled.messages.find((message) => message.role === 'assistant');
		assert.equal(reply.data?.questionnaire?.[0]?.items?.[0]?.prompt, 'After checking the middle element, what happens next?');
		assert.equal(learnerVisibleText(reply.text), 'Each check halves the list.');
		assert.equal(responses.length, 2);
	} finally { await engine.close(); }
}));

// Eval run 45984402183: a reply that was only the mark_reveal input showed as text, unmarked.
test('a mark written as JSON text is retried as a real mark and never shows as text', async () => fixture(async ({ responses, requests, options }) => {
	const engine = await openEngine({ ...options, keepAlive: () => {} });
	const json = '{"target":"Why ice floats on water"}';
	const hint = 'Compare how tightly the molecules pack in ice and in liquid water.';
	try {
		await engine.submit('learner:json-mark', 'Why does ice float?');
		await until(async () => responses.length, (count) => count === 1);
		finish(responses[0], json);
		await until(async () => responses.length, (count) => count === 2);
		assert.equal(requests[1].at(-1).content, markRevealRetryBodies.asText);
		finishTool(responses[1], 'mark_reveal', { kind: 'hint', target: 'Why ice floats on water' });
		await until(async () => responses.length, (count) => count === 3);
		finish(responses[2], `${hint} What happens to the spacing when water freezes?`);
		const settled = await until(() => engine.snapshot('learner:json-mark'), (value) => value.submissions[0]?.outcome === 'completed');
		const reply = settled.messages.find((message) => message.role === 'assistant');
		assert.deepEqual(reply.data?.reveal, [{ kind: 'hint', target: 'Why ice floats on water' }]);
		assert.equal(learnerVisibleText(reply.text), `${hint} What happens to the spacing when water freezes?`);
		assert.equal(responses.length, 3);
	} finally { await engine.close(); }
}));

const paymentQuestion = { prompt: 'Which request reuses the first payment key?',
	choices: ['Retry the same payment', 'Make a separate purchase'], reasoning: true };
const paymentClue = 'Count how many purchases the customer intended.';
const guidingQuestion = 'How many purchases did the customer actually intend?';
const repeatedQuestions = 'Is this a new purchase? Which key should you use?';

function finishTool(stream, name, args, id = name) {
	chunk(stream, { tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
	chunk(stream, {}, 'tool_calls');
	stream.end('data: [DONE]\n\n');
}

function withPaymentCard(run, question = paymentQuestion) {
	return fixture(async ({ target, responses, requests, options }) => {
		const work = [];
		const tracked = { ...options, keepAlive: (promise) => work.push(promise) };
		const engine = await openEngine(tracked);
		const reader = await openEngine(tracked);
		const id = 'learner:payment-hint';
		let index = 0;
		const nextResponse = () => { const position = index++; return until(() => responses[position], Boolean); };
		const settled = async () => { await Promise.all(work); return reader.snapshot(id); };
		try {
			const sourceId = await engine.submit(id, 'Quiz me on payment retries.');
			finishTool(await nextResponse(), 'present_question', question);
			const original = questionnaireFromReplyData((await settled()).messages.at(-1).data);
			const askForHint = (card, cardId = sourceId) => engine.submit(id,
				formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: [], help: 'hint' }]),
				undefined, { kind: 'hint', sourceId: cardId });
			await run({ target, id, engine, reader, requests, original, sourceId, askForHint, nextResponse, settled, options: tracked });
		} finally { await engine.close(); await reader.close(); }
	});
}

function cardClient(engine, id) {
	const app = new Hono();
	mountBrowserBridge(app, engine, async () => ({ provider: 'jon-local', modelId: 'synthetic' }));
	return {
		send: (body, cardHelp, cardAnswer) => app.request('/' + id, { method: 'POST', headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ kind: 'user', body, cardHelp, cardAnswer }) }),
		history: async () => (await app.request('/' + id)).json(),
	};
}

function tutorInstructions(messages) {
	return messages.filter((message) => message.role === 'system' || message.role === 'developer')
		.map((message) => message.content).join('\n');
}

const helpCard = { ...paymentQuestion, prompt: 'Two payments have the same total.\nWhich request reused the original payment key?' };
const followUpCard = { prompt: 'What else should you check?', choices: ['The date', 'The request body'] };

for (const { button, words, kind, reveal } of [
	{ button: 'Hint', words: 'Asked for a hint.', kind: 'hint', reveal: 'hint' },
	{ button: "I don't know", words: "I don't know.", kind: 'unknown', reveal: 'partial' },
]) {
	for (const tapped of [true, false]) {
		test(`${tapped ? 'pressing' : 'typing'} ${button} preserves the origin for the tutor and saved history`, () => withPaymentCard(async ({
			id, engine, reader, requests, original, sourceId, nextResponse, settled,
		}) => {
			const item = original.items[0];
			const answer = formatQuestionnaireAnswers(original, [{ name: item.name, values: [], freeform: words }]);
			const click = formatQuestionnaireAnswers(original, [{ name: item.name, values: [], help: kind }]);
			assert.equal(answer, click);
			const action = tapped ? { kind, sourceId } : undefined;
			const admission = await cardClient(engine, id).send(answer, action);
			assert.equal(admission.status, 202);
			finishTool(await nextResponse(), 'present_question', followUpCard);
			const snapshot = await settled();
			const wire = await cardClient(reader, id).history();
			const learner = wire.messages.at(-2);
			assert.deepEqual(learner.metadata?.cardHelp, action);
			assert.equal(learner.parts.find((part) => part.type === 'text')?.text, answer);
			const reply = snapshot.messages.at(-1);
			assert.deepEqual(reply.data?.reveal, tapped ? [{ kind: reveal, target: item.prompt }] : undefined);
			assert.equal(questionnaireFromReplyData(reply.data).items[0].prompt, tapped && kind === 'hint' ? item.prompt : followUpCard.prompt);
			const sent = requests.at(-1);
			const currentAction = `Socratink card action: the learner pressed ${button}.`;
			assert.equal(sent.findLast((message) => message.role === 'user').content, answer);
			assert.equal(tutorInstructions(sent).includes(currentAction), tapped);

			await reader.submit(id, 'What should I try next?');
			finishTool(await nextResponse(), 'present_question', followUpCard);
			await settled();
			const next = requests.at(-1);
			const users = next.filter((message) => message.role === 'user');
			assert.equal(users.at(-1).content, 'What should I try next?');
			const earlier = users.findIndex((message) => message.content === answer);
			assert.ok(earlier >= 0);
			assert.equal(tutorInstructions(next).includes(`Earlier user message ${earlier + 1}: the learner pressed ${button}.`), tapped);
			assert.ok(!tutorInstructions(next).includes(currentAction), 'an earlier click must not request another hint');
		}, helpCard));
	}
}

// Failure case (#259): the saved card answer keeps only the joined text, so a
// reasoning that starts with another choice's label reads as a second choice
// for the tutor and for History after a restart.
test('a submitted card answer keeps its choice and reasoning as separate fields through a restart (#259)', () => withPaymentCard(async ({
	id, engine, reader, requests, original, sourceId, nextResponse, settled, options,
}) => {
	const item = original.items[0];
	const [first, second] = item.choices;
	const ask = async (body, fields, cardHelp) => {
		const admission = await cardClient(engine, id).send(body, cardHelp, fields);
		if (admission.status !== 202) return admission;
		finishTool(await nextResponse(), 'present_question', paymentQuestion);
		await settled();
		return admission;
	};
	// Every follow-up card asks the same question, so one card formats each answer.
	const answer = (values, freeform) => formatQuestionnaireAnswers(original, [{ name: item.name, values, ...(freeform && { freeform }) }]);
	const freeform = `${second.label}, that is what I thought first.\nThen I saw it is the same purchase.`;
	const fields = { sourceId, values: [first.value], freeform };
	const body = answer(fields.values, freeform);
	assert.equal(body, `Questionnaire answers:\n- ${item.prompt}: ${first.label}\n  Reasoning: ${freeform}`);
	const admitted = await ask(body, fields);
	assert.equal(admitted.status, 202);
	assert.equal(requests.at(-1).findLast((message) => message.role === 'user').content, body, 'the tutor reads the same choice and reasoning');
	const choiceOnly = { sourceId: (await admitted.json()).submissionId, values: [second.value] };
	const choiceBody = answer(choiceOnly.values);
	assert.equal((await ask(choiceBody, choiceOnly)).status, 202);
	const legacy = `Questionnaire answers:\n- ${item.prompt}: ${first.label}, ${second.label}, an old joined answer`;
	assert.equal((await ask(legacy)).status, 202, 'an older client still sends text only');
	const helpWithFields = { sourceId: (await reader.snapshot(id)).submissions.at(-1).id, values: [] };
	const hintText = formatQuestionnaireAnswers(original, [{ name: item.name, values: [], help: 'hint' }]);
	assert.equal((await cardClient(engine, id).send(hintText, { kind: 'hint', sourceId: helpWithFields.sourceId }, helpWithFields)).status, 400,
		'a help press never carries a submitted answer');
	const mismatch = { sourceId: helpWithFields.sourceId, values: [second.value], freeform: 'Words the tutor never read.' };
	assert.equal((await ask(answer([first.value], 'Different words.'), mismatch)).status, 202);

	await engine.close();
	await reader.close();
	const restarted = await openEngine(options);
	try {
		const wire = await cardClient(restarted, id).history();
		const learners = wire.messages.filter((message) => message.role === 'user').slice(1);
		assert.deepEqual(learners.map((message) => message.metadata?.cardAnswer), [fields, choiceOnly, undefined, undefined]);
		const shown = visibleTurnsFromHistory(wire).filter((turn) => turn.role === 'You').slice(1).map((turn) => turn.shownText);
		assert.equal(shown[0], `Your choice: ${first.label}\nYour reasoning: ${freeform}`);
		assert.equal(shown[1], second.label);
		assert.ok(shown[2].includes(`${second.label}, an old joined answer`), 'old joined text stays intact');
		assert.equal(shown[3], `Your choice: ${first.label}\nYour reasoning: Different words.`, 'History shows what the tutor read');
	} finally { await restarted.close(); }
}));

test('a completed Hint stays labelled if the tutor returns without marking it (#65)', () => withPaymentCard(async ({
	original, askForHint, requests, nextResponse, settled,
}) => {
	await askForHint(original);
	finish(await nextResponse(), 'Think about which request you made first.');
	const correction = await nextResponse();
	assert.ok(tutorInstructions(requests.at(-1)).includes('Socratink card action: the learner pressed Hint.'));
	finish(correction, '');
	const reply = (await settled()).messages.at(-1);
	assert.deepEqual(reply.data.reveal, [{ kind: 'hint', target: original.items[0].prompt }]);
}, helpCard));

test('a hint after I don\'t know keeps the original card answerable', () => withPaymentCard(async ({
	id, engine, reader, original, sourceId, requests, nextResponse, settled,
}) => {
	const client = cardClient(engine, id);
	const item = original.items[0];
	const help = formatQuestionnaireAnswers(original, [{ name: item.name, values: [], help: 'unknown' }]);
	assert.equal((await client.send(help, { kind: 'unknown', sourceId })).status, 202);
	finish(await nextResponse(), paymentClue);
	finishTool(await nextResponse(), 'mark_reveal', { kind: 'hint' });
	const reply = (await settled()).messages.at(-1);
	assert.equal(reply.text, paymentClue);
	assert.deepEqual(reply.data.reveal, [{ kind: 'hint' }]);
	const restored = (await cardClient(reader, id).history()).messages.at(-1).parts
		.find((part) => part.type === 'data-questionnaire')?.data;
	assert.deepEqual(restored, original);

	const answer = formatQuestionnaireAnswers(restored, [{ name: item.name, values: [item.choices[0].value],
		freeform: 'One purchase.' }]);
	assert.equal((await client.send(answer)).status, 202);
	finish(await nextResponse(), 'What happens with a second purchase?');
	assert.equal((await settled()).submissions.at(-1).outcome, 'completed');
	assert.equal(requests.at(-1).findLast((message) => message.role === 'user').content, answer);
}));

test('Try once more after I don\'t know brings back the original card (#268)', () => withPaymentCard(async ({
	id, engine, reader, original, sourceId, askForHint, nextResponse, settled,
}) => {
	const client = cardClient(engine, id);
	const item = original.items[0];
	const help = formatQuestionnaireAnswers(original, [{ name: item.name, values: [], help: 'unknown' }]);
	assert.equal((await client.send(help, { kind: 'unknown', sourceId })).status, 202);
	finishTool(await nextResponse(), 'mark_reveal', { kind: 'full_answer', target: item.prompt });
	finish(await nextResponse(), 'Retrying the same payment reuses the key.');
	const consent = questionnaireFromReplyData((await settled()).messages.at(-1).data);
	assert.equal(consent.kind, 'reveal-consent');

	const tryAgain = formatQuestionnaireAnswers(consent, [{ name: consent.items[0].name, values: ['try-once-more'] }]);
	assert.equal((await client.send(tryAgain)).status, 202);
	finish(await nextResponse(), 'What would the customer expect from a retry?');
	const restored = await settled();
	const tried = restored.submissions.at(-1);
	assert.equal(tried.outcome, 'completed');
	const reply = restored.messages.at(-1);
	assert.equal(reply.text, '', 'the card stands in for the tutor\'s question');
	assert.deepEqual(questionnaireFromReplyData(reply.data), original);
	const parts = (await cardClient(reader, id).history()).messages.at(-1).parts;
	assert.deepEqual(parts.filter((part) => part.type === 'text' && part.text), []);
	assert.deepEqual(parts.find((part) => part.type === 'data-questionnaire')?.data, original);

	await askForHint(original, tried.id);
	finish(await nextResponse(), paymentClue);
	finishTool(await nextResponse(), 'mark_reveal', { kind: 'hint' });
	const hinted = (await settled()).messages.at(-1);
	assert.equal(questionnaireFromReplyData(hinted.data).items[0].prompt, item.prompt);
}, helpCard));

test('a reported Hint inside a typed sentence does not record a help request', () => withPaymentCard(async ({
	engine, id, original, nextResponse, settled,
}) => {
	const answer = formatQuestionnaireAnswers(original, [{ name: original.items[0].name, values: [], freeform: 'She wrote: Asked for a hint.' }]);
	await engine.submit(id, answer);
	finishTool(await nextResponse(), 'present_question', followUpCard);
	const saved = await settled();
	assert.equal(saved.messages.at(-2).metadata?.cardHelp, undefined);
	assert.equal(saved.messages.at(-1).data?.reveal, undefined);
}));

test('invalid and stale card actions cannot start a tutor turn', () => withPaymentCard(async ({
	engine, id, original, sourceId, requests, nextResponse, settled,
}) => {
	const client = cardClient(engine, id);
	const hint = formatQuestionnaireAnswers(original, [{ name: original.items[0].name, values: [], help: 'hint' }]);
	for (const invalid of ['hint', null, { kind: 'other', sourceId }, { kind: 'hint' }, { kind: 'hint', sourceId: '' }]) {
		const response = await client.send(hint, invalid);
		assert.equal(response.status, 400);
		assert.equal((await response.json()).error.type, 'invalid_message');
	}
	const mismatched = await client.send(hint, { kind: 'unknown', sourceId });
	assert.equal(mismatched.status, 409);
	assert.equal((await mismatched.json()).error.type, 'invalid_card_action');
	assert.equal(requests.length, 1);
	const newSource = await engine.submit(id, 'I would check the request.');
	finishTool(await nextResponse(), 'present_question', { prompt: original.items[0].prompt, choices: ['One payment', 'Two payments'] });
	const currentCard = questionnaireFromReplyData((await settled()).messages.at(-1).data);
	const currentHint = formatQuestionnaireAnswers(currentCard, [{ name: currentCard.items[0].name, values: [], help: 'hint' }]);
	assert.equal(currentHint, hint, 'the stale tab and current tab send the exact same words');
	assert.notDeepEqual(currentCard.items[0].choices, original.items[0].choices);
	const stale = await client.send(hint, { kind: 'hint', sourceId });
	assert.equal(stale.status, 409);
	assert.equal((await stale.json()).error.type, 'invalid_card_action');
	assert.equal((await engine.snapshot(id)).submissions.length, 2);
	const currentAction = { kind: 'hint', sourceId: newSource };
	const accepted = await client.send(currentHint, currentAction);
	assert.equal(accepted.status, 202);
	finishTool(await nextResponse(), 'present_question', followUpCard);
	const saved = await settled();
	assert.deepEqual(saved.messages.at(-2).metadata.cardHelp, currentAction);
	assert.deepEqual(questionnaireFromReplyData(saved.messages.at(-1).data).items[0].choices, currentCard.items[0].choices);
}));

test('a recovered Hint gives the tutor its recorded action after the original worker stops', () => withPaymentCard(async ({
	engine, reader, id, requests, original, sourceId, nextResponse, settled,
}) => {
	const text = formatQuestionnaireAnswers(original, [{ name: original.items[0].name, values: [], help: 'hint' }]);
	const action = { kind: 'hint', sourceId };
	const hintId = await engine.submit(id, text, undefined, action);
	await nextResponse();
	await engine.close();
	await reader.snapshot(id);
	const recovered = await nextResponse();
	assert.ok(tutorInstructions(requests.at(-1)).includes('Socratink card action: the learner pressed Hint.'));
	assert.equal(requests.at(-1).findLast((message) => message.role === 'user').content, text);
	finishTool(recovered, 'present_question', followUpCard);
	const history = await settled();
	assert.deepEqual(history.submissions.map((submission) => submission.outcome), ['completed', 'completed']);
	assert.equal(history.messages.at(-2).submissionId, hintId);
	assert.deepEqual(history.messages.at(-2).metadata.cardHelp, action);
}));

for (const repeatTap of [true, false]) {
	test(`after a canceled Hint, ${repeatTap ? 'retrying the tap' : 'sending the same words alone'} keeps its own origin`, () => withPaymentCard(async ({
		engine, reader, id, original, askForHint, nextResponse, settled,
	}) => {
		const stopped = await askForHint(original);
		await nextResponse();
		assert.equal(await engine.abort(id, stopped), true);
		const aborted = await settled();
		assert.equal(aborted.submissions.at(-1).outcome, 'aborted');
		const text = aborted.submissions.at(-1).text;
		const action = repeatTap ? aborted.messages.find((m) => m.role === 'user' && m.submissionId === stopped).metadata.cardHelp : undefined;
		await reader.submit(id, text, undefined, action);
		finishTool(await nextResponse(), 'present_question', followUpCard);
		const retried = await settled();
		assert.deepEqual(retried.messages.at(-2).metadata?.cardHelp, action);
		assert.equal(questionnaireFromReplyData(retried.messages.at(-1).data).items[0].prompt, repeatTap ? paymentQuestion.prompt : followUpCard.prompt);
	}));
}

for (const { name, tutorText, clue } of [
	{ name: 'a clue followed by two questions', tutorText: `${paymentClue} ${repeatedQuestions}`, clue: paymentClue },
	{ name: 'a single guiding question', tutorText: guidingQuestion, clue: guidingQuestion },
	{ name: 'two questions followed by a statement', tutorText: `${paymentClue} ${repeatedQuestions} Take your time.`, clue: paymentClue },
]) {
	test(`a marked Hint keeps the payment card answerable after reload with ${name}`, () => withPaymentCard(async ({
		id, reader, original, askForHint, nextResponse, settled,
	}) => {
		const hintTurn = await askForHint(original);
		finish(await nextResponse(), tutorText);
		const mark = await nextResponse();
		const pending = (await reader.snapshot(id)).messages.find((m) => m.role === 'assistant' && m.submissionId === hintTurn);
		finishTool(mark, 'mark_reveal', { kind: 'hint' });
		const reply = (await settled()).messages.at(-1);
		const retry = questionnaireFromReplyData(reply.data);
		assert.deepEqual(retry, original);
		const shownClue = tutorText.endsWith('Take your time.') ? reply.text.replace(/\s+Take your time\.$/u, '') : reply.text;
		assert.equal(shownClue, clue);
		assert.doesNotMatch(pending?.text ?? '', /new purchase|Which key/);
		assert.deepEqual(reply.data.reveal, [{ kind: 'hint' }]);
		assert.deepEqual(reply.tools.map((call) => [call.name, call.state, call.isError]), [['mark_reveal', 'done', false]]);
		const item = retry.items[0];
		const answer = formatQuestionnaireAnswers(retry, [{ name: item.name, values: [item.choices[0].value], freeform: 'One purchase.' }]);
		await reader.submit(id, answer);
		finish(await nextResponse(), 'What if the customer buys it again tomorrow?');
		const submitted = (await settled()).submissions.at(-1);
		assert.equal(submitted.outcome, 'completed');
		assert.equal(submitted.text, answer);
		assert.ok(submitted.text.endsWith(`: ${item.choices[0].label}\n  Reasoning: One purchase.`));
	}));
}

test('after repeated Hints the tutor receives the same question and shortcuts as the learner who types B', () => withPaymentCard(async ({
	id, reader, requests, original, askForHint, nextResponse, settled,
}) => {
	await askForHint(original);
	const fresh = await nextResponse();
	chunk(fresh, { content: guidingQuestion });
	finishTool(fresh, 'present_question', { ...paymentQuestion, reasoning: false }, 'fresh-payment');
	const first = (await settled()).messages.at(-1);
	const renewed = questionnaireFromReplyData(first.data);
	assert.deepEqual(renewed, original);
	assert.equal(first.text, guidingQuestion);
	assert.equal(first.data.reveal[0].kind, 'hint');

	await askForHint(renewed, first.submissionId);
	const wrong = await nextResponse();
	chunk(wrong, { content: paymentClue });
	finishTool(wrong, 'present_question', { prompt: 'What is the weather?', choices: ['Rain', 'Sun'] }, 'wrong-weather');
	const second = (await settled()).messages.at(-1);
	const retained = questionnaireFromReplyData(second.data);
	assert.deepEqual(retained, renewed);
	assert.equal(second.text, paymentClue);
	assert.equal(second.data.reveal[0].kind, 'hint');

	await reader.submit(id, 'I think it is B. Is that right?');
	finish(await nextResponse(), 'What was your reason?');
	await settled();
	const history = requests.at(-1);
	assert.equal(history.at(-1).content, 'I think it is B. Is that right?');
	for (const [callId, card] of [['wrong-weather', retained], ['fresh-payment', renewed]]) {
		const output = history.find((message) => message.role === 'tool' && message.tool_call_id === callId).content;
		const item = card.items[0];
		assert.ok(output.includes(item.prompt), output);
		assert.deepEqual(output.split('\n').filter((line) => /^[A-B]\. /u.test(line)),
			item.choices.map((choice) => `${choice.shortcut}. ${choice.label}`));
	}
}));

for (const [scenario, steering, next, retained] of [
	['repeats the same card', 'try-unaided', paymentQuestion, true],
	['follows an empty clue', 'try-unaided', paymentQuestion, true],
	['retries an interrupted request', 'try-unaided', paymentQuestion, true],
	['changes the question', 'try-unaided', { ...paymentQuestion, prompt: 'Which request needs a new payment key?' }, false],
	['changes the reasoning field', 'try-unaided', { ...paymentQuestion, reasoning: false }, false],
	['follows a turn without a card', 'try-unaided', paymentQuestion, false],
	['asks for a smaller step', 'smaller-step', paymentQuestion, false],
]) {
	test(`steering after a Hint ${scenario}: the learner and tutor receive the intended card order`, () => withPaymentCard(async ({
		id, engine, reader, requests, original, askForHint, nextResponse, settled,
	}) => {
		await askForHint(original);
		if (scenario === 'follows an empty clue') {
			finishTool(await nextResponse(), 'present_question', paymentQuestion, 'empty-clue');
			const assisted = questionnaireFromReplyData((await settled()).messages.at(-1).data);
			assert.match(assisted.items[0].description, /try Hint again/u);
		} else {
			finish(await nextResponse(), guidingQuestion);
			finishTool(await nextResponse(), 'mark_reveal', { kind: 'hint' });
			assert.deepEqual(questionnaireFromReplyData((await settled()).messages.at(-1).data), original);
		}

		const text = steeringMessages[steering];
		if (scenario === 'retries an interrupted request') {
			const attempt = await reader.submit(id, text);
			await nextResponse();
			await engine.abort(id, attempt);
			assert.equal((await settled()).submissions.at(-1).outcome, 'aborted');
		}
		if (scenario === 'follows a turn without a card') {
			await reader.submit(id, 'One purchase.');
			finish(await nextResponse(), 'What do you think happened?');
			await settled();
		}

		const callId = 'fresh-payment';
		await reader.submit(id, text);
		finishTool(await nextResponse(), 'present_question', next, callId);
		const shown = questionnaireFromReplyData((await settled()).messages.at(-1).data);
		const fresh = questionnaireFromReplyData(executeLearningTool('present_question', next, callId).data);
		assert.notDeepEqual(fresh.items[0].choices, original.items[0].choices);
		assert.deepEqual(shown, retained ? original : fresh);

		await reader.submit(id, 'B');
		finish(await nextResponse(), 'Why did you choose B?');
		await settled();
		const tool = requests.at(-1).find((message) => message.role === 'tool' && message.tool_call_id === callId);
		assert.deepEqual(tool.content.split('\n').filter((line) => /^[A-B]\. /u.test(line)),
			shown.items[0].choices.map((choice) => `${choice.shortcut}. ${choice.label}`));
	}));
}

function rewriteSavedRecords(target, id, containing, convert) {
	const db = new DatabaseSync(target.filename);
	try {
		const records = db.prepare('SELECT seq, writes FROM pi_commits WHERE namespace = ? AND instr(writes, ?) > 0').all(id, containing);
		assert.ok(records.length);
		const replace = db.prepare('UPDATE pi_commits SET writes = ? WHERE namespace = ? AND seq = ?');
		for (const { seq, writes } of records) {
			replace.run(JSON.stringify(JSON.parse(writes, (_key, value) => convert(value))), id, seq);
		}
	} finally { db.close(); }
}

test('reopening a historically shuffled Hint preserves what B meant for both learner and tutor', () => withPaymentCard(async ({
	target, id, reader, requests, original, askForHint, nextResponse, settled,
}) => {
	const oldCallId = 'fresh-payment';
	const oldArgs = { ...paymentQuestion, reasoning: false };
	const hintId = await askForHint(original);
	finishTool(await nextResponse(), 'present_question', oldArgs, oldCallId);
	await settled();

	// Earlier versions saved the shuffled result and sent those letters to the tutor.
	const choices = [
		{ value: 'retry-the-same-payment', label: 'Retry the same payment', shortcut: 'A' },
		{ value: 'make-a-separate-purchase', label: 'Make a separate purchase', shortcut: 'B' },
	];
	const oldItem = { name: 'item', prompt: paymentQuestion.prompt, choices, required: true, multiple: false };
	const oldCard = { kind: 'question', submitLabel: 'Submit', items: [oldItem] };
	const oldText = `Question shown to the learner: ${oldItem.prompt}\nChoices in displayed order:\nA. Retry the same payment\nB. Make a separate purchase`;
	assert.notDeepEqual(choices, original.items[0].choices);
	rewriteSavedRecords(target, id, oldCallId, (value) => value?.role === 'toolResult' && value.toolCallId === oldCallId
		? { ...value, content: [{ type: 'text', text: oldText }], details: { ...value.details, questionnaire: [oldCard] } } : value);

	const reopened = questionnaireFromReplyData((await reader.snapshot(id)).messages.at(-1).data);
	assert.deepEqual(reopened.items[0].choices, choices);
	assert.deepEqual(reopened.items[0].input, original.items[0].input);
	await askForHint(reopened, hintId);
	finishTool(await nextResponse(), 'present_question', paymentQuestion, 'next-hint');
	assert.deepEqual(questionnaireFromReplyData((await settled()).messages.at(-1).data), reopened);

	await reader.submit(id, 'B');
	finish(await nextResponse(), 'How did you decide?');
	assert.equal((await settled()).messages.at(-2).text, 'B');
	const request = requests.at(-1);
	assert.equal(request.at(-1).content, 'B');
	for (const callId of [oldCallId, 'next-hint']) {
		assert.equal(request.find((message) => message.role === 'tool' && message.tool_call_id === callId).content, oldText);
	}
}));

for (const retainedSource of [false, true]) {
	test(`reopening old help with source card = ${retainedSource} preserves recorded assistance without asserting a tap`, () => withPaymentCard(async ({
		target, id, engine, reader, original, askForHint, nextResponse, settled,
	}) => {
		await askForHint(original);
		finish(await nextResponse(), guidingQuestion);
		finishTool(await nextResponse(), 'mark_reveal', { kind: 'hint' });
		await settled();
		await engine.submit(id, 'One.');
		finish(await nextResponse(), 'What tells you that?');
		await settled();

		// Both old formats saved the same text for a click and a typed answer.
		rewriteSavedRecords(target, id, '"cardHelp"', (value) => {
			if (!value?.cardHelp) return value;
			const { cardHelp, ...previous } = value;
			return retainedSource ? { ...previous, hintCardFrom: cardHelp.sourceId } : previous;
		});

		const history = await reader.snapshot(id);
		assert.equal(history.messages[3].text, guidingQuestion);
		assert.equal(Boolean(questionnaireFromReplyData(history.messages[3].data)), retainedSource);
		assert.equal(history.messages[2].metadata?.cardHelp, undefined);
		assert.deepEqual(history.messages[3].data.reveal, [{ kind: 'hint' }]);
		assert.equal(history.messages[4].text, 'One.');
		assert.equal(history.messages[5].text, 'What tells you that?');
	}));
}

test('a reveal after the learner asks for the answer is recorded as requested, even when the tutor omits it (#133)', async () => fixture(async ({ responses, options }) => {
	const background = [];
	const engine = await openEngine({ ...options, keepAlive: (work) => background.push(work) });
	try {
		await engine.submit('learner:asked', 'Why do the seasons change? Just tell me the answer.');
		await until(async () => responses.length, (count) => count === 1);
		chunk(responses[0], { tool_calls: [{ index: 0, id: 'reveal_1', type: 'function',
			function: { name: 'mark_reveal', arguments: JSON.stringify({ kind: 'full_answer' }) } }] });
		chunk(responses[0], {}, 'tool_calls');
		responses[0].end('data: [DONE]\n\n');
		await until(async () => responses.length, (count) => count === 2);
		finish(responses[1], 'Seasons come from the tilt of the axis. If Earth had no tilt, what would change?');
		const settled = await until(() => engine.snapshot('learner:asked'), (value) => value.submissions[0]?.outcome === 'completed');
		const reply = settled.messages.find((message) => message.role === 'assistant');
		assert.deepEqual(reply.data?.reveal, [{ kind: 'full_answer', requested: true }]);
	} finally { await engine.close(); }
}));

test('a failure log line names hashed session, submission, model and provider status, never the conversation id', async () => {
	const { logTurn, reportFailure } = await import('../src/server/logging.ts');
	const errors = [], lines = [];
	const { error, log } = console;
	console.error = (line) => errors.push(line);
	console.log = (line) => lines.push(line);
	try {
		reportFailure('submission_failed', { conversationId: 'guest-user:nonce', submissionId: '5', model: 'synthetic/model', providerStatus: 429 });
		reportFailure('submission_recovery', { conversationId: 'guest-user:nonce' });
		reportFailure('request_failed');
		reportFailure('probe_failed', { providerStatus: null });
		logTurn({ conversationId: 'guest-user:nonce', submissionId: '5', latencyMs: 90, status: 'failed', providerStatus: 429 });
	} finally { console.error = error; console.log = log; }
	const [failed, recovery, request, probe] = errors.map((line) => JSON.parse(line));
	const turn = JSON.parse(lines[0]);
	assert.deepEqual(failed, { event: 'socratink_failure', category: 'submission_failed', session: turn.session,
		submission: '5', model: 'synthetic/model', providerStatus: 429 }, 'a failure line joins its turn line by session and submission');
	assert.deepEqual(recovery, { event: 'socratink_failure', category: 'submission_recovery', session: turn.session });
	assert.deepEqual(request, { event: 'socratink_failure', category: 'request_failed' });
	assert.deepEqual(probe, { event: 'socratink_failure', category: 'probe_failed', providerStatus: null });
	assert.equal(errors.join('').includes('guest-user'), false);
});

test('a turn log line names route, hashed session, model, latency and status, never the conversation id', async () => {
	const { logTurn } = await import('../src/server/logging.ts');
	const lines = [];
	const log = console.log;
	console.log = (line) => lines.push(line);
	try {
		logTurn({ conversationId: 'guest-user:nonce', submissionId: '4', latencyMs: 812, model: 'synthetic/model', status: 'completed' });
		logTurn({ conversationId: 'guest-user:nonce', submissionId: '5', latencyMs: 90, status: 'failed', providerStatus: 429 });
	} finally { console.log = log; }
	const [completed, failed] = lines.map((line) => JSON.parse(line));
	assert.deepEqual(Object.keys(completed), ['event', 'route', 'session', 'submission', 'model', 'latencyMs', 'status']);
	assert.equal(completed.event, 'socratink_turn');
	assert.equal(completed.route, '/api/agents/chat');
	assert.match(completed.session, /^[0-9a-f]{12}$/);
	assert.equal(failed.session, completed.session, 'turns of one conversation share a session hash');
	assert.equal(lines.join('').includes('guest-user'), false);
	assert.deepEqual({ model: failed.model, status: failed.status, error: failed.error, providerStatus: failed.providerStatus },
		{ model: null, status: 'failed', error: 'model_request_failed', providerStatus: 429 });
});

test('a completed reply that wrote a tool input as text is counted, and a clean one is not', async () => fixture(async ({ responses, options }) => {
	const reports = [];
	const engine = await openEngine({ ...options, report: (category, detail) => reports.push([category, detail.submissionId]) });
	const id = 'learner:tool-text';
	try {
		const clean = await engine.submit(id, 'Why is the sky blue?');
		await until(async () => responses.length, (value) => value === 1);
		finish(responses.at(-1), 'What do you notice at noon?');
		await until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'completed');
		const leaked = await engine.submit(id, 'Light scatters.');
		await until(async () => responses.length, (value) => value === 2);
		finish(responses.at(-1), 'Right.\n\n{"kind":"partial","target":"Scattering"} What about sunset?');
		// The engine asks once more for the real mark_reveal call; that round writes only the question.
		await until(async () => {
			for (const response of responses) if (!response.writableEnded) finish(response, 'What about sunset?');
			return engine.snapshot(id);
		}, (value) => value.submissions.at(-1)?.outcome === 'completed');
		await until(async () => reports.length, (value) => value >= 1);
		assert.deepEqual(reports, [['tool_text_hidden', leaked]], `only the reply with tool JSON counts, not ${clean}`);
	} finally { await engine.close(); }
}));

test('the same words right after a completed turn are counted as a repeated send, and nothing else is', async () => fixture(async ({ responses, options }) => {
	const reports = [];
	const engine = await openEngine({ ...options, report: (category, detail) => reports.push([category, detail.submissionId]) });
	const id = 'learner:repeat';
	let sent = 0;
	const turn = async (text, settle = finish) => {
		const submissionId = await engine.submit(id, text);
		sent++;
		await until(async () => responses.length, (value) => value === sent);
		settle(responses.at(-1));
		return submissionId;
	};
	try {
		const first = await turn('Why is the sky blue?');
		await until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'completed');
		await turn('Why is the sky blue?');
		assert.deepEqual(reports, [['repeated_send', first]], 'only the repeat after a completed turn counts');
		await until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'completed');
		await turn('How do clouds form?');
		await until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'completed');
		const stopped = await turn('Stop this.', () => {});
		await until(() => engine.snapshot(id), (value) => !!value.messages.at(-1)?.reasoning);
		assert.equal(await engine.abort(id, stopped), true);
		await until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'aborted');
		await turn('Stop this.');
		assert.deepEqual(reports, [['repeated_send', first]], 'a new topic or a retry after Cancel is not a repeat');
		const settled = () => until(() => engine.snapshot(id), (value) => value.submissions.at(-1)?.outcome === 'completed');
		await settled();
		await turn(steeringMessages['smaller-step']);
		await settled();
		await turn(steeringMessages['smaller-step']);
		await settled();
		await turn('Explain tides.', (response) => finish(response, ''));
		await settled();
		await turn('Explain tides.');
		await settled();
		// A reply with only the quiet mark_reveal tool shows nothing, so the browser offers Retry.
		await engine.submit(id, 'Explain rain.');
		await until(async () => responses.length, (value) => value === sent + 1);
		finishTool(responses.at(-1), 'mark_reveal', { kind: 'hint' });
		for (let answered = sent + 1; ;) {
			const state = await engine.snapshot(id);
			if (state.submissions.at(-1)?.outcome === 'completed') break;
			if (responses.length > answered) finish(responses[answered++], '');
			await delay(20);
		}
		sent = responses.length;
		const quiet = (await engine.snapshot(id)).messages.at(-1);
		assert.deepEqual([quiet.text, quiet.tools?.map(({ name }) => name)], ['', ['mark_reveal']]);
		await turn('Explain rain.');
		assert.deepEqual(reports, [['repeated_send', first]], 'a steering button pressed twice, or a retry after a reply the browser shows as empty, is not a repeat');
	} finally { await engine.close(); }
}));
