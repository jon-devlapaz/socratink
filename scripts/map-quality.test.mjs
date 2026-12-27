import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { askCount, checkMap, judgeTasks, modelFlags, score, taskPack } from './map-quality.mjs';

// Failure cases come from PR 551 (8cfd779): 22 written questions whose answer key wanted more than the prompt asked.
const room = (id, lesson, checks) => ({ room: id, lesson, checks });
const map = (rooms) => ({ topic: 'Test', rooms });

test('askCount counts extra question marks, joined asks, named counts and two named things', () => {
	assert.equal(askCount('How many people test positive in total?'), 1);
	assert.equal(askCount('How many true positives are there, how many false positives, and how many people test positive in total?'), 3);
	assert.equal(askCount('Of 200 healthy people, about how many test positive? Of 50 sick people?'), 2);
	assert.equal(askCount('Give two reasons it is hard to put a price on a human life.'), 2);
	assert.equal(askCount('Name the hit rate and the false-alarm rate.'), 2);
	assert.equal(askCount('How can it still read it, and would this work for any word?'), 2);
});

test('a prompt that asks for one thing with a key of two is flagged; asking for both is not', () => {
	const [before, after] = checkMap(map([room('tokens', '', [
		{ prompt: 'How can the model still read “replaying”?', keyIdeas: ['it cuts the word into known pieces', 'rare words take several tokens'] },
		{ prompt: 'How can the model still read “replaying”, and would this work for any word?', keyIdeas: ['it cuts the word into known pieces', 'rare words take several tokens'] },
	])]));
	assert.ok(before.flags.some((flag) => flag.rule === 'asks-fewer'));
	assert.deepEqual(after.flags.filter((flag) => flag.rule === 'asks-fewer'), []);
});

test('a lesson that states a later check’s key and a fixed key for "name two ways" are flagged', () => {
	const rows = checkMap(map([room('loop', 'The loop runs until the model picks a special token that means stop.', [
		{ prompt: 'What does the model do after each pick?', keyIdeas: ['it adds the token to the text'] },
		{ prompt: 'When does the loop end?', keyIdeas: ['when the model picks the special stop token'] },
		{ prompt: 'Name two ways to limit the harm if an agent is tricked.', keyIdeas: ['only the permissions it needs', 'ask a person first'] },
	])]));
	assert.ok(rows[1].flags.some((flag) => flag.rule === 'lesson-states-key'));
	assert.deepEqual(rows[2].flags.map((flag) => flag.rule), ['open-set-key']);
	assert.deepEqual(rows[0].flags, []);
});

test('two near-identical prompts are flagged once, on the first', () => {
	const rows = checkMap(map([room('merge', '', [
		{ prompt: 'Merge sort splits a list of eight numbers. How many levels of splitting are there?', keyIdeas: ['three'] },
		{ prompt: 'Merge sort splits a list of sixteen numbers. How many levels of splitting are there?', keyIdeas: ['four'] },
	])]));
	assert.equal(rows[0].flags.filter((flag) => flag.rule === 'near-duplicate').length, 1);
	assert.deepEqual(rows[1].flags, []);
});

test('the model pack keeps each role blind: the solver never sees the key, the asked judge never sees the lesson', () => {
	const pack = taskPack(map([room('r', 'A lesson.', [{ prompt: 'Why?', keyIdeas: ['one', 'two'] }])]));
	assert.deepEqual(Object.keys(pack.solve.tasks[0]).sort(), ['id', 'lesson', 'prompt']);
	assert.deepEqual(Object.keys(pack.asked.tasks[0]).sort(), ['id', 'keyIdea', 'prompt']);
	assert.deepEqual(pack.asked.tasks.map((task) => task.id), ['r/Q1/K1', 'r/Q1/K2']);
	const judge = judgeTasks(map([room('r', 'A lesson.', [{ prompt: 'Why?', keyIdeas: ['one', 'two'] }])]), [{ id: 'r/Q1', answer: 'Because.' }]);
	assert.deepEqual(judge.tasks, [{ id: 'r/Q1', prompt: 'Why?', learnerAnswer: 'Because.', keyIdeas: ['one', 'two'] }]);
});

