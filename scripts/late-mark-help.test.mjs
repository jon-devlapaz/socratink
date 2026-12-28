import assert from 'node:assert/strict';
import test from 'node:test';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { doorSet, labRoom } from '../src/learning/room-lab.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { judgeSubmission } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';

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

for (const [name, helpHours, sentHours, markedHours, own] of [
	['sent just after help and marked once that help has run out', [0], 0.1, 26, false],
	['sent just after help, with more help since', [0, 25], 0.1, 26, false],
	['sent before any help and marked after some', [1], 0, 2, true],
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
			await judge('late', markedHours, { id: 'lost', at: start + sentHours * hour, outcome: 'failed', text: 'What matters is what happens next.', step: due }, []);
			const checks = await maps.mapChecks(home, [owner]);
			assert.deepEqual(checks.map((check) => [check.aided, check.unprompted]), [[!own, own]]);
		} finally {
			await maps.close();
			await roomLab.close();
		}
	});
}
