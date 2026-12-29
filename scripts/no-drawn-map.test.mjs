import assert from 'node:assert/strict';
import test from 'node:test';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Failure case: a learner who only chatted got a map of 4 to 10 rooms they never asked for. It was drawn after the fourth
// reply past the opener, or as soon as the tutor's reply held its own text map. A room or a map comes from the learner's yes
// (Jon, 2026-12-29).
const drafted = JSON.stringify({ goal: 'Explain how rivers form', rooms: [
	{ id: 'source', title: 'Where a river starts', canDo: 'Explain where the water comes from' },
	{ id: 'erosion', title: 'How it cuts a valley', canDo: 'Explain how water wears rock away' },
	{ id: 'delta', title: 'Where it ends', canDo: 'Explain why a delta builds up' },
	{ id: 'whole', title: 'The whole river', canDo: 'Explain a river from source to sea', goal: true }],
doors: [{ from: 'source', to: 'erosion' }, { from: 'erosion', to: 'delta' }, { from: 'delta', to: 'whole' }], placements: [] });
const textMap = 'Here is where you stand.\n\n```\nrain    [##....] 1/5\nvalleys [####..] 2/5\n```\n\nWhere does the water go next?';
const said = ['How do rivers form?', 'Rain falls on hills.', 'It runs down.', 'It joins other streams.', 'It reaches the sea.', 'It drops its mud.'];

for (const [when, script] of [['after many replies', []], ['when the tutor writes its own text map', ['What do you know?', textMap, textMap]]])
	test(`a chat never draws a map on its own, ${when}`, () => engineFixture({ script, judge: () => drafted }, async ({ options, settle, prompts }) => {
		const store = createSqliteSkillMapStore(':memory:');
		const engine = await openEngine({ ...options, skillMap: store, curatedMaps: true, pageRooms: true });
		try {
			for (const text of said) { await engine.submit('learner-chat:one', text); await settle(); }
			assert.ok((await engine.snapshot('learner-chat:one')).submissions.every(({ outcome }) => outcome === 'completed'));
			assert.equal(await store.latestMap('learner-chat:one', ['learner-chat']), undefined);
			assert.equal(prompts.length, 0, 'and no model call is made to draw one');
		} finally { await engine.close(); await store.close(); }
	}));