test('model answers become flags on their question, and score counts catches and false alarms', () => {
	const pack = taskPack(map([room('r', 'A lesson.', [{ prompt: 'A?', keyIdeas: ['a'] }, { prompt: 'B?', keyIdeas: ['x'] }, { prompt: 'C?', keyIdeas: ['c'] }])]));
	const pass = [{ id: 'r/Q1/K1', asked: 'no', reason: 'not asked' }, { id: 'r/Q2/K1', asked: 'yes', reason: 'asked' }, { id: 'r/Q3/K1', asked: 'yes', reason: 'asked' }];
	const marks = (present) => [{ keyIdea: 'k', present, reason: 'r' }];
	const flags = modelFlags({
		asked: [pass, pass],
		solveJudged: [{ id: 'r/Q1', marks: marks('yes') }, { id: 'r/Q2', marks: marks('no') }, { id: 'r/Q3', marks: marks('yes') }],
		accuracy: [{ id: 'r/Q1', checked: 'c', faults: [] }, { id: 'r/Q2', checked: 'c', faults: [] }, { id: 'r/Q3', checked: 'c', faults: [{ kind: 'false', detail: 'wrong' }] }],
	}, pack);
	assert.deepEqual([...flags.keys()].sort(), ['r/Q1', 'r/Q2', 'r/Q3']);
	const results = [{ id: 'r/Q1', flags: flags.get('r/Q1') }, { id: 'r/Q2', flags: flags.get('r/Q2') }, { id: 'r/Q4', flags: [] }];
	const any = score(results, ['r/Q1', 'r/Q4']).find((line) => line.rule === 'any');
	assert.deepEqual(any, { rule: 'any', flagged: 2, caught: 1, falseAlarms: 1, of: 2 });
});

// Astra's review (2026-12-18): empty or partial model answers came back as zero flags, so a broken run read as clean.
test('model answers must cover every task of the pack, in two "asked" passes, or the read fails', () => {
	const pack = taskPack(map([room('r', '', [{ prompt: 'Why?', keyIdeas: ['one', 'two'] }])]));
	const pass = [{ id: 'r/Q1/K1', asked: 'yes', reason: 'needed' }, { id: 'r/Q1/K2', asked: 'yes', reason: 'needed' }];
	assert.throws(() => modelFlags({}, pack), /asked/u);
	assert.throws(() => modelFlags({ asked: [pass] }, pack), /two passes/u);
	assert.throws(() => modelFlags({ asked: [pass, pass.slice(1)] }, pack), /r\/Q1\/K1/u);
	assert.throws(() => modelFlags({ asked: [pass, [pass[0], { ...pass[1], asked: 'maybe' }]] }, pack), /r\/Q1\/K2/u);
	assert.equal(modelFlags({ asked: [pass, pass] }, pack).size, 0);
	const flags = modelFlags({ asked: [pass, [pass[0], { id: 'r/Q1/K2', asked: 'no', reason: 'not asked' }]] }, pack);
	assert.deepEqual([...flags.keys()], ['r/Q1'], 'either pass saying "not asked" flags the question');
});

// A count prompt ("two reasons", "two kinds of") is flagged for a person to review; no wording proves it closed (Astra, PR 621 audit).
// It passes only when this exact prompt and key were reviewed: the open-set grader cases (graded by the production grader, run
// 50509015618) or a set that is closed by its subject. Any change to either side needs a fresh review.
const closedBySubject = [
	{ prompt: 'What two things does the chance of having it, given a positive test, depend on?', keyIdeas: ['the base rate', 'how often the test is right and how often it raises false alarms'] },
	{ prompt: 'A friend says a new airport scanner flags 99% of weapons, so anyone it flags is probably armed. What two things would you ask, and why?', keyIdeas: ['how rare weapons are among passengers', 'how often it flags people who are not armed'] },
];
async function reviewedOpenSet() {
	const { readFileSync } = await import('node:fs');
	const cases = JSON.parse(readFileSync(new URL('../evals/map-quality/open-set-cases.json', import.meta.url), 'utf8'));
	return [...Object.values(cases.frozen), ...closedBySubject];
}
const isReviewed = (item, reviewed) => reviewed.some((entry) => entry.prompt === item.prompt && JSON.stringify(entry.keyIdeas) === JSON.stringify(item.keyIdeas));
const openSet = (item) => item.flags.some((flag) => flag.rule === 'open-set-key');

