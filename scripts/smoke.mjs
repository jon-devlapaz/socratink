import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm, symlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createStreamClient } from '../src/ui/client/conversation-stream.ts';
import { presentQuestionRetryBodies } from '../src/learning/present-question.ts';
import { markRevealRetryBodies } from '../src/learning/mark-reveal.ts';
import { cardReasoningLead, formatQuestionnaireAnswers } from '../src/questionnaire.ts';
import { namespacedConversationId } from '../src/config/session.ts';
import { appConfig } from '../src/config/app.config.ts';
import { conversationTitle } from '../src/config/conversations.ts';
import { revealExample } from '../src/reveal.ts';
import { visibleTurnsFromHistory } from '../src/ui/chat-turns.ts';
import { mintSessionFixture } from './session-fixture.mjs';
import { refuseStaleDist } from './dist-freshness.mjs';

refuseStaleDist();

const initialMessage =
	'Help me reason about recovery when an agent response stream disconnects after its request may already be admitted.';
const baselineChoice = 'Send the same message again';
const baselineReason = 'The disconnected stream looks like a failed request.';
const comparisonChoice = 'Whether the local loading indicator stopped';
const comparisonReason = 'The indicator is the only failure signal visible in the browser.';
const revisedChoice = 'Recheck the admitted request by its stable submission identifier';
const revisedReason = 'Local observation can fail while admitted work continues, so resending can duplicate the work.';
const baselineAnswer = `Questionnaire answers:\n- What should the client do first when admission is uncertain?: ${baselineChoice}, ${baselineReason}`;
const comparisonAnswer = `Questionnaire answers:\n- Which observation best distinguishes safe recovery from duplicate work?: ${comparisonChoice}, ${comparisonReason}`;
const revisedAnswer = `Questionnaire answers:\n- What is your revised recovery action?: ${revisedChoice}, ${revisedReason}`;
// The browser sends a card's choice and reasoning as fields, so the tutor reads the reasoning on its own line (#259).
const browserSentAnswers = new Map([
	[baselineAnswer, baselineAnswer.replace(`, ${baselineReason}`, `${cardReasoningLead}${baselineReason}`)],
	[comparisonAnswer, comparisonAnswer.replace(`, ${comparisonReason}`, `${cardReasoningLead}${comparisonReason}`)],
	[revisedAnswer, revisedAnswer.replace(`, ${revisedReason}`, `${cardReasoningLead}${revisedReason}`)],
]);
const assistanceText =
	'A stable submission identifier is evidence that work may continue after the response stream is lost. Rechecking that submission preserves one admission, while resending can create duplicate work. This information was supplied by Socratink.';
const finalSummary = `Your baseline decision was ${baselineChoice}. Socratink supplied the distinction between losing local observation and losing admitted work. Your revised decision was ${revisedChoice}. This is evidence from this session, not proof of mastery or durable learning.`;
const answerRequest = 'Just tell me the answer.';
const transferPresent = {
	prompt: 'Which request should reuse the first idempotency key?',
	choices: ['A retry of the same payment', 'A second, separate purchase'],
	reasoning: true,
};
const hintRequest = formatQuestionnaireAnswers(
	{ items: [{ name: 'item', prompt: transferPresent.prompt, choices: [] }] }, [{ name: 'item', values: [], help: 'hint' }]);
const hintText = 'Think about which request the payment provider has already seen.';
const scaffoldReveal = { kind: 'hint' };
const unsureReply = 'Honestly no idea, I do not know where to start.';
const scaffoldText = 'Picture paying twice for one coffee. What would the server need to remember?';
const unboxedBaseline =
	'Which recovery action should the client take first?\n\n1. Recheck the admitted request by its stable submission identifier\n2. Send the same message again\n3. Start a new conversation\n4. Assume the request failed';
const baselinePresent = {
	prompt: 'What should the client do first when admission is uncertain?',
	choices: [
		'Recheck the admitted request by its stable submission identifier',
		'Send the same message again',
		'Start a new conversation',
		'Assume the request failed',
	],
	reasoning: true,
};
const baselineUnknown = formatQuestionnaireAnswers(
	{ items: [{ name: 'item', prompt: baselinePresent.prompt, choices: [] }] }, [{ name: 'item', values: [], help: 'unknown' }]);
