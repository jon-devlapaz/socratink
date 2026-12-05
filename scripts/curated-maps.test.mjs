import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { drawMap } from '../src/learning/skill-map.ts';

// Failure cases: a curated map the app would refuse to draw, a room with no fixed unaided check, a check
// with no key ideas to grade against, a check for a room the map lacks, or a map with no named source.
const folder = 'src/learning/curated-maps';
const files = readdirSync(folder).filter((name) => name.endsWith('.json'));

test('there is one curated map per field: computer science, psychology and the humanities', () => {
	const fields = files.map((name) => JSON.parse(readFileSync(join(folder, name), 'utf8')).field);
	assert.equal(files.length, 3);
	for (const field of ['computer science', 'psychology', 'humanities']) assert.ok(fields.some((entry) => entry.startsWith(field)), field);
});

for (const name of files) {
	test(`${name}: a valid map whose every room has two fixed unaided checks`, () => {
		const curated = JSON.parse(readFileSync(join(folder, name), 'utf8'));
		const drawn = drawMap(curated.map);
		assert.ok(drawn.ok, JSON.stringify(drawn.ok ? '' : drawn.error));
		assert.ok(curated.source?.course && curated.source?.url?.startsWith('https://'), 'names the open course it follows');
		const ids = curated.map.rooms.map((room) => room.id);
		assert.deepEqual(curated.rooms.map((room) => room.room), ids, 'one check entry per room, in map order');
		for (const room of curated.rooms) {
			assert.equal(room.checks.length, 2, room.room);
			for (const check of room.checks) {
				assert.match(check.prompt, /\?|^(Write|Name|Give|Describe|Explain)\b/u, `${room.room}: a question or a task`);
				assert.ok(check.keyIdeas.length >= 1 && check.keyIdeas.every((idea) => idea.trim()), `${room.room}: key ideas to grade against`);
			}
		}
	});
}
