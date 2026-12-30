import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { decideMarks, goals, held, marksIn, runPageMarker, type Mark, type MarkLine } from './page-marker.ts';
import { callLedger } from './spend.ts';

type Body = { model: string; output_config?: { effort?: string; format?: { type: string } } };
/** The run against a stand-in for the Claude API, which marks every answer right and names a slip. */
async function played({ busy = () => false, ...options }: Partial<Parameters<typeof runPageMarker>[0]> & { busy?: (body: Body, before: number) => boolean } = {}) {
	const bodies: Body[] = [];
	const server = createServer(async (request, response) => {
		let text = '';
		for await (const chunk of request) text += chunk;
		const body = JSON.parse(text) as Body;
		const before = bodies.filter(({ model }) => model === body.model).length;
		bodies.push(body);
		if (busy(body, before)) { response.writeHead(529, { 'content-type': 'application/json' }); response.end('{"type":"error","error":{"type":"overloaded_error","message":"Overloaded"}}'); return; }
		const said = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', slip: 'says 1850' });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		const events = [{ type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: body.model, content: [], usage: { input_tokens: 5, output_tokens: 1 } } },
			{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: said } }, { type: 'content_block_stop', index: 0 },
			{ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 9 } }, { type: 'message_stop' }];
		response.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(''));
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const config = (modelId: string) => ({ provider: 'jon-local', modelId, api: 'anthropic-messages', baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, apiKey: 'synthetic', contextWindow: 200_000, maxTokens: 8000, reasoningEffort: 'low' }) as unknown as ModelConfig;
	const printed: string[] = [];
	try {
		await runPageMarker({ runs: 3, sonnet: config('claude-sonnet-5-5'), print: (line) => printed.push(line), ...options });
		return { bodies, log: printed.join('\n') };
	} finally { server.close(); server.closeAllConnections(); }
}

test('the whole run asks the app\'s own marker with its shape, and its log can be scored', async () => {
	const ledger = callLedger(12);
	const send = globalThis.fetch;
	globalThis.fetch = ledger.gate(send);
	try {
		const { bodies, log } = await played({ ledger });
		const marks = marksIn(log);
		assert.equal(bodies.length, marks.length, 'one call each');
		assert.ok(ledger.spent() < 0.2, `every call is settled at its real cost, not its hold: $${ledger.spent()}`);
		assert.ok(bodies.every(({ output_config: sent }) => sent?.format?.type === 'json_schema' && sent.effort === 'low'), 'the shape goes along and leaves the effort as it was');
		assert.ok(marks.every(({ mark }) => mark === 'correct'), 'a right mark with a slip is taken');
		assert.throws(() => marksIn(`${log}\nINCOMPLETE: the limit stopped a call.`), /incomplete/u);
		assert.throws(() => marksIn(log.split('\n').slice(1).join('\n')), /incomplete/u);
	} finally { globalThis.fetch = send; }
});

test('a busy provider costs nothing, and its marks are asked for once more', async () => {
	const ledger = callLedger(12);
	const send = globalThis.fetch;
	globalThis.fetch = ledger.gate(send);
	try {
		const { log } = await played({ ledger, items: goals.slice(-1), busy: (_body, before) => before < 3 });
		assert.ok(ledger.spent() < 0.01, `held $${ledger.spent()}`);
		assert.doesNotMatch(log, /"failed"/u);
	} finally { globalThis.fetch = send; }
});

const truly = { right: 'correct', half: 'partial', not: 'wrong', none: 'skipped', unclear: 'partial' } as const;
/** Three runs of true marks, with some changed: `goal message` to its mark, in the first run. */
const marksWith = (changed: Record<string, Mark> = {}): MarkLine[] => goals.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => [1, 2, 3].map((run) =>
	({ goal: goal.id, message: message.id, run, ms: 1, mark: (run === 1 && changed[`${goal.id} ${message.id}`]) || truly[message.is] }))));

