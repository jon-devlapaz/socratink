import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import languageModels from '../../src/learning/curated-maps/language-models.json' with { type: 'json' };
import { drawMap } from '../../src/learning/skill-map.ts';
import { checkQuestions, decide, gradeAll, majority, report, roomOf, savedRows, vetoCounts, type Graded } from './key-idea-grader.ts';
import type { DataSet } from './key-idea-jev.ts';

const set = JSON.parse(await readFile(new URL('../key-idea-jev/dev-set-fable.json', import.meta.url), 'utf8')) as DataSet;
const jev = JSON.parse(await readFile(new URL('../key-idea-jev/dev-run-49731259118.json', import.meta.url), 'utf8')) as Record<string, Record<string, number>>;
const map = (() => { const drawn = drawMap(languageModels.map); assert.ok(drawn.ok); return drawn.value; })();

/** The map's rooms as the dev set froze them: the live map may change after the set was written, and then
 * the script refuses to run rather than this test failing. */
const frozenRooms = Object.entries(set.questions).reduce<{ room: string; checks: { prompt: string; keyIdeas: string[] }[] }[]>((rooms, [id, question]) => {
	const room = rooms.find((entry) => entry.room === roomOf(id)) ?? rooms[rooms.push({ room: roomOf(id), checks: [] }) - 1]!;
	room.checks[Number(/-q(\d+)$/u.exec(id)![1]) - 1] = question;
	return rooms;
}, []);

test('a dev-set question that no longer matches the map is caught', () => {
	assert.deepEqual(checkQuestions(set, frozenRooms), []);
	const changed = structuredClone(set);
	changed.questions['tokens-q1']!.keyIdeas[0] = 'something else';
	assert.deepEqual(checkQuestions(changed, frozenRooms), ['tokens-q1']);
	assert.equal(roomOf('next-token-odds-q2'), 'next-token-odds');
});

test('the saved Jev chances cover every key idea of the dev set, and a missing one throws instead of reading as a veto', () => {
	for (const design of ['D8', 'D4']) assert.ok(savedRows(set, jev[design]!, design).every((row) => !Number.isNaN(row.chance)), design);
	const { 'tokens-q1-a1#1': _gone, ...missing } = jev.D8!;
	assert.throws(() => savedRows(set, missing, 'D8'), /No saved D8 chance for tokens-q1-a1#1/u);
});

test('majority needs more than half of the repeats', () => {
	assert.equal(majority(['correct', 'correct', 'partial']), 'correct');
	assert.equal(majority(['correct', 'partial', 'wrong']), null);
	assert.equal(majority(['skipped', 'skipped', 'correct']), null);
});

test('the grader is called the way production grades a written question: the room, its key ideas and the question', async () => {
	const prompts: string[] = [];
	const one: DataSet = { ...set, answers: [set.answers.find((answer) => answer.id === 'tokens-q1-a2')!] };
	const graded = await gradeAll(one, map, async (prompt) => {
		prompts.push(prompt);
		return JSON.stringify({ roomId: 'tokens', kind: 'recall', unprompted: true, aided: false, result: 'correct' });
	}, 'test-model');
	assert.equal(prompts.length, 3);
	assert.match(prompts[0]!, /Grade only the opening question for this room against these key ideas/u);
	for (const idea of set.questions['tokens-q1']!.keyIdeas) assert.ok(prompts[0]!.includes(idea));
	assert.ok(prompts[0]!.includes(set.questions['tokens-q1']!.prompt));
	assert.deepEqual(graded, [{ id: 'tokens-q1-a2', results: ['correct', 'correct', 'correct'], grade: 'correct' }]);
});

/** The dev set with a grade per answer: graded correct when `credit` says so, wrong otherwise. */
const gradedBy = (credit: (answer: DataSet['answers'][number]) => boolean): DataSet =>
	({ ...set, answers: set.answers.map((answer) => ({ ...answer, grader: credit(answer) ? 'correct' : 'wrong' })) });
const rows = (graded: DataSet) => savedRows(graded, jev.D8!, 'D8');

test('a grader that only credits fully right answers gives the veto nothing to catch: stop', () => {
	const graded = gradedBy((answer) => answer.present.every(Boolean));
	const counts = vetoCounts(graded, rows(graded));
	assert.equal(counts.falseCredit.length, 0);
	assert.match(decide(counts), /^STOP/u);
});

test('a grader that credits every half-right answer is caught by the saved D8 veto: keep', () => {
	const graded = gradedBy((answer) => answer.present.every(Boolean) || answer.kind === 'half');
	const counts = vetoCounts(graded, rows(graded));
	assert.ok(counts.falseCreditHalf.length > 20);
	assert.ok(counts.caught.length >= counts.falseCredit.length - 3);
	assert.match(decide(counts), /^KEEP IF THE HAND-READ HOLDS/u);
});

test('a veto that withholds too much from right answers is dropped, and unsure answers are never scored', () => {
	const graded = gradedBy((answer) => answer.present.every(Boolean) || answer.kind === 'half');
	const allVeto = savedRows(graded, jev.D8!, 'D8').map((row) => ({ ...row, chance: 0 }));
	const counts = vetoCounts(graded, allVeto);
	assert.equal(counts.withheld.length, counts.rightCredited);
	assert.match(decide(counts), /^DROP/u);
	const unsure = set.answers.filter((answer) => answer.unsure?.some(Boolean)).map((answer) => answer.id);
	assert.ok(unsure.length > 0);
	assert.ok(unsure.every((id) => ![...counts.falseCredit, ...counts.withheld, ...counts.graderMissed].includes(id)));
	assert.equal(counts.answers, set.answers.length - unsure.length);
});

test('a failed grade is recorded as failed, never as a result', async () => {
	const one: DataSet = { ...set, answers: [set.answers[0]!] };
	const graded: Graded[] = await gradeAll(one, map, async () => { throw new Error('down'); }, 'test-model');
	assert.deepEqual(graded[0]!.results, ['failed', 'failed', 'failed']);
	assert.match(graded[0]!.problems![0]!, /repeat 1: call failed: down/u);
	assert.equal(graded[0]!.grade, null);
});

test('the report decides on D8 and prints D4 beside it', () => {
	const graded: Graded[] = set.answers.map((answer) => {
		const grade = answer.present.every(Boolean) ? 'correct' : 'wrong';
		return { id: answer.id, results: [grade, grade, grade], grade };
	});
	const lines = report(set, graded, jev);
	assert.ok(lines.some((line) => line.startsWith('D8 (decides)')));
	assert.ok(lines.some((line) => line.startsWith('D4 (report only)')));
	assert.match(lines.at(-1)!, /^Decision: STOP/u);
	const ranges = lines.flatMap((line) => [...line.matchAll(/95% (\d+)-(\d+)%/gu)]);
	assert.ok(ranges.length > 0 && ranges.every(([, low, high]) => Number(low) < Number(high) && Number(high) <= 100), `a share is out of 100: ${ranges.join('; ')}`);
});
