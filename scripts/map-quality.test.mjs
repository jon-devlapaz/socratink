import assert from 'node:assert/strict';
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

test('no curated question asks for "two" things from an open set while its key names one pair', async () => {
	const { readdirSync, readFileSync } = await import('node:fs');
	const dir = new URL('../src/learning/curated-maps/', import.meta.url);
	const open = readdirSync(dir).filter((name) => name.endsWith('.json')).flatMap((name) => {
		const flags = checkMap(JSON.parse(readFileSync(new URL(name, dir), 'utf8')));
		return flags.flatMap((item) => item.flags.some((flag) => flag.rule === 'open-set-key') ? [`${name} ${item.id}`] : []);
	});
	// Run 50444762373: on 7 such questions the production grader marked a fair other pair partly right.
	// These two ask for a closed set: a posterior depends on exactly the base rate and the test's error rates.
	const closedSets = ['base-rates.json updating/Q2', 'base-rates.json judge-evidence/Q2'];
	assert.deepEqual(open.filter((id) => !closedSets.includes(id)), []);
});

test('an open-set count is closed when the prompt names each part or the key names the class', () => {
	const [plain, parts, classKey] = checkMap(map([room('r', '', [
		{ prompt: 'Name two ways to limit the harm.', keyIdeas: ['a sandbox', 'a person approves'] },
		{ prompt: 'Give two reasons the numbers mislead: one about what they measure, and one about the scale.', keyIdeas: ['a', 'b'] },
		{ prompt: 'Give two things a model does that a page cannot explain.', keyIdeas: ['two things a page cannot explain, such as new text or varied replies'] },
	])]));
	assert.ok(plain.flags.some((flag) => flag.rule === 'open-set-key'));
	assert.ok(!parts.flags.some((flag) => flag.rule === 'open-set-key'));
	assert.ok(!classKey.flags.some((flag) => flag.rule === 'open-set-key'));
});
