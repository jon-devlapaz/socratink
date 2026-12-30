import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { answerSheet, linesIn, pointGoals, pointsVerdict, readPoints, runPoints, truthOf, type KeyLine, type MarkLine, type Truth } from './page-points.ts';

const graded = pointGoals.filter(({ text }) => !text);
const kinds: Record<string, Truth> = { min: 'right', other: 'right', slip: 'right', gap: 'half', twist: 'not' };
const truth = Object.fromEntries(graded.flatMap(({ id }) => Object.entries(kinds).map(([answer, is]) => [`${id} ${answer}`, is])));
const fair = { right: 'correct', half: 'partial', not: 'wrong', unclear: 'partial' } as const;
/** A run where both keys mark every answer truly, but for what `change` says. */
const run = (change: (line: MarkLine) => MarkLine['mark'] | undefined, refused: string[] = []): (KeyLine | MarkLine)[] => [
	...pointGoals.map(({ id }): KeyLine => ({ goal: id, write: 1, ms: 5000, key: refused.includes(id) ? 'none' : [{ must: 'It says the one thing.', quotes: ['x'] }] })),
	...pointGoals.flatMap(({ id, answers }) => Object.keys(answers).flatMap((answer) => (['quote', 'points'] as const).flatMap((version) => [1, 2, 3].map((each): MarkLine => {
		const line: MarkLine = { goal: id, answer, version, run: each, ms: 900, mark: fair[truth[`${id} ${answer}`] ?? 'right'] };
		return { ...line, mark: version === 'points' && refused.includes(id) ? 'refused' : change(line) ?? line.mark };
	})))),
];
/** Today's quote marks six right answers down, each on another page. */
const harsh = ['g1 min', 'g4 min', 'g6 other', 'g8 min', 'g12 min', 'g19 min'];
const better = (line: MarkLine) => line.version === 'quote' && harsh.includes(`${line.goal} ${line.answer}`) ? 'partial' as const : undefined;
const failing = (lines: (KeyLine | MarkLine)[], known = truth) => Object.entries(pointsVerdict(lines, known).rules).filter(([, held]) => !held).map(([rule]) => rule);

test('the set is 20 goals from ten pages, each with a quote and five answers', () => {
	assert.equal(graded.length, 20);
	assert.equal(new Set(graded.map(({ page }) => page)).size, 10);
	assert.equal(new Set(graded.map(({ goal }) => goal)).size, 20);
	for (const { answers, line } of graded) assert.ok(line.length >= 20 && Object.keys(answers).join() === Object.keys(kinds).join());
});

const pointsOnly = (answer: string, mark: MarkLine['mark'], goal?: string) => (line: MarkLine) => line.version === 'points' && line.answer === answer && (!goal || line.goal === goal) ? mark : better(line);

test('a fairer key is kept, and each way it can fool us is not', () => {
	assert.equal(pointsVerdict(run(better), truth).verdict, 'keep, if the checks by hand hold');
	assert.deepEqual(failing(run(() => undefined)), ['fixes at least 4 more unfair marks than it adds', 'and still does where both versions gave a mark', 'still fairer with any one document left out']);
	assert.deepEqual(failing(run(pointsOnly('twist', 'correct'))), ['lets no more answers through that are not right', 'lets no more wrong answers through', 'lets no more answers through in the repeats'], 'a key anyone can meet');
	assert.deepEqual(failing(run(pointsOnly('twist', 'partial'))), ['at most 2 more wrong answers called half right'], 'one true premise earns half');
	assert.deepEqual(failing(run(pointsOnly('gap', 'wrong'))), ['at most 2 more half-right answers called wrong or left unmarked']);
	assert.deepEqual(failing(run((line) => line.version === 'points' && line.goal === 'own' && line.run === 3 ? 'partial' : better(line))), ['marks the case this began with right every time']);
	assert.ok(failing(run(better, ['g2', 'g3', 'g5'])).includes('refuses or fails on at most 2 goals'));
	assert.ok(failing(run((line) => line.version === 'quote' && ((line.goal === 'g6' && ['min', 'other', 'slip'].includes(line.answer)) || (line.goal === 'g7' && line.answer === 'min')) ? 'wrong' : undefined))
		.includes('still fairer with any one document left out'));
	const trade = (line: MarkLine) => line.answer === 'gap' && line.version === 'quote' && line.goal === 'g2' ? 'correct' as const : line.answer === 'twist' && line.version === 'points' && line.goal === 'g2' ? 'correct' as const : better(line);
	assert.deepEqual(failing(run(trade)), ['lets no more wrong answers through'], 'a half-right pass swapped for a wrong one');
});

