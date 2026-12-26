import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';

// Failure case: in a room the tutor writes its reply and adds a card that fails. A card that works ends the turn there and is
// dropped, because Socratink shows the next written question. The failed one sent the tutor back, and it wrote the whole
// reply again, so the learner read it twice (2 of 2 doubled replies in tutor-eval run 51911340202, 2026-12-26).
const owner = 'learner-failed-card';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);
const reply = 'Yes, that holds. You took the first item off and solved the rest of the list first.';
const badCard = { prompt: 'Which list is simplest?', choices: ['The empty list'] };
const mark = { id: 'mark', name: 'mark_reveal', args: { kind: 'partial' } };
const card = { id: 'card', name: 'present_question', args: badCard };

/** Sends one answer in a room, or in a plain chat. The tutor writes `words` and calls `calls`; if it is asked again it writes `again`. */
async function turn({ room = true, words, calls, again }) {
	let result;
	await fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, curated.map);
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutor = () => requests.flatMap((messages, index) => messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]);
		const tutorAt = async (count) => responses[(await until(async () => tutor(), (found) => found.length >= count))[count - 1]];
		try {
			const id = `${owner}:chat`;
			if (room) await store.linkMap(id, home, curated.map.rooms[3].id);
			await engine.submit(id, 'Take the first item off, then count the rest.');
			const first = await tutorAt(1);
			if (words) chunk(first, { content: words });
			if (calls.length === 1) finishTool(first, calls[0].name, calls[0].args, calls[0].id);
			else {
				chunk(first, { tool_calls: calls.map((call, index) => ({ index, id: call.id, type: 'function', function: { name: call.name, arguments: JSON.stringify(call.args) } })) });
				chunk(first, {}, 'tool_calls');
				first.end('data: [DONE]\n\n');
			}
			if (again) finish(await tutorAt(2), again);
			const settled = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome);
			result = { text: settled.messages.find((message) => message.role === 'assistant').text, asked: tutor().length, outcome: settled.submissions[0].outcome,
				reveal: settled.messages.find((message) => message.role === 'assistant').data?.reveal,
				tools: settled.messages.find((message) => message.role === 'assistant').tools?.map((tool) => tool.name) ?? [] };
		} finally { await engine.close(); await store.close(); }
	});
	return result;
}

test('in a room, a reply whose card failed ends there, so the tutor does not write it again', async () => {
	const { text, asked, outcome, tools } = await turn({ words: reply, calls: [card] });
	assert.equal(outcome, 'completed');
	assert.equal(asked, 1, 'the tutor is asked once');
	assert.ok(text.startsWith(`${reply}\n\n`), 'the reply, then the written question');
	assert.equal(text.split(reply).length, 2, 'the reply shows once');
	assert.deepEqual(tools, [], 'the failed card, with its choices, does not show');
});

test('a mark beside the failed card is kept', async () => {
	const { asked, reveal } = await turn({ words: reply, calls: [mark, card] });
	assert.equal(asked, 1);
	assert.deepEqual(reveal, [{ kind: 'partial' }]);
});

test('a failed card with no words the learner can see still sends the tutor back, in a room and out of one', async () => {
	for (const [room, words] of [[true, ''], [false, ''], [true, '(no text)'], [true, '<think>The learner is right.</think>']]) {
		const { text, asked } = await turn({ room, words, calls: [card], again: reply });
		assert.equal(asked, 2, `room: ${room}, words: ${words}`);
		assert.ok(text.includes(reply));
	}
});

test('outside a room a failed card still sends the tutor back: nothing else asks the question', async () => {
	const { asked } = await turn({ room: false, words: reply, calls: [card], again: 'Which list is simplest?' });
	assert.equal(asked, 2);
});
