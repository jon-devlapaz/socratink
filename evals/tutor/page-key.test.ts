import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { goalSheet, keyPages, keySetsIn, keyVerdict, passageSheet, personItems, runKeys, type GoalMark, type KeySet, type KeyVersion, type PassageMark } from './page-key.ts';

const set = (page: string, run: number, version: KeyVersion, goals = 2): KeySet => ({ page, run, version, outcome: 'read', ms: 9000,
	goals: Array.from({ length: goals }, (_, at) => ({ goal: `${version} goal ${at} of ${page} ${run}`, line: `The passage ${at} for ${version}.` })) });
const whole = () => keyPages.flatMap((page) => [1, 2].flatMap((run) => [set(page, run, 'today'), set(page, run, 'covers')]));
type Items = ReturnType<typeof goalSheet>['key'];
const goalMarks = (key: Items, main = (_version: KeyVersion) => true): GoalMark[] => Object.entries(key).map(([item, { version }]) => ({ item, needs: 'x', main: main(version) }));
const passageMarks = (key: Items, covered: (version: KeyVersion, at: number) => boolean, fair = (_version: KeyVersion) => true): PassageMark[] => {
	const seen = { today: 0, covers: 0 };
	return Object.entries(key).filter(([, { line }]) => line).map(([item, { version }]) => ({ item, covered: covered(version, seen[version]++), fair: fair(version) }));
};
const better = (version: KeyVersion, at: number) => version === 'covers' || at % 2 === 0;
/** The verdict when the person marks as the reader does. */
const judged = (sets: KeySet[], covered = better, main?: (version: KeyVersion) => boolean, fair?: (version: KeyVersion) => boolean) => {
	const { key } = goalSheet(sets);
	const passages = passageMarks(key, covered, fair);
	const asked = personItems(key, passages);
	return keyVerdict(sets, key, goalMarks(key, main), passages, passages.filter(({ item }) => asked.includes(item)));
};

test('the two versions send the live prompt, apart only in what the quote is for', async () => {
	const asked: string[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		asked.push(JSON.stringify(JSON.parse(body).messages));
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta: { role: 'assistant', content: '{"none":true}' }, finish_reason: null }] })}\n\n`);
		response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const sonnet: ModelConfig = { provider: 'jon-local', modelId: 's', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 };
	try {
		const lines: string[] = [];
		const sets = await runKeys({ names: ['fisher-matrix'], runs: 1, sonnet, print: (line) => lines.push(line) });
		assert.deepEqual(sets.map(({ version, outcome }) => `${version} ${outcome}`).sort(), ['covers none', 'today none'], lines.join('\n'));
		const [covers, today] = [asked.find((body) => body.includes('will be marked against'))!, asked.find((body) => body.includes('that teach it, copied exactly'))!];
		assert.ok(covers && today && asked.length === 2);
		assert.equal(covers.replace(/For each goal also give .*?smaller goal\./u, ''), today.replace(/For each goal also give .*?no ellipsis\./u, ''));
	} finally { server.closeAllConnections(); server.close(); }
});

test('a read the app would give up on offers nothing, and a provider that keeps failing stops the run', async (t) => {
	let status = 200;
	let calls = 0;
	const server = createServer((request, response) => {
		calls += 1;
		request.resume();
		if (status !== 200) return void response.writeHead(status, { 'content-type': 'application/json' }).end('{"error":{"message":"no"}}');
		t.mock.timers.tick(31_000);
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta: { role: 'assistant', content: '{"none":true}' }, finish_reason: 'stop' }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const sonnet: ModelConfig = { provider: 'jon-local', modelId: 's', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 };
	const lines: string[] = [];
	const run = () => runKeys({ names: ['fisher-matrix', 'what-is-work-for', 'causal-modelling'], runs: 2, sonnet, print: (line) => lines.push(line) });
	try {
		t.mock.timers.enable({ apis: ['Date'], now: Date.now() });
		assert.ok((await run()).every(({ outcome, goals }) => outcome === 'late' && goals.length === 0));
		[status, calls] = [400, 0];
		assert.deepEqual(await run(), []);
		assert.ok(calls <= 8, `${calls} calls: each of the four at work asks twice, then no more are started`);
		assert.ok(lines.at(-1)!.startsWith('INCOMPLETE'));
	} finally { server.closeAllConnections(); server.close(); }
});

test('the first sheet holds no passage, and neither says which version wrote an item', () => {
	const { sheet, key } = goalSheet(whole().map((each) => ({ ...each, goals: each.goals.map((_, at) => ({ goal: `Goal ${at}`, line: `Passage ${at}` })) })));
	assert.equal(Object.keys(key).length, 80);
	assert.doesNotMatch(sheet, /Passage|today|covers\b/u);
	assert.match(passageSheet(key, goalMarks(key)), /A full answer needs: x\n\nPassage: Passage 0/u);
	assert.doesNotMatch(passageSheet(key, goalMarks(key)), /today|covers\b/u);
	assert.throws(() => passageSheet(key, goalMarks(key).map((mark) => ({ ...mark, needs: ' ' }))), /Every item needs one whole mark/u);
});

test('better cover is kept, and each way it can fool us is not', () => {
	const sets = whole();
	assert.equal(judged(sets).verdict, 'keep');
	assert.equal(judged(sets, () => true).verdict, 'drop', 'no better than today');
	assert.equal(judged(sets, better, (version) => version === 'today').rules['details at most 5 points more'], false, 'covered because the goals are small');
	assert.equal(judged(sets, better, undefined, (version) => version === 'today').rules['unfair keys at most 5 points more'], false, 'covered because the goal gives the answer away');
	const fewer = sets.map((each) => each.version === 'covers' && each.run === 2 ? { ...each, goals: [] } : each);
	assert.equal(judged(fewer).rules['no more page reads left without one'], false, 'covered because the pages offer less');
	const bare = sets.map((each) => each.version === 'covers' ? { ...each, goals: each.goals.map((goal) => ({ ...goal, line: '' })) } : each);
	assert.equal(judged(bare).covers.covered, 0, 'a goal left with no line is not covered');
});

test('too few goals, or no person who agrees, decides nothing', () => {
	const sets = whole();
	// Astra's case on PR 766: eight of ten documents gave nothing in both versions, and every rule passed.
	const empty = sets.map((each) => keyPages.indexOf(each.page as typeof keyPages[number]) < 8 ? { ...each, outcome: 'none' as const, goals: [] } : each);
	assert.equal(judged(empty).verdict, 'decides nothing');
	const { key } = goalSheet(sets);
	const passages = passageMarks(key, better);
	assert.equal(keyVerdict(sets, key, goalMarks(key), passages).verdict, 'decides nothing', 'nobody has marked');
	const asked = personItems(key, passages);
	assert.equal(asked.length, 20);
	assert.equal(asked.filter((item) => !passages.find((mark) => mark.item === item)!.covered).length, 10);
	const easy = passages.filter(({ item }) => asked.includes(item)).map((mark) => ({ ...mark, covered: true }));
	assert.equal(keyVerdict(sets, key, goalMarks(key), passages, easy).verdict, 'decides nothing', 'a person who says covered to all');
});

test('a run with a page read missing is not judged', () => {
	const log = whole().map((each) => `2026-12-30T00:00:00Z SET ${JSON.stringify(each)}`);
	assert.equal(keySetsIn(log.join('\n')).length, 40);
	assert.throws(() => keySetsIn(log.slice(1).join('\n')), /incomplete/u);
});
