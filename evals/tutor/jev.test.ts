import assert from 'node:assert/strict';
import test from 'node:test';
import { askCost, chanceFrom, counted, gradeByKey, helpCases, helpDesigns, helpScore, parseJev, ranked, rankingLines, repeats, tune, type Chance, type HelpCase } from './jev.ts';
import { helpItems, practised } from './role-score.ts';
import { helpQuestions, matchJobs, parseRoles, parseSetups, scrub } from './role-sweep.ts';
import { loadGold } from './skill-map-gold.ts';
import { budget, LimitReached } from './spend.ts';

const practice = practised(await loadGold());
const asked = helpItems(practice);
const questions = Object.fromEntries(Object.entries(await helpQuestions(practice)).filter(([id]) => asked.has(id)));
const cases = helpCases(practice, questions);

test('a Jev setup names a pinned version, a design and a cut, is never part of all, and needs the help job', () => {
	assert.deepEqual(parseJev('jev-1.16.0@new:50'), { version: 'jev-1.16.0', design: 'new', cut: 0.5 });
	assert.equal(parseJev('claude-opus-5-6@low'), undefined);
	for (const bad of ['jev-latest@new:50', 'jev-1.16.0@new', 'jev-1.16.0@nope:50', 'jev-1.16.0@new:0', 'jev-1.16.0@new:100', 'jev-1.16.0@constructor:50']) assert.throws(() => parseSetups(bad), /Unknown setup/u, bad);
	assert.ok(!parseSetups('all').some(({ jev }) => jev));
	const setups = parseSetups('jev-1.16.0@useful:70');
	assert.deepEqual(setups.map(({ name }) => name), ['claude-sonnet-5-5@low', 'jev-1.16.0@useful:70'], 'the base runs beside it');
	matchJobs(parseRoles('grader,help'), setups);
	assert.throws(() => matchJobs(parseRoles('grader'), setups), /--roles help/u);
	assert.equal(scrub('HTTP 401: synthetic-jev', { TYPESAFE_API_KEY: 'synthetic-jev' }), 'HTTP 401: [redacted]');
});

test('Jev sees the words before the answer and never the answer, for every answer the Claude help check is asked about', async () => {
	assert.deepEqual(Object.keys(cases).sort(), [...asked].sort());
	for (const { id, turns } of practice) for (const [index, turn] of turns.entries()) {
		const item = cases[`${id}#${index / 2 + 1}`];
		if (turn.role !== 'learner' || !item) continue;
		assert.equal(item.before, turns[index - 2]?.text);
		if (turn.step?.kind === 'room-next') assert.deepEqual([item.question, item.said.includes(item.question!)], [turn.step.open.question, false], 'the whole written question is apart from the feedback');
		else assert.deepEqual([item.said, item.question, item.keyIdeas], [item.tutor, undefined, []]);
		for (const { asks } of Object.values(helpDesigns)) for (const ask of asks(item)) assert.ok(!ask.state.includes(turn.text), `${id}#${index / 2 + 1} shows the answer`);
	}
	assert.ok(Object.values(cases).some(({ keyIdeas }) => keyIdeas.length), 'written questions bring their key');
	assert.ok(Object.values(cases).some(({ keyIdeas }) => !keyIdeas.length));
});

/** Answers each question by the first pattern its instructions match. */
const says = (answers: [RegExp, number][]): Chance => async (ask) => answers.find(([pattern]) => pattern.test(String(ask.instructions)))![1];
const item = (keyIdeas: string[]): HelpCase => ({ before: 'before', tutor: 'tutor', said: 'tutor', keyIdeas });

test('code combines the small questions: a useful addition, a question that tips its answer, or a key idea the learner had not said', async () => {
	const answers = (helps: number, tips: number) => says([[/help to answer/u, helps], [/itself point/u, tips]]);
	assert.equal(await helpScore('useful', item([]), answers(0.1, 0.8)), 0.1);
	assert.equal(await helpScore('hint', item([]), answers(0.1, 0.8)), 0.8);
	const key: Chance = async ({ state, instructions }) => {
		const tutor = state.startsWith('Tutor');
		return String(instructions).includes('"one"') ? (tutor ? 0.9 : 0.95) : tutor ? 0.7 : 0.2;
	};
	assert.ok(Math.abs(await helpScore('key', item(['one']), key) - 0.05) < 1e-9, 'an idea the learner had said is not new');
	assert.equal(await helpScore('key', item(['one', 'two']), key), 0.7);
	assert.equal(await helpScore('key', item([]), answers(0.4, 0)), 0.4, 'a question with no key falls back on useful');
});

test('designs share the answer to an identical question within a repeat, and never across repeats', async () => {
	let calls = 0;
	const scoresOf = repeats(async () => { calls += 1; return calls / 100; }, 2);
	const useful = await scoresOf('useful', { a: item([]) });
	const hint = await scoresOf('hint', { a: item([]) });
	assert.deepEqual(useful, { a: [0.01, 0.02] });
	assert.deepEqual(hint, { a: [0.03, 0.04] });
	assert.equal(calls, 4, 'only the hint question was new');
});

