import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { decideMarks, decideReplies, goals, held, linesIn, noteOf, notesFor, replied, replySheet, runPageMarker, type Mark, type MarkLine, type Read, type ReplyLine } from './page-marker.ts';
import { callLedger } from './spend.ts';

type Body = { model: string; output_config?: { effort?: string; format?: { type: string } }; system?: unknown; messages: unknown };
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
		const said = body.output_config?.format ? JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: 'correct', slip: 'says 1850' }) : 'That is it.';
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
		await runPageMarker({ runs: 3, sonnet: config('claude-sonnet-5-5'), opus: config('claude-opus-5-6'), print: (line) => printed.push(line), pages: async () => 'THE WHOLE PAGE', waitMs: 1, ...options });
		return { bodies, log: printed.join('\n') };
	} finally { server.close(); server.closeAllConnections(); }
}

test('the whole run asks the app\'s own marker with its shape and the tutor with each note, and its log can be scored', async () => {
	const ledger = callLedger(12);
	const send = globalThis.fetch;
	globalThis.fetch = ledger.gate(send);
	try {
		const { bodies, log } = await played({ ledger });
		const marks = linesIn(log, 'MARK');
		const replies = linesIn(log, 'REPLY');
		assert.equal(bodies.length, marks.length + replies.length, 'one call each');
		assert.ok(ledger.spent() < 0.2, `every call is settled at its real cost, not its hold: $${ledger.spent()}`);
		const marker = bodies.filter(({ model }) => model === 'claude-sonnet-5-5');
		assert.ok(marker.every(({ output_config: sent }) => sent?.format?.type === 'json_schema' && sent.effort === 'low'), 'the shape goes along and leaves the effort as it was');
		const tutor = bodies.filter(({ model }) => model === 'claude-opus-5-6');
		assert.ok(tutor.every((body) => !body.output_config?.format && JSON.stringify(body.messages).includes('THE WHOLE PAGE')));
		assert.equal(tutor.filter((body) => JSON.stringify(body.system).includes('A full answer:')).length, 2 * replied.length, 'each answer gets the note from before twice');
		assert.ok(marks.every(({ mark }) => mark === 'correct'), 'a right mark with a slip is taken');
		assert.throws(() => linesIn(`${log}\nINCOMPLETE: the limit stopped a call.`, 'MARK'), /incomplete/u);
		assert.throws(() => linesIn(log.split('\n').slice(1).join('\n'), 'MARK'), /incomplete/u);
	} finally { globalThis.fetch = send; }
});

test('a busy provider costs nothing, a reply is asked for again, and one that never comes leaves the marks standing', async () => {
	const ledger = callLedger(12);
	const send = globalThis.fetch;
	globalThis.fetch = ledger.gate(send);
	try {
		const some = await played({ ledger, items: goals.slice(-1), replies: replied.slice(0, 1), busy: (_body, before) => before < 3 });
		assert.ok(ledger.spent() < 0.01, `held $${ledger.spent()}`);
		assert.equal(some.log.split('\n').filter((line) => line.startsWith('REPLY ')).length, 6);
		const none = await played({ busy: ({ model }) => model === 'claude-opus-5-6', replies: replied.slice(0, 1) });
		assert.equal(linesIn(none.log, 'MARK').length, 384);
		assert.throws(() => linesIn(none.log, 'REPLY'), /incomplete/u);
	} finally { globalThis.fetch = send; }
});

test('the second reply to a note is asked for once the first has come, so it reads the page from the cache', async () => {
	const { bodies, log } = await played({ items: [], replies: replied.slice(0, 1) });
	const seen: string[] = [];
	for (const line of log.split('\n')) { const { note, run } = JSON.parse(line.replace('REPLY ', '')) as ReplyLine; assert.equal(run, seen.filter((each) => each === note).length + 1); seen.push(note); }
	const asked = bodies.map(({ system }) => JSON.stringify(system));
	assert.equal(new Set(asked.slice(0, 3)).size, 3, 'the three notes start together, each once');
	assert.deepEqual([asked.length, new Set(asked).size], [6, 3]);
});

test('each note is the app\'s with what this change added taken out, and a changed note is refused', () => {
	assert.throws(() => noteOf('line', 'Room: one.', 'right'), /does not hold/u);
	const right = 'The line of their page behind it, which may say more or less than a good answer needs: x.\nTheir answer is marked: right. That covers what the question asks. If something else in it is a mistake, put that right in one line.';
	assert.equal(noteOf('before', right, 'right'), 'A full answer: x.\nTheir answer is marked: right.');
	assert.equal(noteOf('line', right, 'right'), `${right.split('.\n')[0]}.\nTheir answer is marked: right.`);
	assert.equal(noteOf('whole', right, 'right'), right);
	assert.deepEqual(notesFor('half right'), ['before', 'line']);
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

const replies: ReplyLine[] = replied.flatMap(({ goal, message, mark }) => notesFor(mark).flatMap((note) => [1, 2].map((run) => ({ goal: goal.id, message: message.id, run, note, reply: 'Yes.' }))));

test('the reader sees neither the note nor the slip, and the replies are judged by the rule', () => {
	const { sheet, key } = replySheet(replies);
	assert.equal(Object.keys(key).length, 112);
	assert.doesNotMatch(sheet, /\bslip\b|full answer|line of their page/iu);
	type Line = (typeof key)[string];
	const read = (names: (line: Line) => boolean, invents = (_line: Line) => false): Read[] => Object.entries(key).map(([item, line]) => ({ item, why: 'w', names: names(line), invents: invents(line), turns: false }));
	const kept = (...say: Parameters<typeof read>) => decideReplies(key, read(...say)).keep;
	assert.equal(kept(({ note }) => note === 'whole'), 'whole');
	assert.equal(kept(() => true), 'line', 'a sentence that changes nothing goes');
	assert.equal(kept(({ note, goal }) => note !== 'whole' || goal === 'g2'), 'line', 'and so does one that makes it worse');
	assert.equal(kept(({ note }) => note === 'whole', ({ note, goal }) => note === 'whole' && goal === 'g3'), 'line');
	assert.equal(kept(({ note }) => note === 'whole', ({ note, goal, message }) => note === 'line' && goal === 'h4' && message === 'half'), 'before', 'the name for the line is judged on half right answers too');
	assert.equal(kept(({ note }) => note === 'before'), 'before', 'a note that puts fewer slips right than today is not kept');
	assert.equal(kept(({ note, goal }) => note === 'before' || (note === 'whole' && !['g2', 'g9'].includes(goal))), 'before', 'nor is the sentence, however much it adds to the new name');
	assert.equal(kept(({ note }) => note !== 'line'), 'whole', 'the sentence may make up for what the new name lost');
	assert.throws(() => decideReplies(key, read(() => true).slice(1)), /one answer/u);
});
