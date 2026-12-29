import type { RoomLabStore } from './room-lab-store.ts';
import { conversationBelongsToUser } from '../config/session.ts';
import { curatedForMap } from '../learning/curated-maps.ts';
import { curatedHomeId, curatedHomeTopic } from '../learning/placement-view.ts';
import type { LabRecord, LabRoom } from '../learning/room-lab.ts';
import { recordCheck, spacedClearMs, type SkillMap } from '../learning/skill-map.ts';
import { asksForMap, onlyPointsToMap, sawHelp } from '../learning/seen-help.ts';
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
/** A tutor reply to talk in a room. `known` is set for a room from the learner's own page: the words of the reply that they had already.
 * `live` is set while the reply still runs. */
type RoomReply = { text: string; revealed: boolean; known?: readonly string[]; live?: boolean };

/** Whether the reply to a map request taught. In a room from the learner's page any words beyond where the map is count.
 * In a library room only a marked or long reply does, so a short explanation there is not seen. */
const taught = (reply: RoomReply) => sawHelp(reply) || (reply.known !== undefined && !onlyPointsToMap(reply.text, reply.known));

/** What a reply that still runs has said for certain: its finished sentences. Half a sentence may yet be a question or a
 * line that points to the map. The learner's own words can stop halfway too, so each sentence of them is known by itself. */
const finished = (reply: RoomReply): RoomReply => ({ ...reply, text: reply.text.replace(/[^.!?\n]*$/, ''),
	known: reply.known?.flatMap((words) => [words, ...words.split(/[.!?\n]+/)]) });

/** The tutor's reply to a message in a finished room (step room-over) is help for that room's next checks, in a
 * chat or at the door: it is stored where the door tutor stores its own (`taughtAt`). Uncertain talk counts as
 * help; a bare request for the map does not, unless its reply taught. A second tab may write first, so the write is tried twice.
 * False when it is worth another look: a reply to a map request still runs and has not taught so far, or both writes lost. */
export async function noteRoomTalk(lab: Pick<RoomLabStore, 'read' | 'write'>, owner: string, mapId: string, roomId: string, asked: string, reply: RoomReply, at: Date,
	/** The learner message this reply answered, when its own grade must not read the reply as earlier help. */
	by?: string): Promise<boolean> {
	if (asksForMap(asked) && !taught(reply.live ? finished(reply) : reply)) return !reply.live;
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const { record, version } = await lab.read(owner, mapId, roomId);
		const later = !record.taughtAt || Date.parse(record.taughtAt) < at.getTime();
		const noted = by === undefined || record.talk?.some((entry) => entry.by === by);
		// One note for each message: a second pass for the same reply moves nothing.
		if (by !== undefined && noted) return true;
		if (!later && noted) return true;
		const talk = noted ? record.talk : withTalk(record.talk, by!, at);
		if (await lab.write(owner, mapId, roomId, { ...record, ...(later ? { taughtAt: at.toISOString() } : {}), ...(talk ? { talk } : {}) }, version, at)) return true;
	}
	return false;
}

/** A room keeps its last notes (about 25 KB), however old, since a grade can come days after its answer was sent. */
const talkMost = 200;
export const withTalk = (talk: LabRecord['talk'], by: string, at: Date) => [...talk ?? [], { by, at: at.toISOString() }].slice(-talkMost);

/** When the room gave help, by its notes and its latest help time. `own` names the notes to set aside: the reply to the answer being graded, or every
 * reply of its own conversation, whose grades read them in the transcript (a hint on one written question does not make the next one there helped). */
const helpTimes = ({ taughtAt, talk = [] }: LabRecord, own: (by: string) => boolean) => [
	...talk.filter((entry) => !own(entry.by)).map((entry) => entry.at),
	...(taughtAt && !talk.some((entry) => entry.at === taughtAt) ? [taughtAt] : [])];
const counts = (taughtAt: string, at: number) => at >= Date.parse(taughtAt) && at - Date.parse(taughtAt) < spacedClearMs;

/** Whether the room had recent help when an answer was sent. Help that came later never counts. */
export const helpedBefore = (record: LabRecord, sent: Date, own: (by: string) => boolean): boolean =>
	helpTimes(record, own).some((taughtAt) => counts(taughtAt, sent.getTime()));

/** When the recent help from outside this conversation stops counting, in milliseconds; undefined when there is none. */
export function helpEndsAt(record: LabRecord, conversationId: string, at: string): number | undefined {
	const recent = helpTimes(record, (by) => by.startsWith(`${conversationId}/`)).filter((taughtAt) => counts(taughtAt, Date.parse(at)));
	return recent.length ? Math.max(...recent.map((taughtAt) => Date.parse(taughtAt))) + spacedClearMs : undefined;
}

export const taughtRecently = (record: LabRecord, at: string): boolean => record.taughtAt !== undefined && counts(record.taughtAt, Date.parse(at));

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
