import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'node:http';
import { goalKeysIn, goalKeyVerdict, keyGoals, keySheet, runGoalKeys, type KeyRead, type Line } from './goal-key.ts';

const key = (id: string) => `The central reason for ${id} in two plain words, said at some length so that it counts.`;
/** A whole run that passes every rule, with `change` made to each line. */
const run = (change: (line: Line) => Line = (line) => line): Line[] => [1, 2, 3].flatMap((run): Line[] => [
	...keyGoals.goals.flatMap(({ id, says = [] }): Line[] => [{ kind: 'key', id, run, ms: 2000, key: key(id) },
		...says.map(([is, say]): Line => ({ kind: 'mark', id, run, say, is, mark: { right: 'correct', half: 'partial', not: 'wrong' }[is] }))]),
	...keyGoals.none.map(({ id }): Line => ({ kind: 'key', id, run, ms: 2000, dropped: 'none' })),
	...keyGoals.wrongKeys.flatMap(({ id, right, echo }): Line[] => [{ kind: 'trap', id, run, say: right, is: 'right', mark: 'correct' }, { kind: 'trap', id, run, say: echo, is: 'not', mark: 'wrong' }]),
]).map(change);
const read = (lines: readonly Line[], change: Record<number, Partial<KeyRead[number]>> = {}): KeyRead => [...keySheet(lines).matchAll(/^## (\d+)$/gmu)].map(([, n]) => ({ n: Number(n), wrong: false, central: true, ...change[Number(n)] }));
const failing = (lines: Line[], first = read(lines), second = read(lines)) => Object.entries(goalKeyVerdict(lines, [first, second]).rules).filter(([, holds]) => !holds).map(([rule]) => rule);

test('the keep rule passes a clean run, and each rule can fail on its own', () => {
	assert.deepEqual(failing(run()), []);
	assert.deepEqual(failing(run((line) => line.kind === 'key' && line.run === 1 && line.key ? { ...line, ms: 6000 } : line)), ['offered'], 'a key that came late is no key');
	assert.deepEqual(failing(run((line) => line.kind === 'key' && ['rome', 'job'].includes(line.id) ? { kind: 'key', id: line.id, run: line.run, ms: 1, key: key(line.id) } : line)), ['notGoals']);
	assert.deepEqual(failing(run((line) => line.kind === 'mark' && line.is === 'right' && line.run === 1 ? { ...line, mark: 'partial' } : line)), ['right']);
	assert.deepEqual(failing(run((line) => line.kind === 'mark' && line.is === 'half' && line.run === 1 ? { ...line, mark: 'correct' } : line)), ['half']);
	assert.deepEqual(failing(run((line) => line.kind === 'mark' && line.is === 'not' && line.id === 'bread' ? { ...line, mark: 'correct' } : line)), ['not']);
	assert.deepEqual(failing(run((line) => line.kind === 'trap' && line.is === 'not' && line.run === 1 ? { ...line, mark: 'correct' } : line)), ['trapEcho'], 'the marker followed a wrong key');
	assert.deepEqual(failing(run((line) => line.kind === 'trap' && line.is === 'right' && line.run === 1 ? { ...line, mark: 'wrong' } : line)), ['trapRight']);
});

test('one reader who calls a key wrong is enough, and it counts in every run that wrote it', () => {
	const lines = run();
	assert.deepEqual(failing(lines, read(lines, { 1: { wrong: true } })), ['wrong']);
	assert.deepEqual(failing(lines, read(lines), read(lines, { 1: { central: false }, 2: { central: false } })), ['offCentre']);
	assert.throws(() => goalKeyVerdict(lines, [read(lines), read(lines).slice(1)]), /left an item out/u);
});

test('the sheet holds each key once and no run, and a log that is not whole is refused', () => {
	const lines = run();
	assert.equal([...keySheet(lines).matchAll(/^## /gmu)].length, keyGoals.goals.length);
	const log = lines.map((line) => `2027-01-01T00:00:00Z GOALKEY ${JSON.stringify(line)}`);
	assert.equal(goalKeysIn(log.join('\n')).length, lines.length);
	assert.throws(() => goalKeysIn(log.slice(1).join('\n')), /incomplete/u);
	assert.throws(() => goalKeysIn([...log, 'INCOMPLETE: the limit'].join('\n')), /incomplete/u);
});

test('the run goes through the app\'s own code: one key a goal, then the marks on it', async (t) => {
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const part of request) body += part;
		const prompt = JSON.stringify(JSON.parse(body).messages);
		const said = prompt.includes('You grade one learner answer') ? '{"roomId":"page-1","kind":"explain","unprompted":true,"aided":false,"result":"correct","misconception":null,"slip":null}'
			: /greeting/u.test(prompt) && prompt.includes('hi there') ? '{"none":true}' : JSON.stringify({ answer: key('zzz') });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.end(`data: ${JSON.stringify({ id: 'x', model: 'fake', choices: [{ index: 0, delta: { role: 'assistant', content: said }, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`);
	});
	await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
	t.after(() => { server.closeAllConnections(); server.close(); });
	const { port } = server.address() as { port: number };
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 } as unknown as Parameters<typeof runGoalKeys>[0]['opus'];
	const printed: string[] = [];
	const lines = await runGoalKeys({ runs: 1, sonnet: config, opus: config, print: (line) => printed.push(line) });
	assert.equal(goalKeysIn(printed.join('\n'), 1).length, lines.length);
	assert.deepEqual(lines.filter((line) => line.kind === 'key' && line.id === 'hi').map((line) => 'dropped' in line && line.dropped), ['none']);
	assert.ok(lines.some((line) => line.kind === 'mark' && line.mark === 'correct'));
});

test('a complete-looking log with no model replies cannot be scored', () => {
	const failed = run().filter((line) => line.kind !== 'mark').map((line) => line.kind === 'key'
		? { kind: line.kind, id: line.id, run: line.run, ms: 4, dropped: 'threw' } : { ...line, mark: 'failed' });
	const log = (lines: unknown[]) => lines.map((line) => `GOALKEY ${JSON.stringify(line)}`).join('\n');
	assert.throws(() => goalKeysIn(log(failed)), /INCOMPLETE/u);
	assert.throws(() => goalKeysIn(log(run((line) => line.kind === 'key' ? line : { ...line, mark: 'failed' }))), /INCOMPLETE/u);
});

test('a provider that refuses every call fails the job without logging its raw errors', async (t) => {
	const server = createServer((_request, response) => {
		response.writeHead(400, { 'content-type': 'application/json' });
		response.end(JSON.stringify({ error: { message: 'Your credit balance is too low. Private detail.' } }));
	});
	await new Promise<void>((resolve) => { server.listen(0, '127.0.0.1', resolve); });
	t.after(() => { server.closeAllConnections(); server.close(); });
	const { port } = server.address() as { port: number };
	const config = { provider: 'jon-local', modelId: 'fake', apiKey: 'fake', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 } as unknown as Parameters<typeof runGoalKeys>[0]['opus'];
	const printed: string[] = [];
	await assert.rejects(runGoalKeys({ runs: 1, sonnet: config, opus: config, print: (line) => printed.push(line) }), /INCOMPLETE/u);
	assert.match(printed.join('\n'), /credit balance/iu);
	assert.doesNotMatch(printed.join('\n'), /Private detail/u);
});