const baselineHint = 'Think about which part of the request the server could have seen.';
const comparisonPresent = {
	prompt: 'Which observation best distinguishes safe recovery from duplicate work?',
	choices: [
		'Whether the server issued a stable submission identifier',
		'Whether the local loading indicator stopped',
		'How long the learner message is',
		'Which model was selected',
	],
	reasoning: true,
};
const revisedPresent = {
	prompt: 'What is your revised recovery action?',
	choices: baselinePresent.choices,
	reasoning: true,
};
const baselineQuestionnaire = {
	kind: 'question', submitLabel: 'Submit',
	items: [{
		name: 'item', prompt: baselinePresent.prompt, required: true, multiple: false,
		choices: [
			{ value: 'recheck-the-admitted-request-by-its-stable-submission-identifier', label: baselinePresent.choices[0] },
			{ value: 'send-the-same-message-again', label: baselineChoice },
			{ value: 'start-a-new-conversation', label: 'Start a new conversation' },
			{ value: 'assume-the-request-failed', label: 'Assume the request failed' },
		],
		input: { label: 'Your reasoning' },
	}],
};
const comparisonQuestionnaire = {
	kind: 'question', submitLabel: 'Submit',
	items: [{
		name: 'item', prompt: comparisonPresent.prompt, required: true, multiple: false,
		choices: [
			{ value: 'whether-the-server-issued-a-stable-submission-identifier', label: comparisonPresent.choices[0] },
			{ value: 'whether-the-local-loading-indicator-stopped', label: comparisonChoice },
			{ value: 'how-long-the-learner-message-is', label: 'How long the learner message is' },
			{ value: 'which-model-was-selected', label: 'Which model was selected' },
		],
		input: { label: 'Your reasoning' },
	}],
};
const revisedQuestionnaire = {
	...baselineQuestionnaire,
	items: [{ ...baselineQuestionnaire.items[0], prompt: revisedPresent.prompt }],
};
const transferQuestionnaire = {
	kind: 'question', submitLabel: 'Submit',
	items: [{
		name: 'item', prompt: transferPresent.prompt, required: true, multiple: false,
		choices: [
			{ value: 'a-retry-of-the-same-payment', label: 'A retry of the same payment' },
			{ value: 'a-second-separate-purchase', label: 'A second, separate purchase' },
		],
		input: { label: 'Your reasoning' },
	}],
};
const smokeSessionSecret = 'socratink-smoke-session-secret';
const sockets = new Set();

function listen(server) {
	return new Promise((resolve, reject) => {
		server.once('error', reject);
		server.listen(0, '127.0.0.1', () => {
			server.off('error', reject);
			resolve(server.address().port);
		});
	});
}

function close(server) {
	return new Promise((resolve, reject) => {
		server.close((error) => (error ? reject(error) : resolve()));
		for (const socket of sockets) socket.destroy();
	});
}

async function waitForServer(url, process, timeoutMs = 10_000) {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		if (process.exitCode !== null) throw new Error(`Socratink server exited with code ${process.exitCode}`);
		try {
			const response = await fetch(url);
			if (response.ok) return response;
		} catch {}
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error(`Socratink server did not become ready within ${timeoutMs}ms`);
}

function writeCompletion(response, id, deltas) {
	response.writeHead(200, {
		'content-type': 'text/event-stream',
		'cache-control': 'no-cache',
		connection: 'keep-alive',
	});
	const chunks = [
		...deltas.map((delta) => ({
			id,
			object: 'chat.completion.chunk',
			created: 0,
			model: 'auto',
			choices: [delta],
		})),
		{
			id,
			object: 'chat.completion.chunk',
			created: 0,
			model: 'auto',
			choices: [],
			usage: { prompt_tokens: 8, completion_tokens: 8, total_tokens: 16 },
		},
	];
	for (const chunk of chunks) response.write(`data: ${JSON.stringify(chunk)}\n\n`);
	response.end('data: [DONE]\n\n');
}

function questionnaireFromReply(reply, expected, label) {
	const actual = reply.data?.questionnaire?.at(-1);
	const byValue = (definition) => ({ ...definition, items: definition.items.map((item) => ({
		...item, choices: item.choices.map(({ shortcut: _shortcut, ...choice }) => choice)
			.sort((left, right) => left.value.localeCompare(right.value)),
	})) });
	assert.deepEqual(byValue(actual), byValue(expected), `${label} questionnaire should be validated`);
	for (const item of actual.items) {
		assert.deepEqual(item.choices.map((choice) => choice.shortcut),
			item.choices.map((_, index) => String.fromCharCode(65 + index)), `${label} choices are lettered in displayed order`);
	}
	return actual;
}

