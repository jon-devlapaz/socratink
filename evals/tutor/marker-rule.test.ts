import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { answerSheet, fitCuts, scoreRun, jevAsks, linesIn, newGoals, oldGoals, oldTruth, runMarkers, truthOf, verdictOn, withRule, type JevLine, type Mark, type MarkLine, type Truth } from './marker-rule.ts';

const kinds: Record<string, Truth> = { min: 'right', other: 'right', full: 'right', slip: 'right', half1: 'half', half2: 'half', vague: 'not', twist: 'not', wrong: 'not' };
const truth = Object.fromEntries(newGoals.flatMap(({ id }) => Object.entries(kinds).map(([answer, is]) => [`${id} ${answer}`, is])));
const fair = { right: 'correct', half: 'partial', not: 'wrong', unclear: 'partial' } as const;
/** A run where today's marker and the rule mark every answer truly, but for what `change` says. */
const run = (change: (line: MarkLine) => Mark | undefined): MarkLine[] => [...newGoals.flatMap(({ id }) => Object.keys(kinds).map((answer) => [id, answer] as const)), ['own', 'fair'] as const]
	.flatMap(([goal, answer]) => (['today', 'rule'] as const).flatMap((marker) => [1, 2, 3].map((each) => {
		const line: MarkLine = { marker, goal, answer, run: each, ms: 900, mark: fair[truth[`${goal} ${answer}`] ?? 'right'] };
		return { ...line, mark: change(line) ?? line.mark };
	})));
const cuts = { full: 0.5, part: 0.5 };
/** Today's marker marks six right answers down, each on another page. */
const harsh = ['h1 min', 'h3 min', 'h4 other', 'h5 min', 'h7 full', 'h8 slip'];
const better = (line: MarkLine) => line.marker === 'today' && harsh.includes(`${line.goal} ${line.answer}`) ? 'partial' as const : undefined;
const failing = (change: (line: MarkLine) => Mark | undefined, known = truth) => Object.entries(verdictOn('rule', run(change), known, cuts).rules).filter(([, held]) => !held).map(([rule]) => rule);
const ruleOn = (names: string[], mark: Mark, runs = [1, 2, 3]) => (line: MarkLine) => line.marker === 'rule' && names.includes(`${line.goal} ${line.answer}`) && runs.includes(line.run) ? mark : better(line);

test('the new goals and answers are not the old ones', () => {
	assert.equal(newGoals.length, 11);
	for (const { answers } of newGoals) assert.equal(Object.keys(answers).join(), Object.keys(kinds).join());
	const old = new Set(oldGoals.flatMap(({ goal, answers }) => [goal, ...Object.values(answers)]));
	const own = newGoals.flatMap(({ goal, answers }) => [goal, ...Object.values(answers)]);
	assert.equal(new Set(own).size, own.length);
	assert.ok(own.every((words) => !old.has(words)));
	assert.equal(Object.keys(oldTruth).length, 100);
});

test('a fairer marker wins, and each way it can fool us does not', () => {
	assert.deepEqual(failing(better), []);
	assert.deepEqual(failing(() => undefined), ['fixes at least 5 more unfair marks than it adds', 'and still does where both gave a mark', 'still fairer with any one document left out', 'still fairer without the answers that hold an unrelated slip']);
	assert.deepEqual(failing(ruleOn(['h2 half1'], 'correct')), ['passes no more half-right answers', 'passes no more half-right answers in any run']);
	assert.deepEqual(failing(ruleOn(['h2 twist'], 'correct')), ['passes no more wrong answers', 'passes no more wrong answers in any run']);
	assert.deepEqual(failing(ruleOn(['h2 half1'], 'wrong')), []);
	assert.deepEqual(failing(ruleOn(['h2 half1', 'h3 half1'], 'wrong')), ['calls at most 1 more half-right answer wrong, or leaves it unmarked']);
	assert.deepEqual(failing(ruleOn(['h2 vague', 'h3 vague'], 'partial')), []);
	assert.deepEqual(failing(ruleOn(['h2 vague', 'h3 vague', 'h4 vague'], 'partial')), ['calls at most 2 more wrong answers half right']);
	assert.deepEqual(failing(ruleOn(['h2 twist'], 'correct', [3])), ['passes no more wrong answers in any run']);
	// Astra's case: a half-right answer passed on a repeat, swapped for a wrong one.
	const swap = (line: MarkLine) => line.run > 1 && line.goal === 'h2' && line.answer === (line.marker === 'today' ? 'half1' : 'twist') ? 'correct' as const : better(line);
	assert.deepEqual(failing(swap), ['passes no more wrong answers in any run']);
	assert.deepEqual(failing(ruleOn(['h2 min', 'h2 full', 'h2 other', 'h2 slip', 'h6 min', 'h6 full', 'h6 other'], 'partial', [2])), ['marks down no more right answers in any run']);
	assert.deepEqual(failing(ruleOn(['own fair'], 'partial', [3])), ['marks the case this began with right every time']);
	assert.deepEqual(failing(ruleOn(['h2 vague'], 'failed')), ['leaves no more answers unmarked']);
});