test('a gain that is only missing marks is not a gain', () => {
	const broken = (line: MarkLine) => line.version === 'quote' && line.run === 1 && harsh.includes(`${line.goal} ${line.answer}`) ? 'failed' as const : undefined;
	assert.deepEqual(failing(run(broken)), ['and still does where both versions gave a mark']);
});

test('a key that is fair once and unfair on the repeats is not kept', () => {
	assert.deepEqual(failing(run((line) => line.version === 'points' && line.run > 1 && truth[`${line.goal} ${line.answer}`] === 'right' ? 'partial' : better(line))), ['no more right answers ever marked down in the repeats']);
});

test('a goal refused does not hide what the points let through elsewhere', () => {
	const hiding = (line: MarkLine) => line.answer !== 'twist' ? better(line) : line.version === 'quote' && line.goal === 'g2' ? 'correct' as const : line.version === 'points' && line.goal === 'g5' ? 'correct' as const : undefined;
	assert.ok(failing(run((line) => line.version === 'quote' && ['g2', 'g3', 'g4', 'g9'].includes(line.goal) && line.answer === 'min' ? 'partial' : hiding(line), ['g2'])).includes('lets no more answers through that are not right'));
});

test('a mark that never came does not hide what the points let through elsewhere, and neither does the first run', () => {
	const hiding = (gone: MarkLine['mark']) => (line: MarkLine) => line.answer !== 'twist' ? better(line) : line.goal === 'g2' ? (line.version === 'quote' ? 'correct' as const : gone) : line.goal === 'g5' && line.version === 'points' ? 'correct' as const : undefined;
	for (const gone of ['failed', 'late', 'skipped'] as const) assert.ok(failing(run(hiding(gone))).includes('lets no more wrong answers through'), gone);
	assert.deepEqual(failing(run((line) => line.version === 'points' && line.run > 1 && line.answer === 'twist' ? 'correct' : better(line))), ['lets no more answers through in the repeats']);
});

test('the result says whether today\'s quote still marks the first case down', () => {
	assert.equal(pointsVerdict(run(better), truth).firstCase, 'the quote marks it right too, so it proves nothing');
	assert.equal(pointsVerdict(run((line) => line.version === 'quote' && line.goal === 'own' ? 'partial' : better(line)), truth).firstCase, 'the quote marked it down in 3 of 3 runs');
});

test('a refused goal, a skip and a late mark each count as a right answer marked down', () => {
	const { points } = pointsVerdict(run((line) => line.version === 'points' && line.goal === 'g9' && line.answer === 'min' ? 'skipped' : line.version === 'points' && line.goal === 'g9' && line.answer === 'other' ? 'late' : undefined, ['g2']), truth);
	assert.deepEqual(points.unfair.sort(), ['g2 min', 'g2 other', 'g2 slip', 'g9 min', 'g9 other']);
});

test('unclear answers count the way that is worst for the points, each on its own', () => {
	// Astra's case on PR 766: with one of the two half right and the other right, the points win by three and let one through.
	const four = (line: MarkLine) => line.version === 'quote' && harsh.slice(0, 4).includes(`${line.goal} ${line.answer}`) ? 'partial' as const : line.answer !== 'gap' ? undefined
		: line.goal === 'g2' ? (line.version === 'quote' ? 'partial' as const : 'correct' as const) : line.goal === 'g5' ? (line.version === 'quote' ? 'correct' as const : 'partial' as const) : undefined;
	assert.equal(pointsVerdict(run(four), { ...truth, 'g2 gap': 'unclear', 'g5 gap': 'unclear' }).verdict, 'not shown');
	assert.equal(pointsVerdict(run(better), { ...truth, 'g2 gap': 'unclear', 'g5 gap': 'unclear' }).verdict, 'keep, if the checks by hand hold');
});

