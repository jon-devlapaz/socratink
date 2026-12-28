import assert from 'node:assert/strict';
import test from 'node:test';
import { askBound, chanceFrom, gradeByKey, helpCases, helpChance, helpDesigns, parseJev, type Chance, type HelpCase } from './jev.ts';
import { helpItems, practised } from './role-score.ts';
import { helpQuestions, matchJobs, parseRoles, parseSetups, scrub } from './role-sweep.ts';
import { loadGold } from './skill-map-gold.ts';

const practice = practised(await loadGold());
const asked = helpItems(practice);
const questions = Object.fromEntries(Object.entries(await helpQuestions(practice)).filter(([id]) => asked.has(id)));
const cases = helpCases(practice, questions);

test('a Jev setup names a pinned version, a design and a cut, is never part of all, and needs the help job', () => {
	assert.deepEqual(parseJev('jev-1.16.0@new:50'), { version: 'jev-1.16.0', design: 'new', cut: 0.5 });
	assert.equal(parseJev('claude-opus-5-6@low'), undefined);
	for (const bad of ['jev-latest@new:50', 'jev-1.16.0@new', 'jev-1.16.0@nope:50', 'jev-1.16.0@new:0', 'jev-1.16.0@new:100', 'jev-1.16.0@constructor:50']) assert.throws(() => parseSetups(bad), /Unknown setup/u, bad);
	assert.ok(!parseSetups('all').some(({ jev }) => jev));
	const setups = parseSetups('jev-1.16.0@both:70');
	assert.deepEqual(setups.map(({ name }) => name), ['claude-sonnet-5-5@low', 'jev-1.16.0@both:70'], 'the base runs beside it');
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
		for (const { asks } of Object.values(helpDesigns)) for (const ask of asks(item)) assert.ok(!ask.state.includes(turn.text), `${id}#${index / 2 + 1} shows the answer`);
	}
	assert.ok(Object.values(cases).some(({ keyIdeas }) => keyIdeas.length), 'written questions bring their key');
	assert.ok(Object.values(cases).some(({ keyIdeas }) => !keyIdeas.length));
});

/** Answers each question by the first pattern its instructions match. */
const says = (answers: [RegExp, number][]): Chance => async (ask) => answers.find(([pattern]) => pattern.test(String(ask.instructions)))![1];
const item = (keyIdeas: string[]): HelpCase => ({ before: 'before', tutor: 'tutor', keyIdeas });

test('code combines the small questions: new and useful, a question that tips its answer, or a key idea the learner had not said', async () => {
	const answers = (adds: number, useful: number, tips: number) => says([[/not in the learner's last message/u, adds], [/help someone answer/u, useful], [/common mistake/u, tips]]);
	assert.equal(await helpChance('new', item([]), answers(0.9, 0.1, 0)), 0.9);
	assert.equal(await helpChance('both', item([]), answers(0.9, 0.1, 0.8)), 0.1);
	assert.equal(await helpChance('hint', item([]), answers(0.9, 0.1, 0.8)), 0.8);
	const key = says([[/^Leave out.*"one"/u, 0.9], [/^Does the message state.*"one"/u, 0.95], [/^Leave out.*"two"/u, 0.7], [/^Does the message state.*"two"/u, 0.2]]);
	assert.ok(Math.abs(await helpChance('key', item(['one']), key) - 0.05) < 1e-9, 'an idea the learner had said is not new');
	assert.equal(await helpChance('key', item(['one', 'two']), key), 0.7);
	assert.equal(await helpChance('key', item([]), answers(0.9, 0.4, 0)), 0.4, 'a question with no key falls back on both');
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
	assert.ok(askBound(ask) > 0 && askBound(ask) < 0.001);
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
