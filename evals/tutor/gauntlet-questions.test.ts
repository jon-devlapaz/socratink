import assert from 'node:assert/strict';
import test from 'node:test';
import { blindSheet, roundTrip, shuffle } from './gauntlet-questions.ts';

// Failure cases: the blind sheet names where an item came from; the shuffle changes between runs of the same rows.
const content = (who: string) => ({ who, ask: { text: `${who} asks`, points: ['p'] }, misconception: 'm', teach: 't', again: { text: 'again', points: ['q'] } });

test('the blind sheet mixes 20 written listeners with the 5 hand-written ones and hides the source', () => {
	const rows = Array.from({ length: 30 }, (_, index) => ({ map: 'recursion', room: `room-${index}`, listener: 0, ms: 1, content: content('A child') }));
	const { sheet, key } = blindSheet(rows);
	assert.equal(key.length, 25);
	assert.equal(key.filter((item) => item.source.startsWith('hand-written')).length, 5);
	assert.ok(!sheet.includes('room-') && !sheet.includes('hand-written'), 'the sheet never says where an item came from');
	assert.deepEqual(shuffle([1, 2, 3, 4, 5], 7), shuffle([1, 2, 3, 4, 5], 7));
});

test('the lesson answer is written from what the room taught, key ideas included, even with no lesson', async () => {
	const prompts: string[] = [];
	const listener = { ask: { text: 'Why?', points: ['p'] }, misconception: 'm', teach: 't', again: { text: 'again', points: ['q'] } };
	const complete = async (prompt: string) => { prompts.push(prompt);
		return prompt.startsWith('You write') ? JSON.stringify(listener) : prompt.startsWith('You check') ? '{"points":[true],"misconception":false}' : 'An answer.'; };
	await roundTrip(complete, { topic: 'T', title: 'Room', canDo: 'Do it', keyIdeas: ['the key idea'] }, 1);
	const answer = prompts.find((prompt) => prompt.startsWith('Answer this question') && prompt.includes('understood it'))!;
	assert.ok(answer.includes('the key idea'), 'run 1 gave a room with no lesson only its can-do line');
});
