import assert from 'node:assert/strict';
import { join, dirname } from 'node:path';
import test from 'node:test';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';
import { curatedById } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

/** Every question the learner reads in one reply, in its text and on its card. */
const asked = ({ text, data }) => [text, ...(data?.questionnaire ?? []).flatMap((card) => card.items.map((item) => item.prompt))]
	.flatMap((words) => words.match(/[^.?!\n]+\?/gu) ?? []).map((question) => question.trim());

/** Sends `text`, then has the tutor write what `reply(submission)` says: words, then a card. Returns the reply as the learner reads it. */
async function turn({ engine, responses, id }, text, reply) {
	const at = responses.length;
	const sent = await engine.submit(id, text);
	await until(async () => responses.length, (count) => count === at + 1);
	const read = async () => (await engine.snapshot(id)).submissions.find((each) => each.id === sent);
	const { words, card } = reply(await read());
	if (!card) finish(responses[at], words);
	else {
		chunk(responses[at], { content: words });
		finishTool(responses[at], 'present_question', { prompt: card, choices: ['The first one', 'The second one'] });
	}
	await until(read, (submission) => submission.outcome === 'completed');
	return (await engine.snapshot(id)).messages.find((each) => each.role === 'assistant' && each.submissionId === sent);
}

// The question stood in the text and again on the card (971959f6). In a room it stood in two parts, under a card of the tutor's own (f121b9a1).
test('a finished reply asks one question, whatever the tutor wrote beside its card', async () => fixture(async ({ options, responses, target }) => {
	const store = createSqliteSkillMapStore(join(dirname(target.filename), 'maps.sqlite'));
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, keepAlive: () => {} });
	try {
		const chat = await turn({ engine, responses, id: 'learner:chat' }, 'Ice floats.', () => ({ words: 'Good start. Why does ice float?', card: 'Why does ice float?' }));
		assert.deepEqual([chat.text, asked(chat)], ['Good start.', ['Why does ice float?']]);

		const room = { engine, responses, id: 'learner:room' };
		const home = curatedHomeId('learner', 'recursion');
		await store.saveMap(home, curatedById('recursion').map);
		await store.linkMap(room.id, home, 'base-case', undefined, 'study');
		let next;
		const answered = await turn(room, 'It stops at the smallest input because there is nothing left to split.', ({ step }) => {
			next = step.next.question;
			const last = asked({ text: next }).at(-1);
			return { words: `Yes, that holds.\n\n${next.replace(last, '')}`, card: last };
		});
		assert.equal(answered.text, `Yes, that holds.\n\n${next}`, 'the written question, once and whole');
		assert.deepEqual(asked(answered), asked({ text: next }), 'and no card beside it');
	} finally { await engine.close(); await store.close(); }
}));
