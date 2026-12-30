import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { decideMarks, decideReplies, goals, held, linesIn, notes, oldNote, replied, replySheet, runPageMarker, type Mark, type MarkLine, type Read, type ReplyLine } from './page-marker.ts';
import { callLedger } from './spend.ts';

type Body = { model: string; output_config?: { effort?: string; format?: { type: string } }; system?: unknown; messages: unknown };
/** The run against a stand-in for the Claude API, which marks every answer right and names a slip. */
async function played(options: Partial<Parameters<typeof runPageMarker>[0]> = {}) {
	const bodies: Body[] = [];
	const server = createServer(async (request, response) => {
		let text = '';
		for await (const chunk of request) text += chunk;
		const body = JSON.parse(text) as Body;
		bodies.push(body);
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
		await runPageMarker({ runs: 3, sonnet: config('claude-sonnet-5-5'), opus: config('claude-opus-5-6'), print: (line) => printed.push(line), pages: async () => 'THE WHOLE PAGE', ...options });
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
		assert.equal(tutor.filter((body) => JSON.stringify(body.system).includes('A full answer:')).length, tutor.length / 2, 'half of them get the old note');
		assert.ok(marks.every(({ mark }) => mark === 'correct'), 'a right mark with a slip is taken');
		assert.throws(() => linesIn(`${log}\nINCOMPLETE: the limit stopped a call.`, 'MARK'), /incomplete/u);
		assert.throws(() => linesIn(log.split('\n').slice(1).join('\n'), 'MARK'), /incomplete/u);
	} finally { globalThis.fetch = send; }
});

test('the old note is the one before this change, and a changed note is refused', () => {
	assert.throws(() => oldNote('Room: one.', 'right'), /does not hold/u);
	assert.equal(oldNote('The line of their page behind it, which may say more or less than a good answer needs: x.\nTheir answer is marked: half right.', 'half right'), 'A full answer: x.\nTheir answer is marked: half right.');
});

const truly = { right: 'correct', half: 'partial', not: 'wrong', none: 'skipped', unclear: 'partial' } as const;
/** Three runs of true marks, with some changed: `goal message` to its mark, in the first run. */
const marksWith = (changed: Record<string, Mark> = {}): MarkLine[] => goals.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => [1, 2, 3].map((run) =>
	({ goal: goal.id, message: message.id, run, ms: 1, mark: (run === 1 && changed[`${goal.id} ${message.id}`]) || truly[message.is] }))));

test('the marks pass when true, and each gate can fail alone', () => {
	assert.equal(decideMarks(marksWith()).passes, true);
	const failed = (changed: Record<string, Mark>) => Object.entries(decideMarks(marksWith(changed)).gates).filter(([, holds]) => !holds).map(([gate]) => gate);
	const some = (is: string, count: number, mark: Mark) => Object.fromEntries(goals.flatMap(({ id, messages }) => messages.filter((message) => message.is === is && message.id !== 'guess' && id !== 'own' && !held(message.words)).map((message) => [`${id} ${message.id}`, mark] as const)).slice(0, count));
	assert.deepEqual(failed(some('right', 7, 'partial')), []);
	assert.match(failed(some('right', 8, 'partial')).join(), /^marks at most 7 right answers down[^,]*, as in the test$/u);
	assert.match(failed(some('not', 6, 'correct')).join(), /^passes at most 5/u);
	assert.match(failed(some('none', 2, 'wrong')).join(), /^marks at most 1 message that is no try$/u);
	assert.match(failed(some('half', 2, 'skipped')).join(), /^leaves at most 1 try/u);
	assert.match(failed({ 'g3 guess': 'partial', 'g7 guess': 'partial' }).join(), /right answer put as a question down$/u);
	assert.match(failed({ 'g11 guess': 'correct', 'g15 guess': 'correct' }).join(), /other answer put as a question$/u);
	assert.match(failed({ 'own fair': 'partial' }).join(), /^marks the case this began with/u);
});

const replies: ReplyLine[] = replied.flatMap(({ goal, message }) => notes.flatMap((note) => [1, 2].map((run) => ({ goal: goal.id, message: message.id, run, note, reply: 'Yes.' }))));

test('the reader sees neither the note nor the slip, and the replies are judged by the rule', () => {
	const { sheet, key } = replySheet(replies);
	assert.equal(Object.keys(key).length, replies.length);
	assert.doesNotMatch(sheet, /\bslip\b|old note|new note/iu);
	const read = (names: (line: (typeof key)[string]) => boolean, invents = (_line: (typeof key)[string]) => false): Read[] => Object.entries(key).map(([item, line]) => ({ item, why: 'w', names: names(line), invents: invents(line), turns: false }));
	assert.equal(decideReplies(key, read(({ note }) => note === 'new')).passes, true);
	assert.equal(decideReplies(key, read(({ note }) => note === 'old')).passes, false);
	assert.equal(decideReplies(key, read(() => true, ({ note, goal }) => note === 'new' && goal === 'g3')).passes, false);
	assert.throws(() => decideReplies(key, read(() => true).slice(1)), /one answer/u);
});
