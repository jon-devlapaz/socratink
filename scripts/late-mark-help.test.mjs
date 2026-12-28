import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import { Hono } from 'hono';
import { curatedHomeId } from '../src/learning/placement-view.ts';
import { doorSet, labRoom } from '../src/learning/room-lab.ts';
import { DueLookupError, openEngine } from '../src/server/durable/engine.ts';
import { mountRoomLabRoute, roomLabConversation } from '../src/server/room-lab-route.ts';
import { createSqliteRoomLabStore } from '../src/server/room-lab-store.ts';
import { helpedBeforeCheck, judgeSubmission, noteRoomHelp } from '../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../src/server/skill-map-store.ts';
import { engineFixture } from './page-room-fixture.mjs';

// Astra on PR 747: an answer to a later check whose reply failed is marked when the learner comes back. The help it had was read at that
// later time, so an answer copied from an explanation became the learner's own once 12 hours had passed. The engine now saves with the
// message whether its room had recent help when it was sent (helpedBeforeCheck), and the grade reads that.
const room = labRoom('utilitarianism', 'consequences');
const owner = 'learner-late';
const home = curatedHomeId(owner, room.mapId);
const start = Date.parse('2026-12-16T15:00:00Z');
const hour = 3_600_000;
const held = doorSet(room, 1).at(-1);
const due = { kind: 'due-check', roomId: room.roomId, title: room.title, question: held.prompt, keyIdeas: held.keyIdeas, later: 0 };
const help = { kind: 'room-help', roomTitle: room.title, open: { question: held.prompt, keyIdeas: held.keyIdeas }, due };

/** The step of an answer sent `hours` in, as the engine saves it. */
const sentStep = async (store, roomLab, chat, hours) => await helpedBeforeCheck({ store, roomLab, conversationId: `${owner}:${chat}`, roomId: room.roomId, now: new Date(start + hours * hour) })
	? { ...due, helped: true } : due;

for (const [name, helpHours, sentHours, markedHours, own, replied, late] of [
	['sent just after help and marked once that help has run out', [0], 0.1, 26, false],
	['sent just after help, with more help since', [0, 25], 0.1, 26, false],
	['sent before any help and marked after some', [1], 0, 2, true],
	['sent just before help ran out, whose reply came just after', [0], 11.9995, 12.001, false, true],
	['sent after help whose note was stored late', [0.03], 0.02, 0.04, false, false, { asked: 0, shown: 0.01 }],
	['sent after help was asked for and before it showed a word', [0.03], 0.02, 0.05, true, true, { asked: 0, shown: 0.03 }],
	['sent just after help that has since dropped out of the room\'s history', [0, ...Array.from({ length: 30 }, (_, index) => index + 13)], 0.1, 60, false],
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
			const hint = async (hours) => {
				const id = `hint-${hours}`;
				const snapshot = { submissions: [{ id, at: start + (late?.asked ?? hours) * hour, outcome: 'completed', text: 'Hint please', step: help }],
					messages: [{ role: 'assistant', submissionId: id, text: 'Look at what the view counts: only what happens next.' }] };
				await noteRoomHelp({ store: maps, roomLab, conversationId: `${owner}:helped`, snapshot, submissionId: id, now: new Date(start + (late?.shown ?? hours) * hour) });
			};
			for (const hours of helpHours.filter((each) => each <= sentHours)) await hint(hours);
			const step = await sentStep(maps, roomLab, 'late', sentHours);
			for (const hours of helpHours.filter((each) => each > sentHours)) await hint(hours);
			await judge('late', markedHours, { id: 'lost', at: start + sentHours * hour, outcome: 'failed', text: 'What matters is what happens next.', step },
				replied ? [{ role: 'assistant', submissionId: 'lost', text: 'Yes: the view counts only what happens next.' }] : []);
			const checks = await maps.mapChecks(home, [owner]);
			assert.deepEqual(checks.map((check) => [check.aided, check.unprompted]), [[!own, own]]);
		} finally {
			await maps.close();
			await roomLab.close();
		}
	});
}