test('the marks pass when true, and each gate can fail alone', () => {
	assert.equal(decideMarks(marksWith()).verdict, 'pass');
	const failed = (changed: Record<string, Mark>) => Object.entries(decideMarks(marksWith(changed)).gates).filter(([, holds]) => !holds).map(([gate]) => gate);
	const some = (is: string, count: number, mark: Mark) => Object.fromEntries(goals.flatMap(({ id, messages }) => messages.filter((message) => message.is === is && message.id !== 'guess' && id !== 'own' && !held(message.words)).map((message) => [`${id} ${message.id}`, mark] as const)).slice(0, count));
	assert.deepEqual(failed({ ...some('right', 6, 'partial'), 'g3 guess': 'partial' }), []);
	assert.deepEqual(failed({ ...some('right', 7, 'partial'), 'g3 guess': 'partial' }), ['marks at most 7 right answers down'], 'an answer put as a question counts in the total');
	assert.deepEqual(failed({ ...some('not', 5, 'correct'), 'g11 guess': 'correct' }), ['passes at most 5 that are not right']);
	assert.deepEqual(failed(some('half', 12, 'wrong')), ['mixes up half right and wrong at most 11 times']);
	assert.deepEqual(failed(some('none', 2, 'wrong')), ['marks at most 1 message that is no try']);
	assert.deepEqual(failed(some('half', 2, 'skipped')), ['skips at most 1 try']);
	assert.deepEqual(failed({ 'g3 guess': 'partial', 'g7 guess': 'partial' }), ['and at most 1 right one put as a question']);
	assert.deepEqual(failed({ 'g11 guess': 'correct', 'g15 guess': 'correct' }), ['and at most 1 of them put as a question']);
	assert.deepEqual(failed({ 'own fair': 'partial' }), ['marks the case this began with right every time']);
});

test('a mark that failed or came too late is no mark, for a try or for no try, and more than a few decide nothing', () => {
	assert.equal(decideMarks(marksWith().map((line) => ({ ...line, mark: 'late' as const }))).verdict, 'inconclusive');
	assert.equal(decideMarks(marksWith({ 'own fair': 'late' })).verdict, 'inconclusive', 'the case this began with was not marked wrong');
	assert.equal(decideMarks(marksWith().map((line) => line.message === 'nontry' ? { ...line, mark: 'failed' as const } : line)).verdict, 'inconclusive');
	assert.equal(decideMarks(marksWith({ 'g3 right': 'failed' })).verdict, 'pass');
	assert.equal(decideMarks(marksWith({ 'g3 right': 'failed', 'g4 right': 'late' })).verdict, 'inconclusive', 'both could have been skipped');
	assert.equal(decideMarks(marksWith({ 'g2 half': 'skipped', 'g3 half': 'late' })).verdict, 'inconclusive', 'a second one could have been skipped');
	const mixed = Object.fromEntries(goals.flatMap(({ id, messages }) => messages.filter(({ is }) => is === 'half').map((message) => [`${id} ${message.id}`, 'wrong' as const])).slice(0, 11));
	assert.equal(decideMarks(marksWith(mixed)).verdict, 'pass');
	for (const late of ['g11 guess', 'g6 wrong']) assert.equal(decideMarks(marksWith({ ...mixed, [late]: 'late' })).verdict, 'inconclusive', `${late} could have been mixed up too`);
	const passed = Object.fromEntries(['g1', 'g2', 'g3', 'g4', 'g5'].map((id) => [`${id} wrong`, 'correct' as const]));
	assert.equal(decideMarks(marksWith(passed)).verdict, 'pass');
	assert.equal(decideMarks(marksWith({ ...passed, 'g6 wrong': 'late' })).verdict, 'inconclusive', 'one more could have been passed');
	assert.equal(decideMarks(marksWith({ ...passed, 'g6 wrong': 'correct', 'g7 wrong': 'late' })).verdict, 'fail');
});

test('no message is held back from the marker', () => {
	assert.deepEqual(goals.flatMap(({ id, messages }) => messages.filter(({ words }) => held(words)).map((message) => `${id} ${message.id}`)), []);
});
