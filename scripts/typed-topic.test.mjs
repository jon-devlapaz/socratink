import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedLibrary } from '../src/learning/curated-maps.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Failure case: a learner typed that they want to learn recursion, and the app opened its own library course on it: a map they
// never chose, with its first written question in place of the tutor's reply. "I want to learn chemistry, not recursion" did
// the same. A library map opens only when the learner picks it (Jon, 2026-12-29).
const reply = 'What would you like to use it for?';
const typed = [...curatedLibrary().map(({ topic }) => `I want to learn ${topic}.`), 'I want to learn recursion', 'I want to learn chemistry, not recursion'];
test('typed words never open a library map: the message goes to the tutor as it was written', () => engineFixture({
	script: typed.map(() => reply) }, async ({ options, settle }) => {
	const store = createSqliteSkillMapStore(':memory:');
	const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
	try {
		for (const [index, text] of typed.entries()) {
			const id = `learner-typed:${index}`;
			await engine.submit(id, text);
			await settle();
			const { submissions: [sent], messages } = await engine.snapshot(id);
			assert.equal(sent.step, undefined, `no room step for "${text}"`);
			assert.equal(messages.at(-1).text, reply, 'the learner reads the tutor\'s own reply');
			assert.equal(await store.latestMap(id, ['learner-typed']), undefined, `no map for "${text}"`);
		}
	} finally { await engine.close(); await store.close(); }
}));