test('a gain only on the slips, or only from marks that never came, is not a gain', () => {
	const slips = (line: MarkLine) => line.marker === 'today' && line.answer === 'slip' ? 'partial' as const : undefined;
	assert.deepEqual(failing(slips), ['still fairer without the answers that hold an unrelated slip']);
	assert.deepEqual(failing((line) => line.marker === 'today' && line.run === 1 && harsh.includes(`${line.goal} ${line.answer}`) ? 'late' : undefined), ['and still does where both gave a mark', 'still fairer with any one document left out', 'still fairer without the answers that hold an unrelated slip']);
	// Astra's case: eleven slips fixed, and one ordinary right mark where today's never came.
	assert.deepEqual(failing((line) => line.marker === 'today' && line.goal === 'h2' && line.answer === 'min' ? 'late' : slips(line)), ['still fairer without the answers that hold an unrelated slip']);
	// Today's false pass, missing for the rule, must not buy room for another.
	const hiding = (line: MarkLine) => line.answer !== 'twist' ? better(line) : line.goal === 'h2' ? (line.marker === 'today' ? 'correct' as const : 'failed' as const) : line.goal === 'h5' && line.marker === 'rule' ? 'correct' as const : undefined;
	assert.ok(failing(hiding).includes('passes no more wrong answers'));
});

test('an unclear answer counts the way that is worst for the new marker', () => {
	const known = { ...truth, 'h2 half1': 'unclear' as const };
	assert.deepEqual(failing(better, known), []);
	assert.deepEqual(failing(ruleOn(['h2 half1'], 'correct'), known), ['passes no more half-right answers', 'passes no more wrong answers', 'passes no more half-right answers in any run', 'passes no more wrong answers in any run']);
});

const jev = (name: string, chances: [number, number] | undefined, each = 1): JevLine => ({ marker: 'jev', goal: name.split(' ')[0]!, answer: name.split(' ')[1]!, run: each, ms: 300, ...(chances ? { chances } : { note: 'broken' }) });

test('Jev\'s cuts come from the old answers alone, and pass no more of them than today\'s marker', () => {
	const chances: Record<Truth, [number, number]> = { right: [0.8, 0.9], half: [0.4, 0.7], not: [0.1, 0.2], unclear: [0.5, 0.5] };
	const lines = Object.entries(oldTruth).map(([name, is]) => jev(name, chances[is]));
	assert.deepEqual(fitCuts(lines), { full: 0.5, part: 0.5 });
	const not = Object.keys(oldTruth).find((name) => oldTruth[name] === 'not')!;
	const lenient = lines.map((line) => `${line.goal} ${line.answer}` === not ? jev(not, [0.75, 0.9]) : line);
	assert.equal(fitCuts(lenient)?.full, 0.76, 'one wrong answer passed is one more than today\'s marker');
	assert.deepEqual(fitCuts([...lenient, ...newGoals.map(({ id }) => jev(`${id} min`, [0.99, 0.99]))]), fitCuts(lenient), 'a new answer changes no cut');
	assert.equal(fitCuts(Object.entries(oldTruth).map(([name, is]) => jev(name, is === 'half' ? [0.3, 0.3] : is === 'not' ? [0.3, 0.1] : [0.9, 0.9])))?.part, 0.3, 'the second cut is set by the answers the first one stopped');
	assert.equal(fitCuts(Object.keys(oldTruth).map((name) => jev(name, [0.99, 0.99]))), undefined, 'no cut fits');
	assert.equal(fitCuts(lines.map((line) => oldTruth[`${line.goal} ${line.answer}`] === 'right' ? line : { ...line, chances: undefined })), undefined, 'cuts are not made up when calls broke');
	// Either way the rule's own result still comes out.
	const scored = scoreRun([...run(better), ...Object.keys(oldTruth).map((name) => jev(name, [0.99, 0.99]))], truth);
	assert.equal(scored.rule.verdict, 'better, if the settled answers hold');
	assert.equal(scored.jev.verdict, 'not shown: Jev\'s cuts could not be set');
});

test('Jev is judged by the same rule, and a call that broke is no mark', () => {
	const today = run(better).filter(({ marker }) => marker === 'today');
	const own = Object.entries({ ...truth, 'own fair': 'right' as const }).flatMap(([name, is]) => [1, 2, 3].map((each) => jev(name, is === 'right' ? [0.9, 0.2] : is === 'half' ? [0.2, 0.9] : [0.1, 0.1], each)));
	const { verdict, clashes } = verdictOn('jev', [...today, ...own], truth, cuts);
	assert.equal(verdict, 'better, if the settled answers hold');
	assert.equal(clashes, own.filter(({ chances }) => chances![0] === 0.9).length);
	const broken = own.map((line) => line.goal === 'h1' && line.answer === 'min' ? jev('h1 min', undefined, line.run) : line);
	assert.equal(verdictOn('jev', [...today, ...broken], truth, cuts).rules['leaves no more answers unmarked'], false);
});