for (const [replied, more] of [[true, 1], [false, 1], [true, 8]]) {
	test(`${more} more from the door tutor does not hide its first explanation from an answer sent between them (${replied ? 'with' : 'no'} reply to the answer)`, async (t) => {
		// Astra on PR 747: the door kept only its last help time, and then eight of them pushed out what an answer left overnight needed.
		t.mock.timers.enable({ apis: ['Date'], now: start });
		const maps = createSqliteSkillMapStore(':memory:');
		const roomLab = createSqliteRoomLabStore(':memory:');
		const app = new Hono();
		mountRoomLabRoute(app, { store: roomLab, registered: async () => true,
			modelFor: async () => ({ model: 'fake', complete: async () => undefined, converse: async () => ({ content: [{ type: 'text', text: 'Only what happens next counts.' }] }) }) });
		const teach = async (more = {}) => {
			const response = await app.request(`/${encodeURIComponent(roomLabConversation(owner))}/room-lab`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({ map: room.mapId, room: room.roomId, day: '2026-12-16', action: 'teach', ...more }) });
			return (await response.json()).teach.turns.length;
		};
		try {
			await maps.saveMap(home, room.curated.map);
			await maps.linkMap(`${owner}:tab`, home, room.roomId);
			await roomLab.write(owner, room.mapId, room.roomId, { tries: [{ day: '2026-12-16', passed: false, gaps: [{ prompt: held.prompt, idea: held.keyIdeas[0], answer: '', slip: '' }] }], teach: { turns: [], worked: [] } }, 0);
			assert.equal(await teach(), 1);
			const sentAt = start + hour / 12;
			const answered = { store: maps, roomLab, conversationId: `${owner}:tab`, submissionId: 'copied',
				snapshot: { submissions: [{ id: 'copied', at: sentAt, outcome: 'completed', text: 'What matters is what happens next.', step: await sentStep(maps, roomLab, 'tab', 1 / 12) }],
					messages: replied ? [{ role: 'assistant', submissionId: 'copied', text: 'Yes: the view counts only what happens next.' }] : [] } };
			await noteRoomHelp({ ...answered, now: new Date(sentAt + 1000) });
			const overnight = more > 1 ? 24 : 0;
			for (let turn = 0; turn < more; turn += 1) {
				t.mock.timers.setTime(start + (overnight + (turn + 1) / 10) * hour);
				assert.equal(await teach({ text: 'The results?' }), 3 + turn * 2);
			}
			await judgeSubmission({ ...answered, now: new Date(start + (overnight + 1) * hour), catchUp: more > 1,
				complete: async () => JSON.stringify({ roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true }) });
			assert.deepEqual((await maps.mapChecks(home, [owner])).map((check) => [check.aided, check.unprompted]), [[true, false]]);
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
	const waits = [];
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	await maps.saveMap(home, room.curated.map);
	await maps.linkMap(`${owner}:before`, home, room.roomId);
	await maps.recordCheck(`${owner}:before`, { ...grade, response: 'free', submissionId: 'first', callId: 'grade-first', turn: 0, at: new Date(Date.now() - 48 * hour).toISOString() });
	await maps.linkMap(id, home, room.roomId);
	await engineFixture({ script: [{ holds: 'Nearly: the view counts' }, 'Thank you.'], judge: () => JSON.stringify(grade) }, async ({ options, settle }) => {
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: maps, logJudged: ({ submissionId, judged }) => waits.push([submissionId, judged.ahead?.status]),
			roomLab: { read: roomLab.read.bind(roomLab), write: async (...args) => away ? false : roomLab.write(...args) } });
		const until = async (ready) => { for (let attempt = 0; attempt < 500 && !ready(await engine.snapshot(id)); attempt++) await delay(20); return engine.snapshot(id); };
		try {
			const first = await engine.submit(id, 'It is about the result.');
			await until((state) => state.messages.some((message) => message.role === 'assistant' && message.text));
			await engine.abort(id, first);
			await until((state) => state.submissions[0].outcome);
			await settle();
			away = false;
			const second = await engine.submit(id, 'It is about the result.');
			await until((state) => state.submissions[1]?.outcome);
			await settle();
			const { record } = await roomLab.read(owner, room.mapId, room.roomId);
			assert.deepEqual((record.talk ?? []).map((entry) => entry.by), [`${id}/${second}`]);
			assert.deepEqual(waits.filter(([, status]) => status === 'marked'), [[first, 'marked'], [second, 'marked']], 'each answer\'s wait for its mark is logged under that answer');
		} finally { await engine.close(); }
	});
	await maps.close();
	await roomLab.close();
});

