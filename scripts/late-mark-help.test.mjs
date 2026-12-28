import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { doorSet, labRoom } from '../src/learning/room-lab.ts';
import { openEngine } from '../src/server/durable/engine.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Astra on PR 747: an answer to a later check whose reply failed is marked when the learner comes back. The help it had was read at that
// later time, so an answer copied from an explanation became the learner's own once 12 hours had passed.
const room = labRoom('utilitarianism', 'consequences');
const owner = 'learner-late';
const home = curatedHomeId(owner, room.mapId);
const start = Date.parse('2026-12-16T15:00:00Z');
const hour = 3_600_000;
const held = doorSet(room, 1).at(-1);
const due = { kind: 'due-check', roomId: room.roomId, title: room.title, question: held.prompt, keyIdeas: held.keyIdeas, later: 0 };
const help = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due };

for (const [name, helpHours, sentHours, markedHours, own, replied] of [
	['sent just after help and marked once that help has run out', [0], 0.1, 26, false],
	['sent just after help, with more help since', [0, 25], 0.1, 26, false],
	['sent before any help and marked after some', [1], 0, 2, true],
	['sent just before help ran out, whose reply came just after', [0], 11.9995, 12.001, false, true],
	['sent before any help, whose reply came after some', [1], 0, 1.1, true, true],
]) {
	test(`an answer to a later check ${name} is ${own ? 'the learner\'s own' : 'helped'}`, async () => {
		const maps = createSqliteSkillMapStore(':memory:');
		const roomLab = createSqliteRoomLabStore(':memory:');
		try {
			await maps.saveMap(home, room.curated.map);
			for (const chat of ['helped', 'late']) await maps.linkMap(`${owner}:${chat}`, home, room.roomId);
			const judge = (chat, hours, submission, messages) => judgeSubmission({ store: maps, roomLab, conversationId: `${owner}:${chat}`, now: new Date(start + hours * hour),
				submissionId: submission.id, snapshot: { submissions: [submission], messages },
				complete: async () => JSON.stringify({ roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true }) });
			for (const hours of helpHours) {
				const id = `hint-${hours}`;
				await judge('helped', hours, { id, outcome: 'completed', text: 'Hint please', step: help }, [{ role: 'assistant', submissionId: id, text: 'Look at what the view counts: only what happens next.' }]);
			}
			await judge('late', markedHours, { id: 'lost', at: start + sentHours * hour, outcome: 'failed', text: 'What matters is what happens next.', step: due },
				replied ? [{ role: 'assistant', submissionId: 'lost', text: 'Yes: the view counts only what happens next.' }] : []);
			const checks = await maps.mapChecks(home, [owner]);
			assert.deepEqual(checks.map((check) => [check.aided, check.unprompted]), [[!own, own]]);
		} finally {
			await maps.close();
			await roomLab.close();
		}
	});
}

test('an answer sent after a stopped reply does not note that old reply as new help', async () => {
	// Astra on PR 747: the first answer was graded again as if its reply had just been shown.
	const maps = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	const id = `${owner}:stopped`;
	let away = true;
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	await maps.saveMap(home, room.curated.map);
	await maps.linkMap(`${owner}:before`, home, room.roomId);
	await maps.recordCheck(`${owner}:before`, { ...grade, response: 'free', submissionId: 'first', callId: 'grade-first', turn: 0, at: new Date(Date.now() - 48 * hour).toISOString() });
	await maps.linkMap(id, home, room.roomId);
	await engineFixture({ script: [{ holds: 'Nearly: the view counts' }, 'Thank you.'], judge: () => JSON.stringify(grade) }, async ({ options, settle }) => {
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: maps,
			roomLab: { read: roomLab.read.bind(roomLab), write: async (...args) => away ? false : roomLab.write(...args) } });
		const until = async (ready) => { for (let attempt = 0; attempt < 500 && !ready(await engine.snapshot(id)); attempt++) await delay(20); return engine.snapshot(id); };
		try {
			const first = await engine.submit(id, 'It is about the result.');
			await until((state) => state.messages.some((message) => message.role === 'assistant' && message.text));
			await engine.abort(id, first);
			await until((state) => state.submissions[0].outcome);
			await settle();
			away = false;
			const second = await engine.submit(id, 'What matters is what happens next.');
			await until((state) => state.submissions[1]?.outcome);
			await settle();
			const { record } = await roomLab.read(owner, room.mapId, room.roomId);
			assert.deepEqual((record.talk ?? []).map((entry) => entry.by), [`${id}/${second}`]);
		} finally { await engine.close(); }
	});
	await maps.close();
	await roomLab.close();
});
