import type { RoomLabStore } from './room-lab-store.ts';
import { conversationBelongsToUser } from '../config/session.ts';
import { curatedForMap } from '../learning/curated-maps.ts';
import { curatedHomeId, curatedHomeTopic } from '../learning/placement-view.ts';
import type { LabRecord, LabRoom } from '../learning/room-lab.ts';
import { recordCheck, spacedClearMs, type SkillMap } from '../learning/skill-map.ts';
import { doorTurnGap, mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** A door can come from a library copy, a typed topic or a guest map kept after sign-in.
 * The return link alone proves neither ownership nor that the questions belong on this map. */
export async function doorMap(store: SkillMapStore, owner: string, room: LabRoom, from: unknown, aliasesOf?: (owner: string) => Promise<string[]>) {
	const home = from === undefined ? curatedHomeId(owner, room.mapId) : from;
	if (typeof home !== 'string' || (!conversationBelongsToUser(home, owner)
		&& !conversationBelongsToUser(home, owner, await aliasesOf?.(owner)))) return;
	const owners = mapOwners(owner, home);
	const map = await store.latestMap(home, owners);
	if (!map || (curatedHomeTopic(home) ?? room.mapId) !== room.mapId || curatedForMap(map)?.id !== room.mapId) return;
	return { store, home, owners, map };
}

/** A tutor reply is help, not an answer. Mark subsequent checks in this sitting, never the miss before it. */
/** A message that only asks for the map: the reply points to it and teaches nothing. */
const asksForMap = (text: string) => /^\W*(?:(?:open|show|see|go to|back to)\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?\W*$/iu.test(text);

/** The tutor's reply to a message in a finished room (step room-over) is help for that room's next checks, in a
 * chat or at the door: it is stored where the door tutor stores its own (`taughtAt`). Uncertain talk counts as
 * help; a bare request for the map does not. A second tab may write first, so the write is tried twice. */
export async function noteRoomTalk(lab: Pick<RoomLabStore, 'read' | 'write'>, owner: string, mapId: string, roomId: string, asked: string, at: Date): Promise<void> {
	if (asksForMap(asked)) return;
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const { record, version } = await lab.read(owner, mapId, roomId);
		if (record.taughtAt && Date.parse(record.taughtAt) >= at.getTime()) return;
		if (await lab.write(owner, mapId, roomId, { ...record, taughtAt: at.toISOString() }, version, at)) return;
	}
}

export function taughtRecently(record: LabRecord, at: string): boolean {
	if (!record.taughtAt) return false;
	const elapsed = Date.parse(at) - Date.parse(record.taughtAt);
	return elapsed >= 0 && elapsed < spacedClearMs;
}

/** One hand-in time for the whole try, even if the learner left the paper open overnight.
 * A door is a new session, outside the last chat's few-turn reveal window. Map credit still
 * applies helpInForce across sessions. Replaying the same hand-in uses the same two ids. */
export async function saveDoorChecks(target: { store: SkillMapStore; home: string; owners: string[]; map: SkillMap },
	roomId: string, record: LabRecord) {
	const { store, home, owners, map } = target;
	const { day, at } = record.handedIn!;
	const prefix = `door:${roomId}:${day}:`;
	const checks = (await store.mapChecks(home, owners)).filter((check) => !check.submissionId.startsWith(prefix));
	let turn = checks.reduce((last, check) => Math.max(last, check.turn), map.rooms.length) + doorTurnGap;
	for (const [index, { answer, grade, model, afterTutor }] of record.door!.entries()) {
		const submissionId = `${prefix}${index}`;
		const result = grade.ideas.every(Boolean) ? 'correct' : grade.ideas.some(Boolean) ? 'partial' : 'wrong';
		const judged = recordCheck({ roomId, kind: 'recall', result, response: 'free', unprompted: !afterTutor, aided: afterTutor === true,
			...(answer === '' && { dontKnow: true }) }, { map, checks, reveals: [], submissionId, callId: `grade-${submissionId}`, turn: turn++, at,
			...(model && { by: { grader: 'door-2026-12-16', model } }) });
		if (!judged.ok) throw new Error('Invalid door check.');
		await store.recordCheck(home, judged.value);
		checks.push(judged.value);
	}
}