test('the sheet says neither the kind of an answer nor any key, and a careless read is void', () => {
	const { sheet, items } = answerSheet();
	assert.equal(Object.keys(items).length, 106);
	for (const { line } of graded) assert.ok(!sheet.includes(line));
	assert.doesNotMatch(sheet, /planted|\btwist\b|\bgap\b(?!s)/u);
	const marks = Object.entries(items).map(([item, { goal, answer, truth: is }]) => ({ item, why: 'x', mark: is ?? truth[`${goal} ${answer}`]! }));
	assert.deepEqual(truthOf(items, marks, sheet), truth);
	assert.throws(() => truthOf(items, marks.map((mark) => ({ ...mark, mark: 'not' as const })), sheet), /The read is void/u);
	assert.throws(() => truthOf(items, marks.map((mark) => ({ ...mark, why: ' ' })), sheet), /one mark with a reason/u);
	const real = Object.fromEntries(Object.entries(items).filter(([, { truth: is }]) => !is));
	assert.throws(() => truthOf(real, marks.filter(({ item }) => item in real), sheet), /planted/u, 'a read without its planted answers');
	assert.throws(() => truthOf(items, marks, answerSheet(pointGoals, () => 0.5).sheet), /another sheet/u, 'the items of another shuffle');
});

test('a key needs one to four points, each with words that are on the page', () => {
	const page = 'Salt lowers the point at which water freezes. Below about minus fifteen it stops working.';
	const point = { must: 'Salt makes water freeze at a lower temperature.', quotes: ['Salt lowers the point at which water freezes.'] };
	assert.deepEqual(readPoints(JSON.stringify({ points: [point] }), page), [point]);
	assert.equal(readPoints('{"none":true}', page), 'none');
	assert.match((readPoints(JSON.stringify({ points: [{ ...point, quotes: ['Salt melts the ice at once on every road.'] }] }), page) as { problem: string }).problem, /in the document word for word/u);
	for (const points of [[], [point, point], Array.from({ length: 5 }, (_, at) => ({ ...point, must: `${point.must} ${at}` })), [{ must: point.must }], [{ ...point, must: 'Salt '.repeat(50) }], [{ ...point, quotes: Array(4).fill(point.quotes[0]) }]]) assert.ok('problem' in (readPoints(JSON.stringify({ points }), page) as object));
});

test('the run marks each answer with the app\'s marker, by the quote and by the points, and a log with a mark missing is refused', async () => {
	const asked: string[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const prompt = JSON.stringify(JSON.parse(body).messages);
		asked.push(prompt);
		const reply = prompt.includes('Write the key their answer') ? JSON.stringify({ points: [{ must: 'The deck needs room to grow when it is hot.', quotes: ['Steel and concrete grow as they warm and shrink as they cool.'] }] })
			: JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: prompt.includes('room to grow when it is hot') ? 'correct' : 'partial' });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: 'stop' }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const sonnet: ModelConfig = { provider: 'jon-local', modelId: 's', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 };
	const items = pointGoals.filter(({ id }) => id === 'own');
	try {
		const printed: string[] = [];
		const lines = await runPoints({ items, runs: 2, sonnet, print: (line) => printed.push(line) });
		assert.deepEqual(lines.filter((line): line is MarkLine => 'mark' in line).map(({ version, mark }) => `${version} ${mark}`).sort(), ['points correct', 'points correct', 'quote partial', 'quote partial'], printed.join('\n'));
		assert.equal(asked.filter((prompt) => prompt.includes('against these key ideas') && prompt.includes('Engineers set the width')).length, 2);
		assert.equal(linesIn(printed.map((line) => `2026-12-30T00:00:00Z ${line}`).join('\n'), items, 2).length, 5);
		assert.throws(() => linesIn(printed.slice(0, -1).join('\n'), items, 2), /incomplete/u);
		assert.throws(() => linesIn([...printed.slice(0, -1), printed.at(-2)].join('\n'), items, 2), /twice/u, 'a line printed twice does not stand in for a missing one');
	} finally { server.closeAllConnections(); server.close(); }
});
