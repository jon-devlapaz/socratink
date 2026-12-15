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
	test(`${name}: a valid map whose every room has four fixed unaided checks`, () => {
		const curated = JSON.parse(readFileSync(join(folder, name), 'utf8'));
		const drawn = drawMap(curated.map);
		assert.ok(drawn.ok, JSON.stringify(drawn));
		assert.ok(curated.source?.course && curated.source?.url?.startsWith('https://'), 'names the open course it follows');
		const ids = curated.map.rooms.map((room) => room.id);
		assert.deepEqual(curated.rooms.map((room) => room.room), ids, 'one check entry per room, in map order');
		for (const room of curated.rooms) {
			assert.equal(room.checks.length, 4, room.room);
			assert.equal(new Set(room.checks.map((check) => check.prompt)).size, 4, `${room.room}: four different questions`);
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
			// The room then asks its second check, so the lesson must not state its answer. Key ideas are for the grader
			// and keep straight apostrophes, so both sides compare without the lesson's curly ones.
			const plain = (text) => text.toLowerCase().replaceAll('’', "'");
			// The room goes on to its later checks in the same sitting (room-next), so the lesson must not state their answers either.
			for (const check of room.checks.slice(1)) for (const idea of check.keyIdeas) assert.ok(!plain(room.lesson).includes(plain(idea)), `${room.room}: lesson gives away "${idea}"`);
		}
	});

	// Failure case: a door was a bare pair, so nothing told a door a room needs from one that only helps, and no
	// reviewer could check the claim (map audit, 2026-12-15). Each curated door now says its kind and its reason.
	test(`${name}: every door says whether it is hard or soft and why, and no hard door repeats a longer hard way`, () => {
		const { doors } = JSON.parse(readFileSync(join(folder, name), 'utf8')).map;
		for (const door of doors) {
			assert.match(door.kind ?? '', /^(hard|soft)$/u, `${door.from} to ${door.to}: a kind`);
			assert.ok((door.why ?? '').trim().length >= 20, `${door.from} to ${door.to}: a reason`);
		}
		const hard = doors.filter((door) => door.kind === 'hard');
		const reaches = (from, to, skip, seen = new Set()) => hard.some((door) => door !== skip && door.from === from && !seen.has(door.to)
			&& (door.to === to || reaches(door.to, to, skip, seen.add(door.to))));
		assert.deepEqual(hard.filter((door) => reaches(door.from, door.to, door)).map((door) => `${door.from} to ${door.to}`), [],
			'a hard door that a chain of hard doors already makes is redundant');
	});

	// Final dogfood of the map cards (2026-12-15): authored questions showed a straight apostrophe and a hyphen for minus
	// ("doesn't", "n - 1") beside the app's curly words, and the preview broke "Week 3" between the word and its number.
	test(`${name}: words a learner reads are set as type: curly quotes, a minus sign, a label kept with its number`, () => {
		const curated = JSON.parse(readFileSync(join(folder, name), 'utf8'));
		const read = [curated.topic, curated.hook, curated.source.course, curated.source.short, curated.map.goal,
			...curated.map.rooms.flatMap((room) => [room.title, room.canDo]),
			...curated.rooms.flatMap((room) => [room.lesson, room.reading?.title, room.reading?.author, room.reading?.section,
				...room.checks.map((check) => check.prompt)])].filter((text) => typeof text === 'string');
		assert.deepEqual(read.filter((text) => /['"]/u.test(text)), [], 'curly quotes and apostrophes, never straight ones');
		assert.deepEqual(read.filter((text) => /\w - \w/u.test(text)), [], 'a minus sign between terms, never a hyphen');
		assert.deepEqual(read.filter((text) => /\b(?:Week|Lectures?|Chapter|Fall|CS|PSYC) \d/u.test(text)), [],
			'a label and its number joined by a no-break space, so a narrow screen never splits them');
	});
}
