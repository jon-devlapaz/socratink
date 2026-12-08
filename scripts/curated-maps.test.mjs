import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { drawMap } from '../src/learning/skill-map.ts';

// Failure cases: a curated map the app would refuse to draw, a room with no fixed unaided check, a check
// with no key ideas to grade against, a check for a room the map lacks, or a map with no named source.
const folder = 'src/learning/curated-maps';
const files = readdirSync(folder).filter((name) => name.endsWith('.json'));

for (const name of files) {
	test(`${name}: a valid map whose every room has two fixed unaided checks`, () => {
		const curated = JSON.parse(readFileSync(join(folder, name), 'utf8'));
		const drawn = drawMap(curated.map);
		assert.ok(drawn.ok, JSON.stringify(drawn));
		assert.ok(curated.source?.course && curated.source?.url?.startsWith('https://'), 'names the open course it follows');
		const ids = curated.map.rooms.map((room) => room.id);
		assert.deepEqual(curated.rooms.map((room) => room.room), ids, 'one check entry per room, in map order');
		for (const room of curated.rooms) {
			assert.equal(room.checks.length, 2, room.room);
			for (const check of room.checks) {
				assert.match(check.prompt, /\?|\b(Write|Rewrite|Name|Give|Describe|Explain)\b/iu, `${room.room}: a question or a task`);
				assert.ok(check.keyIdeas.length >= 1 && check.keyIdeas.every((idea) => idea.trim()), `${room.room}: key ideas to grade against`);
			}
			// An assigned reading is a real text a person can open: named, placed, short, and linked.
			if (room.reading) {
				const { title, author, section, minutes, url } = room.reading;
				assert.ok(title?.trim() && author?.trim() && section?.trim(), `${room.room}: a reading names its text, author and section`);
				assert.ok(Number.isInteger(minutes) && minutes >= 1 && minutes <= 15, `${room.room}: a reading takes 15 minutes or less`);
				assert.ok(url?.startsWith('https://'), `${room.room}: a reading links to its text`);
			}
		}
		// A room placement asks about opens on its lesson when the learner missed it (room-start.ts).
		for (const room of curated.rooms.slice(0, 3)) {
			const sentences = room.lesson?.split(/(?<=[.!?])\s+/u).length ?? 0;
			assert.ok(sentences >= 2 && sentences <= 4, `${room.room}: a lesson of two to four sentences`);
			// The room then asks its second check, so the lesson must not state its answer.
			for (const idea of room.checks[1].keyIdeas) assert.ok(!room.lesson.toLowerCase().includes(idea.toLowerCase()), `${room.room}: lesson gives away "${idea}"`);
		}
	});
}
