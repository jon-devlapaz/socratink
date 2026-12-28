import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedAtHome } from '../src/learning/curated-maps.ts';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { formatQuestionnaireAnswers, parseQuestionnaireDefinition } from '../src/questionnaire.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { chunk, finish, finishTool, fixture, until } from './durable-engine-fixture.mjs';

const owner = 'learner-see-it-rounds';
const home = curatedHomeId(owner, 'recursion');
const curated = curatedAtHome(home);

// Failure case (review of PR 732, 2026-12-28): the See it floor joined the rounds of a turn before it took out the tutor's hidden reasoning, so a think
// tag in one round hid the words of another. A full explanation was sent back, and the learner lost it for whatever the tutor wrote next.
test('after See it, hidden reasoning in one round does not send back the explanation in another', async () => {
	const explanation = 'Your answer named the whole list, so nothing got smaller. Set the first item aside and count the rest of the list, which is a shorter list of the same kind. Then add one for the item you set aside. An empty list counts as zero, and that is where it stops.';
	for (const [before, after] of [[explanation, '<think>I marked it. Nothing more to add.</think>'], [explanation, 'I marked it. Nothing more to add.</think>'],
		['<think>I should mark this first.', explanation]]) await fixture(async ({ requests, responses, options }) => {
		const store = createSqliteSkillMapStore(':memory:');
		await store.saveMap(home, curated.map);
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: store, keepAlive: () => {} });
		const tutorAt = (count) => until(async () => requests.flatMap((messages, index) =>
			messages.length === 1 && /^You (plan|grade)/.test(String(messages[0].content)) ? [] : [index]), (found) => found.length >= count)
			.then((found) => found[count - 1]);
		try {
			const id = `${owner}:room-see-it-rounds`;
			await store.linkMap(id, home, curated.map.rooms[3].id);
			await engine.submit(id, 'A wrong answer.');
			const first = await tutorAt(1);
			chunk(responses[first], { content: 'Not quite. The answer is the rest of the list.' });
			finishTool(responses[first], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(2)], '');
			const kept = await until(() => engine.snapshot(id), (value) => value.submissions[0]?.outcome === 'completed');
			const card = parseQuestionnaireDefinition(kept.messages.at(-1).data?.questionnaire?.at(-1));
			await engine.submit(id, formatQuestionnaireAnswers(card, [{ name: card.items[0].name, values: ['see-it'] }]));
			const third = await tutorAt(3);
			chunk(responses[third], { content: before });
			finishTool(responses[third], 'mark_reveal', { kind: 'full_answer' });
			finish(responses[await tutorAt(4)], after);
			const [settled] = await until(async () => [await engine.snapshot(id), JSON.stringify(requests).includes('cannot see any earlier reply')],
				([value, sentBack]) => sentBack || value.submissions[1]?.outcome === 'completed');
			assert.equal(JSON.stringify(requests).includes('cannot see any earlier reply'), false, `not sent back: ${before} | ${after}`);
			assert.ok(settled.messages.at(-1).text.startsWith(explanation), 'the learner keeps the explanation');
		} finally {
			for (const response of responses) if (!response.writableEnded) response.end();
			await engine.close(); await store.close();
		}
	});
});