test('the engine saves with an answer to a later check that the room had help before it was sent, and refuses the answer when it cannot tell', async () => {
	const maps = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	const grade = { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true };
	const saved = async (chat, helped, lab) => {
		await maps.linkMap(`${owner}:${chat}`, home, room.roomId);
		await engineFixture({ script: ['Thank you.'], judge: () => JSON.stringify(grade) }, async ({ options, settle }) => {
			const engine = await openEngine({ ...options, curatedMaps: true, skillMap: maps, roomLab: lab });
			try {
				await engine.submit(`${owner}:${chat}`, 'What matters is what happens next.');
				for (let attempt = 0; attempt < 500 && !(await engine.snapshot(`${owner}:${chat}`)).submissions[0]?.outcome; attempt++) await delay(20);
				await settle();
				const { step } = (await engine.snapshot(`${owner}:${chat}`)).submissions[0];
				assert.deepEqual([step.kind, step.helped], ['due-check', helped]);
			} finally { await engine.close(); }
		});
	};
	try {
		await maps.saveMap(home, room.curated.map);
		await maps.linkMap(`${owner}:before`, home, room.roomId);
		await maps.recordCheck(`${owner}:before`, { ...grade, response: 'free', submissionId: 'first', callId: 'grade-first', turn: 0, at: new Date(Date.now() - 48 * hour).toISOString() });
		await assert.rejects(saved('unread', undefined, { read: async () => { throw new Error('away'); }, write: async () => false }), DueLookupError);
		await roomLab.write(owner, room.mapId, room.roomId, { tries: [], taughtAt: new Date(Date.now() - hour).toISOString() }, 0);
		await saved('engine', true, roomLab);
		assert.deepEqual((await maps.mapChecks(home, [owner])).filter((check) => check.later !== undefined).map((check) => [check.aided, check.unprompted]), [[true, false]]);
	} finally {
		await maps.close();
		await roomLab.close();
	}
});

test('help whose first writes fail is noted at the time its words were first shown', async () => {
	const maps = createSqliteSkillMapStore(':memory:');
	const roomLab = createSqliteRoomLabStore(':memory:');
	const id = `${owner}:slow-note`;
	const failed = [];
	let away = true;
	await maps.saveMap(home, room.curated.map);
	await maps.linkMap(`${owner}:before`, home, room.roomId);
	await maps.recordCheck(`${owner}:before`, { roomId: room.roomId, kind: 'recall', result: 'correct', aided: false, unprompted: true, response: 'free', submissionId: 'first', callId: 'grade-first', turn: 0, at: new Date(Date.now() - 48 * hour).toISOString() });
	await maps.linkMap(id, home, room.roomId);
	await engineFixture({ script: [{ holds: 'Look at what the view counts.' }] }, async ({ options, settle }) => {
		const engine = await openEngine({ ...options, curatedMaps: true, skillMap: maps,
			roomLab: { read: roomLab.read.bind(roomLab), write: async (...args) => { if (!away) return roomLab.write(...args); failed.push(Date.now()); return false; } } });
		try {
			const hint = await engine.submit(id, 'Can I have a hint?');
			for (let attempt = 0; attempt < 500 && failed.length < 8; attempt++) await delay(20);
			away = false;
			await engine.abort(id, hint);
			for (let attempt = 0; attempt < 500 && !(await engine.snapshot(id)).submissions[0].outcome; attempt++) await delay(20);
			await settle();
			const [note] = (await roomLab.read(owner, room.mapId, room.roomId)).record.talk;
			assert.ok(Date.parse(note.at) <= failed[0], 'the note says when the words were shown, not when it was stored');
		} finally { await engine.close(); }
	});
	await maps.close();
	await roomLab.close();
});
