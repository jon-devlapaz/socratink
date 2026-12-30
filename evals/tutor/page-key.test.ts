import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { keyPages, keySetsIn, keySheet, keyVerdict, runKeys, type KeyMark, type KeySet, type KeyVersion } from './page-key.ts';

const set = (page: string, run: number, version: KeyVersion, goals = 2): KeySet => ({ page, run, version, outcome: 'read',
	goals: Array.from({ length: goals }, (_, at) => ({ goal: `${version} goal ${at} of ${page} ${run}`, line: `The passage ${at} for ${version}.` })) });
const whole = () => keyPages.flatMap((page) => [1, 2].flatMap((run) => [set(page, run, 'today'), set(page, run, 'covers')]));
const marked = (key: ReturnType<typeof keySheet>['key'], covered: (version: KeyVersion, at: number) => boolean, main = (_version: KeyVersion) => true): KeyMark[] => {
	const seen = { today: 0, covers: 0 };
	return Object.entries(key).map(([item, { version }]) => ({ item, needs: 'x', covered: covered(version, seen[version]++), main: main(version) }));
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

test('the sheet never says which version wrote an item', () => {
	const { sheet, key } = keySheet(whole().map((each) => ({ ...each, goals: each.goals.map(({ line }, at) => ({ goal: `Goal ${at}`, line: line.replace(/ for .*/u, '.') })) })));
	assert.equal(Object.keys(key).length, 80);
	assert.doesNotMatch(sheet, /today|covers\b/u);
});

test('better cover is kept, and each way it can fool us is not', () => {
	const sets = whole();
	const { key } = keySheet(sets);
	const better = (version: KeyVersion, at: number) => version === 'covers' || at % 2 === 0;
	assert.equal(keyVerdict(sets, key, marked(key, better)).keep, true);
	assert.equal(keyVerdict(sets, key, marked(key, () => true)).keep, false, 'no better than today');
	const details = keyVerdict(sets, key, marked(key, better, (version) => version === 'today'));
	assert.equal(details.rules['details at most 5 points more'], false, 'covered because the goals are small');
	const fewer = sets.map((each) => each.version === 'covers' && each.run === 2 ? { ...each, goals: [] } : each);
	const small = keySheet(fewer).key;
	assert.equal(keyVerdict(fewer, small, marked(small, better)).rules['no more page reads left without one'], false, 'covered because the pages offer less');
	assert.throws(() => keyVerdict(sets, key, marked(key, better).slice(1)), /Every item needs one mark/u);
});

test('a run with a page read missing is not judged', () => {
	const log = whole().map((each) => `2026-12-30T00:00:00Z SET ${JSON.stringify(each)}`);
	assert.equal(keySetsIn(log.join('\n')).length, 40);
	assert.throws(() => keySetsIn(log.slice(1).join('\n')), /incomplete/u);
});