function questionnaireParts(message) {
	return message.parts
		.filter((part) => part.type === 'data-questionnaire')
		.map((part) => part.data);
}

function revealParts(message) {
	return message.parts.filter((part) => part.type === 'data-reveal').map((part) => part.data);
}

function assertProviderReceived(messages, expected) {
	const serialized = JSON.stringify(messages);
	const escaped = JSON.stringify(expected).slice(1, -1);
	assert.ok(serialized.includes(escaped), `provider should receive ${expected}`);
}

function scriptedCompletionDeltas({ text, tools, finishReason }) {
	return [
		{ index: 0, delta: { role: 'assistant' }, finish_reason: null },
		...(text ? [{ index: 0, delta: { content: text }, finish_reason: null }] : []),
		...(tools ?? []).map((tool, index) => ({
			index: 0,
			delta: {
				tool_calls: [
					{
						index,
						id: tool.id,
						type: 'function',
						function: { name: tool.name, arguments: JSON.stringify(tool.arguments) },
					},
				],
			},
			finish_reason: null,
		})),
		{ index: 0, delta: {}, finish_reason: finishReason },
	];
}

function presentQuestionCall(id, input) {
	return { id, name: 'present_question', arguments: input };
}

const scriptedProviderTurns = [
	{
		expectedMessages: [initialMessage],
		text: unboxedBaseline,
		finishReason: 'stop',
	},
	{
		expectedMessages: [initialMessage, presentQuestionRetryBodies.unboxed],
		tools: [presentQuestionCall('call_baseline', baselinePresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [baselineAnswer],
		tools: [presentQuestionCall('call_comparison', comparisonPresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [baselineAnswer, comparisonAnswer],
		text: assistanceText,
		tools: [{ id: 'call_reveal', name: 'mark_reveal', arguments: revealExample }],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [assistanceText],
		tools: [presentQuestionCall('call_revision', revisedPresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [`Questionnaire answers:\n- I can show a full answer.: See it`],
		text: assistanceText,
		tools: [{ id: 'call_permitted_reveal', name: 'mark_reveal', arguments: revealExample },
			presentQuestionCall('call_permitted_revision', revisedPresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [baselineAnswer, comparisonAnswer, revisedAnswer],
		text: finalSummary,
		finishReason: 'stop',
	},
	{
		expectedMessages: [answerRequest],
		tools: [presentQuestionCall('call_transfer', transferPresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [hintRequest],
		text: hintText,
		tools: [presentQuestionCall('call_transfer_again', transferPresent)],
		finishReason: 'tool_calls',
	},
	{
		expectedMessages: [unsureReply],
		text: scaffoldText,
		finishReason: 'stop',
	},
	{
		expectedMessages: [unsureReply, markRevealRetryBodies.unmarked],
		tools: [{ id: 'call_scaffold_reveal', name: 'mark_reveal', arguments: scaffoldReveal }],
		finishReason: 'tool_calls',
	},
];

let providerScript = scriptedProviderTurns;
let providerTurns = 0;
let judgeCalls = 0;
const fakeProvider = createServer(async (request, response) => {
	assert.equal(request.method, 'POST');
	assert.equal(request.url, '/v1/chat/completions');
	assert.equal(request.headers.authorization, 'Bearer smoke-test-key');

	let body = '';
	for await (const chunk of request) body += chunk;
	const payload = JSON.parse(body);
	assert.equal(payload.model, 'auto');
	assert.equal(payload.stream, true);
	// Skill map judging is always on: its map and grade calls carry no tools. They get an empty answer the judge
	// rejects, so no map is drawn and the scripted tutor turns below stay the smoke's subject.
	if (!payload.tools) {
		judgeCalls += 1;
		writeCompletion(response, `chatcmpl-judge-${judgeCalls}`, scriptedCompletionDeltas({ text: '{}', finishReason: 'stop' }));
		return;
	}
	assert.ok(JSON.stringify(payload.tools).includes('present_question'));
	assert.ok(JSON.stringify(payload.tools).includes('mark_reveal'));

	const turn = providerScript[providerTurns];
	assert.ok(turn, 'the smoke should use only scripted provider calls');
	providerTurns += 1;
	for (const expected of turn.expectedMessages) assertProviderReceived(payload.messages, expected);
	writeCompletion(response, `chatcmpl-smoke-${providerTurns}`, scriptedCompletionDeltas(turn));
});
fakeProvider.on('connection', (socket) => {
	sockets.add(socket);
	socket.once('close', () => sockets.delete(socket));
});

let appProcess;
let stderr = '';
let appDirectory;

function startApp(appPort, providerPort) {
	const child = spawn(process.execPath, ['dist/server.mjs'], {
		cwd: appDirectory,
		env: {
			...process.env,
			NODE_ENV: 'development',
			DATABASE_URL: '',
			VERCEL: '',
			GOOGLE_CLIENT_ID: '',
			GOOGLE_CLIENT_SECRET: '',
			GITHUB_CLIENT_ID: '',
			GITHUB_CLIENT_SECRET: '',
			AUTH_REDIRECT_BASE_URL: '',
			PORT: String(appPort),
			SESSION_SECRET: smokeSessionSecret,
			JON_LOCAL_BASE_URL: `http://127.0.0.1:${providerPort}/v1`,
			JON_LOCAL_API_KEY: 'smoke-test-key',
			JON_LOCAL_MODEL_ID: 'auto',
		},
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	child.stderr.on('data', (chunk) => {
		stderr += chunk;
	});
	return child;
}

async function stopApp(child) {
	if (child?.exitCode !== null) return;
	child.kill('SIGTERM');
	await new Promise((resolve) => child.once('exit', resolve));
}

try {
	const providerPort = await listen(fakeProvider);
	const portProbe = createServer();
	const appPort = await listen(portProbe);
	await close(portProbe);

	appDirectory = await mkdtemp(join(tmpdir(), 'socratink-smoke-'));
	await cp('dist', join(appDirectory, 'dist'), { recursive: true });
	await symlink(resolve('node_modules'), join(appDirectory, 'node_modules'), 'dir');
	appProcess = startApp(appPort, providerPort);

	const origin = `http://127.0.0.1:${appPort}`;
	const health = await waitForServer(`${origin}/healthz`, appProcess);
	assert.deepEqual(await health.json(), { status: 'ok', inference: 'local' });

	const root = await fetch(`${origin}/`);
	assert.equal(root.status, 200);
	const html = await root.text();
	assert.match(html, /<title>Socratink<\/title>/);
	assert.doesNotMatch(html, /Log in with ChatGPT/);
	assert.doesNotMatch(html, /Log in with Claude/);
	const browserRoute = await fetch(`${origin}/interview-demo`);
	assert.equal(browserRoute.status, 200, 'unknown browser route should receive the SPA');
	assert.match(await browserRoute.text(), /<title>Socratink<\/title>/);

	for (const method of ['GET', 'POST']) {
		const unknownApiRoute = await fetch(`${origin}/api/does-not-exist`, { method });
		assert.equal(unknownApiRoute.status, 404, `${method} unknown API route should return 404`);
		assert.match(
			unknownApiRoute.headers.get('content-type') ?? '',
			/^application\/json(?:;|$)/,
			`${method} unknown API route should return JSON`,
		);
		assert.deepEqual(await unknownApiRoute.json(), {
			error: { type: 'not_found', message: 'API route not found.' },
		});
	}

	const assetPaths = [...html.matchAll(/(?:src|href)="([^"?#]*assets\/[^"?#]+)"/g)].map((match) => match[1]);
	assert.ok(assetPaths.length >= 2, 'expected built JavaScript and CSS assets');
	for (const path of assetPaths) {
		const asset = await fetch(new URL(path, origin));
		assert.equal(asset.status, 200, `asset ${path} should load`);
		assert.ok((await asset.arrayBuffer()).byteLength > 0, `asset ${path} should not be empty`);
	}

	const unauthenticatedChat = await fetch(`${origin}/api/agents/chat/smoke-conversation`);
	assert.equal(unauthenticatedChat.status, 401, 'Chat without a session cookie should return 401');
	assert.deepEqual(await unauthenticatedChat.json(), {
		error: { type: 'unauthorized', message: 'A signed session is required.' },
	});

	const session = await mintSessionFixture(origin);

	const foreignChat = await fetch(
		`${origin}/api/agents/chat/${encodeURIComponent('other-user:nonce')}`,
		{ headers: { cookie: session.cookie } },
	);
	assert.equal(foreignChat.status, 403, 'Chat with a foreign conversation id should return 403');
	assert.deepEqual(await foreignChat.json(), {
		error: { type: 'forbidden', message: 'This conversation does not belong to the current session.' },
	});

	const conversationId = namespacedConversationId(session.userId, 'smoke');
	const client = createStreamClient({
		url: `${origin}/api/agents/chat/${encodeURIComponent(conversationId)}`,
		headers: { cookie: session.cookie },
	});
	const baseline = await client.read(
		await client.send({ message: { kind: 'user', body: initialMessage } }),
	);
	const baselineCard = questionnaireFromReply(baseline, baselineQuestionnaire, 'baseline');

	const comparison = await client.read(
		await client.send({ message: { kind: 'user', body: baselineAnswer } }),
	);
	const comparisonCard = questionnaireFromReply(comparison, comparisonQuestionnaire, 'comparison');

	const pendingReveal = await client.read(
		await client.send({ message: { kind: 'user', body: comparisonAnswer } }),
	);
	assert.equal(pendingReveal.text, '', 'the answer waits for permission');
	assert.equal(pendingReveal.data?.reveal, undefined);
	const consent = pendingReveal.data?.questionnaire?.at(-1);
	assert.deepEqual(consent.items[0].choices.map((choice) => choice.label), ['See it', 'Try once more']);
	const seeAnswer = formatQuestionnaireAnswers(consent, [{ name: 'item', values: ['see-it'] }]);
	const revision = await client.read(
		await client.send({ message: { kind: 'user', body: seeAnswer } }),
	);
	assert.equal(revision.text, assistanceText);
	const revisedCard = questionnaireFromReply(revision, revisedQuestionnaire, 'revision');
	assert.deepEqual(revision.data?.reveal?.at(-1), revealExample, 'revision should record reveal provenance');

	const complete = await client.read(
		await client.send({ message: { kind: 'user', body: revisedAnswer } }),
	);
	assert.equal(complete.text, finalSummary);
	assert.equal(providerTurns, 7, 'the completed loop includes one permitted reveal provider call');

	await stopApp(appProcess);
	appProcess = startApp(appPort, providerPort);
	await waitForServer(`${origin}/healthz`, appProcess);
	const restored = await client.history();
	const visibleMessages = restored.messages.filter((message) => message.display === 'visible');
	const visibleTurns = visibleTurnsFromHistory(restored);
	assert.deepEqual(
		visibleTurns.map(({ role, text }) => ({ role, text })),
		[
			{ role: 'You', text: initialMessage },
			{ role: 'Assistant', text: '' },
			{ role: 'You', text: baselineAnswer },
			{ role: 'Assistant', text: '' },
			{ role: 'You', text: comparisonAnswer },
			{ role: 'Assistant', text: '' },
			{ role: 'You', text: seeAnswer },
			{ role: 'Assistant', text: assistanceText },
			{ role: 'You', text: revisedAnswer },
			{ role: 'Assistant', text: finalSummary },
		],
		'completed loop should restore the learner-visible turns in order',
	);
	const listed = await fetch(`${origin}${appConfig.conversationsPath}`, { headers: { cookie: session.cookie } });
	assert.equal(listed.status, 200);
	assert.deepEqual((await listed.json()).conversations.map(({ id, title }) => ({ id, title })),
		[{ id: conversationId, title: conversationTitle(initialMessage) }],
		'History lists the conversation after a restart, titled by its first admitted message');
	assert.deepEqual((await (await fetch(`${origin}${appConfig.conversationsPath}`,
		{ headers: { cookie: (await mintSessionFixture(origin)).cookie } })).json()).conversations, [],
		'another learner sees none of it');
	// The corrected reply boxed the listed choices, so the card alone asks them (#163).
	assert.equal(visibleTurns[1]?.text, '', 'the listed choices show once, on the card');
	assert.deepEqual(visibleTurns[1]?.questionnaire, baselineCard);
	assert.deepEqual(visibleTurns[3]?.questionnaire, comparisonCard);
	assert.deepEqual(visibleTurns[5]?.questionnaire, consent);
	assert.deepEqual(visibleTurns[7]?.questionnaire, revisedCard);
	assert.equal(visibleTurns[7]?.tools, undefined, 'mark_reveal is not card chrome');
	assert.deepEqual(visibleTurns[7]?.reveal, revealExample, 'supplied text keeps its display mark after restart');
	assert.equal(visibleTurns[9]?.questionnaire, undefined, 'final summary should not present a questionnaire');
	assert.equal(visibleTurns[9]?.tools, undefined, 'final summary should not show tool chrome');
	assert.deepEqual(
		visibleMessages.flatMap(questionnaireParts),
		[baselineCard, comparisonCard, consent, revisedCard],
		'completed loop should restore all questionnaire data parts',
	);
	assert.deepEqual(
		visibleMessages.flatMap(revealParts),
		[revealExample],
		'completed loop should restore reveal provenance on the assistance turn',
	);

	const transfer = await client.read(
		await client.send({ message: { kind: 'user', body: answerRequest } }),
	);
	questionnaireFromReply(transfer, transferQuestionnaire, 'transfer');
	const hinted = await client.read(
		await client.send({ message: { kind: 'user', body: hintRequest, cardHelp: { kind: 'hint', sourceId: transfer.submissionId } } }),
	);
	assert.equal(hinted.text, hintText);
	questionnaireFromReply(hinted, transferQuestionnaire, 'card asked again after a hint');
	assert.deepEqual(hinted.data?.reveal?.at(-1), { kind: 'hint', target: transferPresent.prompt },
		'card help counts as assistance even when the tutor skips mark_reveal');
	const scaffold = await client.read(
		await client.send({ message: { kind: 'user', body: unsureReply } }),
	);
	assert.equal(scaffold.text, scaffoldText, 'the correction labels the reply without repeating it');
	assert.deepEqual(scaffold.data?.reveal?.at(-1), scaffoldReveal, 'an unmarked reply to a plea for help gets one correction');
	assert.equal(providerTurns, 11, 'consent adds one reveal call; only the unmarked reply takes a correction call');
	const relabeled = visibleTurnsFromHistory(await client.history()).slice(-4);
	assert.equal(relabeled[0].shownText, 'You asked for a hint', 'saved history identifies the card button');
	assert.deepEqual(relabeled.map(({ role, text, reveal }) => ({ role, text, reveal })), [
		{ role: 'You', text: hintRequest, reveal: undefined },
		{ role: 'Assistant', text: hintText, reveal: { kind: 'hint', target: transferPresent.prompt } },
		{ role: 'You', text: unsureReply, reveal: undefined },
		{ role: 'Assistant', text: scaffoldText, reveal: scaffoldReveal },
	], 'help labels survive a history read');

	// The browser checks run unless REVEAL_BROWSER=0. They were opt-in, so the plain command passed in 2 s while CI's
	// run of the same script failed: 6 red PR runs in two weeks were in this part (CI history, 2026-12-26).
	const browserChecks = process.env.REVEAL_BROWSER !== '0';
	if (browserChecks) {
		providerScript = [
			...scriptedProviderTurns.slice(0, 2),
			{ expectedMessages: [baselineUnknown], text: baselineHint, finishReason: 'stop' },
			{ expectedMessages: [baselineUnknown, markRevealRetryBodies.requested],
				tools: [{ id: 'call_unknown_hint', name: 'mark_reveal', arguments: { kind: 'hint' } }], finishReason: 'tool_calls' },
			...scriptedProviderTurns.slice(2).map((turn) => ({
				...turn,
				expectedMessages: turn.expectedMessages.map((message) => browserSentAnswers.get(message) ?? message),
			})),
		];
		providerTurns = 0;
		const { verifyRevealBrowser } = await import('./reveal-browser-smoke.mjs');
		await verifyRevealBrowser({ origin, session, sessionSecret: smokeSessionSecret, savedConversationId: conversationId, initialMessage, assistanceText,
			baselineChoice, baselineReason, baselineHint, comparisonChoice, comparisonReason, revisedChoice, revisedReason });
	}
	console.log(
		`smoke passed: health, SPA fallback, unknown API 404s, session 401/403, ${assetPaths.length} assets, present_question retry, mark_reveal, card help, reveal correction, learning exchange, restart persistence, ${browserChecks ? 'browser checks' : 'NO browser checks (REVEAL_BROWSER=0): CI runs them'}`,
	);
} catch (error) {
	if (stderr) process.stderr.write(`\nSocratink server stderr:\n${stderr}`);
	throw error;
} finally {
	await stopApp(appProcess);
	if (fakeProvider.listening) await close(fakeProvider);
	if (appDirectory) await rm(appDirectory, { recursive: true, force: true });
}