test('a cut is chosen on exact scores, and each conversation is also judged by a cut chosen without it', () => {
	const labels = new Map([['a#2', true], ['b#2', false], ['c#2', true]]);
	assert.deepEqual(tune({ 'a#2': [0.5], 'b#2': [0.4996], 'c#2': [0.9] }, labels), { cut: 0.5, fitted: { missed: 0, invented: 0 }, held: { missed: 0, invented: 0 } });
	const low = tune({ 'a#2': [0.2], 'b#2': [0.1], 'c#2': [0.9] }, labels);
	assert.deepEqual([low.cut, low.fitted, low.held], [0.2, { missed: 0, invented: 0 }, { missed: 1, invented: 0 }], 'without a, the cut stays at 50 and misses it');
	assert.equal(tune({ 'a#2': [0.43], 'b#2': [0.565], 'c#2': [0.9] }, labels).cut, 0.43, 'of two cuts as near 50, the lower');
	const same = { 'a#2': [0.9], 'b#2': [0.1], 'c#2': [0.9] };
	const cases = { 'a#2': item([]), 'b#2': item([]), 'c#2': item([]) };
	const order = ranked([{ version: 'jev-1.16.0', design: 'new', scores: same }, { version: 'jev-1.14.0', design: 'hint', scores: same }, { version: 'jev-1.14.0', design: 'useful', scores: same },
		{ version: 'jev-1.14.0', design: 'plain', scores: { ...same, 'b#2': [0.95] } }], cases, labels).map(({ version, design }) => `${version}@${design}`);
	assert.deepEqual(order, ['jev-1.14.0@useful', 'jev-1.16.0@new', 'jev-1.14.0@hint', 'jev-1.14.0@plain'], 'ties go to fewer questions, then the older version');
	const read = [{ version: 'jev-1.14.0', design: 'plain', scores: same }];
	assert.match(rankingLines(read, cases, labels, true).join(), /^Jev jev-1\.14\.0@plain: .*0 helps missed \+ 0 invented of 3/u);
	assert.deepEqual(rankingLines(read, cases, labels, false), ['The base help check is INCOMPLETE, so no Jev design is ranked.']);
});

test('a version that keeps failing stops, each call is counted before it starts, and work ends before a failure is passed on', async () => {
	const ask = helpDesigns.plain!.asks(item([]))[0]!;
	const spend = budget(1);
	let calls = 0;
	const broken = counted(spend, 'jev-1.16.0', async () => { calls += 1; throw new Error('HTTP 400'); }, 3);
	for (let call = 0; call < 3; call += 1) await assert.rejects(broken(ask), /HTTP 400/u);
	await assert.rejects(broken(ask), LimitReached);
	assert.equal(calls, 3);
	assert.ok(Math.abs(spend.spent() - 3 * askCost(ask)) < 1e-12);
	await assert.rejects(counted(budget(1e-9), 'jev-1.16.0', async () => 1)(ask), LimitReached);
	let ended = 0;
	await assert.rejects(helpScore('hint', item([]), async ({ instructions }) => {
		if (/help to answer/u.test(String(instructions))) throw new Error('first');
		await new Promise((done) => setTimeout(done, 5));
		ended += 1;
		return 0.5;
	}), /first/u);
	assert.equal(ended, 1);
});

test('a call with no usable chance, or from another version, throws and is never a no', async () => {
	const ask = helpDesigns.plain!.asks(item([]))[0]!;
	const sent: string[] = [];
	const reply = (body: unknown, status = 200): typeof fetch => async (_url, init) => { sent.push(String(init?.body)); return new Response(JSON.stringify(body), { status }); };
	assert.equal(await chanceFrom('key', 'jev-1.16.0', reply({ model: 'jev-1.16.0', answers: { q: { noul: 0.3 } } }))(ask), 0.3);
	assert.equal((JSON.parse(sent[0]!) as { model: string }).model, 'jev-1.16.0');
	await assert.rejects(chanceFrom('key', 'jev-1.16.0', reply({ model: 'jev-1.14.0', answers: { q: { noul: 0.3 } } }))(ask), /jev-1\.14\.0 answered/u);
	await assert.rejects(chanceFrom('key', 'jev-1.16.0', reply({ error: 'busy' }, 429))(ask), /HTTP 429/u);
	await assert.rejects(chanceFrom('key', 'jev-1.16.0', reply({ model: 'jev-1.16.0', answers: {} }))(ask), /unreadable/u);
	await assert.rejects(chanceFrom('key', 'jev-1.16.0', reply({ answers: { q: { noul: 0.3 } } }))(ask), /an unnamed version answered/u);
	for (const noul of [-1, 1.1]) await assert.rejects(chanceFrom('key', 'jev-1.16.0', reply({ model: 'jev-1.16.0', answers: { q: { noul } } }))(ask), /as a chance/u);
	for (const noul of [0, 1]) assert.equal(await chanceFrom('key', 'jev-1.16.0', reply({ model: 'jev-1.16.0', answers: { q: { noul } } }))(ask), noul);
});

test('grading by the key calls an answer right only when every key idea is in it', async () => {
	const all = await gradeByKey(practice, async () => 0.9);
	assert.match(all.line, /^missed 0 of \d+ right answers, credited (\d+) of \1 that are not right$/u);
	const ideas = [...new Set(all.rows.map(({ ideas: each }) => each.length))];
	assert.ok(ideas.some((count) => count > 1));
	const first = practice.flatMap(({ turns }) => turns.flatMap((turn) => turn.role === 'learner' && turn.step?.kind === 'room-next' ? [turn.step.open.keyIdeas[0]!] : []));
	const one = await gradeByKey(practice, async (ask) => first.some((idea) => String(ask.instructions).includes(`"${idea}"`)) ? 0.9 : 0.1);
	assert.ok(one.rows.filter(({ ideas: each }) => each.length > 1).some(({ said }) => !said), 'one idea of two is not enough');
});
