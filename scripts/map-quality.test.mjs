import assert from 'node:assert/strict';
import test from 'node:test';
import { askCount, checkMap, modelFlags, score, taskPack } from './map-quality.mjs';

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
});

test('model answers become flags on their question, and score counts catches and false alarms', () => {
	const flags = modelFlags({
		asked: [{ id: 'r/Q1/K2', asked: 'no', reason: 'not asked' }, { id: 'r/Q2/K1', asked: 'yes', reason: 'asked' }],
		solveJudged: [{ id: 'r/Q2', marks: [{ keyIdea: 'x', present: 'no' }] }],
		accuracy: [{ id: 'r/Q3', faults: [{ kind: 'false', detail: 'wrong' }] }],
	});
	assert.deepEqual([...flags.keys()].sort(), ['r/Q1', 'r/Q2', 'r/Q3']);
	const results = [{ id: 'r/Q1', flags: flags.get('r/Q1') }, { id: 'r/Q2', flags: flags.get('r/Q2') }, { id: 'r/Q4', flags: [] }];
	const any = score(results, ['r/Q1', 'r/Q4']).find((line) => line.rule === 'any');
	assert.deepEqual(any, { rule: 'any', flagged: 2, caught: 1, falseAlarms: 1, of: 2 });
});