test('every curated count question is one a person reviewed, with this exact prompt and key', async () => {
	const { readdirSync, readFileSync } = await import('node:fs');
	const dir = new URL('../src/learning/curated-maps/', import.meta.url);
	const reviewed = await reviewedOpenSet();
	const unreviewed = readdirSync(dir).filter((name) => name.endsWith('.json')).flatMap((name) =>
		checkMap(JSON.parse(readFileSync(new URL(name, dir), 'utf8'))).flatMap((item) => openSet(item) && !isReviewed(item, reviewed) ? [`${name} ${item.id}`] : []));
	// Run 50444762373: on 7 such questions the production grader marked a fair other pair partly right.
	assert.deepEqual(unreviewed, []);
});

test('a count prompt is flagged whatever else it says, and a changed key needs a fresh review', async () => {
	const reviewed = await reviewedOpenSet();
	const context = reviewed.find((entry) => entry.prompt.startsWith('Each turn, an agent’s context fills up'));
	const [kinds, unrelated, mismatch, fixedPair] = checkMap(map([room('r', '', [
		{ prompt: 'Name two kinds of leftover text you could keep out.', keyIdeas: ['old turns', 'a summary'] },
		{ prompt: 'Name two safeguards. One person sends and one receives.', keyIdeas: ['a sandbox', 'a person approves'] },
		{ prompt: 'Name three risks of this plan.', keyIdeas: ['two things can go wrong, such as a leak or a crash'] },
		{ prompt: context.prompt, keyIdeas: ['full raw tool outputs', 'a short summary'] },
	])]));
	for (const item of [kinds, unrelated, mismatch, fixedPair]) assert.ok(openSet(item), item.prompt);
	assert.ok(!isReviewed(fixedPair, reviewed), 'the reviewed prompt with a one-pair key is not the reviewed question');
	assert.ok(isReviewed({ prompt: context.prompt, keyIdeas: context.keyIdeas }, reviewed));
});

// Failure cases: 22 keys held an idea the question never asked for, so a full answer was graded partly right (PR 551), and a room's
// last question was answered by the words of the two before it (PR 540). The checker cannot tell a real fault from a fair pair, so
// the pairs it flagged on 2026-12-27 are kept as they stood. A new flag, or a flagged pair whose words change, needs a person to read it.
test('no curated question starts asking for less than its key holds, or has its answer told before it is asked', () => {
	const unfair = /^(?:asks-fewer|(?:prompt|lesson|earlier-prompt)-states-key)$/u;
	const known = JSON.parse(readFileSync(new URL('../evals/map-quality/known-flags.json', import.meta.url), 'utf8'));
	const dir = new URL('../src/learning/curated-maps/', import.meta.url);
	const flagged = readdirSync(dir).filter((name) => name.endsWith('.json')).flatMap((name) => checkMap(JSON.parse(readFileSync(new URL(name, dir), 'utf8'))).flatMap((item) => {
		const flags = item.flags.filter((flag) => unfair.test(flag.rule));
		const words = createHash('sha256').update(JSON.stringify([item.prompt, item.keyIdeas])).digest('hex').slice(0, 12);
		return flags.length ? [{ id: `${name.replace('.json', '')} ${item.id}`, mark: `${[...new Set(flags.map((flag) => flag.rule))].join(' ')} ${words}`, flags }] : [];
	}));
	const fresh = flagged.filter(({ id, mark }) => known[id] !== mark);
	assert.equal(fresh.length, 0, `Reword the question or its key. If a full answer to these words does get full marks, add the line to evals/map-quality/known-flags.json:\n${
		fresh.map(({ id, mark, flags }) => `"${id}": "${mark}"\n${flags.map((flag) => `    ${flag.rule}: ${flag.detail}`).join('\n')}`).join('\n')}`);
	assert.deepEqual(Object.keys(known).filter((id) => !flagged.some((item) => item.id === id)), [], 'a question that is no longer flagged leaves the list');
});

test('a later answer that an earlier question of the room already tells is flagged', () => {
	const keyIdeas = ['odds for the next token, given the text so far'];
	const rows = checkMap(map([room('odds', '', [
		{ prompt: 'After the text “Once upon a”, a model gives the token “time” odds of 90%. What must be true of the odds of all the other tokens?', keyIdeas: ['together they are 10%'] },
		{ prompt: 'What does a language model give back instead?', keyIdeas },
	]), room('other', '', [{ prompt: 'What does a language model give back instead?', keyIdeas }])]));
	const told = (row) => row.flags.some((flag) => flag.rule === 'earlier-prompt-states-key');
	assert.deepEqual(rows.map(told), [false, true, false], 'only within one room');
});