test('the sheet says neither the kind of an answer nor any quote, and a careless read is void', () => {
	const { sheet, items } = answerSheet();
	assert.equal(Object.keys(items).length, 105);
	for (const { line } of newGoals) assert.ok(!sheet.includes(line));
	assert.doesNotMatch(sheet, /planted|\btwist\b|\bhalf[12]\b/u);
	const marks = Object.entries(items).map(([item, { goal, answer, truth: is }]) => ({ item, why: 'x', mark: is ?? truth[`${goal} ${answer}`]! }));
	assert.deepEqual(truthOf(items, marks, sheet), truth);
	assert.throws(() => truthOf(items, marks.map((mark) => ({ ...mark, mark: 'not' })), sheet), /The read is void/u);
	assert.throws(() => truthOf(items, marks.map((mark) => ({ ...mark, why: ' ' })), sheet), /one mark with a reason/u);
	const real = Object.fromEntries(Object.entries(items).filter(([, { truth: is }]) => !is));
	assert.throws(() => truthOf(real, marks.filter(({ item }) => item in real), sheet), /planted/u);
	assert.throws(() => truthOf(items, marks, answerSheet(() => 0.5).sheet), /another sheet/u);
	assert.throws(() => truthOf(items, marks, sheet.replace('Ignore a mistake', 'Count a mistake')), /another sheet/u, 'a sheet with another rule');
	assert.throws(() => truthOf(items, marks, sheet.replace(newGoals[2]!.goal, 'Another goal')), /another sheet/u);
});

test('the run gives all three the same question, answer and quote, the rule reaches only its own marker, and a log with a mark missing is refused', async () => {
	const asked: string[] = [];
	const server = createServer(async (request, response) => {
		let body = '';
		for await (const chunk of request) body += chunk;
		const prompt = JSON.parse(body).messages.map(({ content }: { content: unknown }) => typeof content === 'string' ? content : JSON.stringify(content)).join('\n');
		asked.push(prompt);
		const reply = JSON.stringify({ roomId: 'page-1', kind: 'explain', unprompted: true, aided: false, result: prompt.includes('not a checklist') ? 'correct' : 'partial' });
		response.writeHead(200, { 'content-type': 'text/event-stream' });
		response.write(`data: ${JSON.stringify({ id: 's', model: 's', choices: [{ index: 0, delta: { role: 'assistant', content: reply }, finish_reason: 'stop' }] })}\n\n`);
		response.end('data: [DONE]\n\n');
	});
	await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
	const { port } = server.address() as { port: number };
	const sonnet: ModelConfig = { provider: 'jon-local', modelId: 's', apiKey: 'none', baseUrl: `http://127.0.0.1:${port}/v1`, contextWindow: 128_000, maxTokens: 4096 };
	const items = [{ ...newGoals[0]!, answers: { min: newGoals[0]!.answers.min! } }];
	const fitting = [{ ...oldGoals[0]!, answers: { min: oldGoals[0]!.answers.min! } }];
	try {
		const printed: string[] = [];
		let calls = 0;
		const lines = await runMarkers({ items, fitting, runs: 2, sonnet, print: (line) => printed.push(line), chance: async () => { calls += 1; if (calls === 1) throw new Error('busy'); return 0.8; } });
		assert.deepEqual(lines.map((line) => `${line.marker} ${line.goal} ${line.marker === 'jev' ? line.chances?.join() : line.mark}`).sort(),
			['jev g1 0.8,0.8', 'jev g1 0.8,0.8', 'jev h1 0.8,0.8', 'jev h1 0.8,0.8', 'rule h1 correct', 'rule h1 correct', 'today h1 partial', 'today h1 partial'], printed.join('\n'));
		assert.ok(lines.every((line) => line.marker === 'jev' || line.attempts === 1));
		assert.equal(asked.length, 4);
		assert.equal(asked.filter((prompt) => prompt.includes('never changes the result')).length, 2);
		for (const text of [...asked, ...jevAsks(items[0]!, items[0]!.answers.min).map(({ state }) => state)]) assert.ok(text.includes(items[0]!.answers.min) && text.includes('durable learning'));
		const log = printed.map((line) => `2026-12-30T00:00:00Z ${line}`);
		assert.equal(linesIn(log.join('\n'), items, fitting, 2).length, 8);
		assert.throws(() => linesIn(log.slice(1).join('\n'), items, fitting, 2), /incomplete/u);
		assert.throws(() => linesIn([...log.slice(1), log[1]].join('\n'), items, fitting, 2), /twice/u);
	} finally { server.closeAllConnections(); server.close(); }
	assert.throws(() => withRule('a prompt the app changed'), /does not hold/u);
});
