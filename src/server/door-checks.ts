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

/** The door tutor's replies are help for its room, kept in the room's record. The latest time is kept beside them for records from before that. */
const doorNotes = ({ taughtAt, talk = [] }: LabRecord) => {
	const own = talk.filter((entry) => entry.by === 'door').map((entry) => entry.at);
	// A time with another note beside it was a chat's, and chats are read themselves (room-help.ts).
	return taughtAt && !talk.some((entry) => entry.at === taughtAt) ? [...own, taughtAt] : own;
};
const doorMost = 200;
export function withDoorHelp(record: LabRecord, at: Date): LabRecord {
	const notes = [...doorNotes(record), at.toISOString()].slice(-doorMost);
	return { ...record, taughtAt: at.toISOString(), talk: notes.map((time) => ({ by: 'door', at: time })) };
}

/** The door tutor's help that still counted at `at`. Notes that go back no further than `at` in a full record may have lost some, and unsure is help. */
export function doorHelp(record: LabRecord, at: Date): Date[] {
	const times = doorNotes(record).map((time) => new Date(time));
	if (times.length >= doorMost && times.every((time) => time > at)) return [at];
	return times.filter((time) => time <= at && at.getTime() - time.getTime() < spacedClearMs);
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
