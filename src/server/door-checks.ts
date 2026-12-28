import type { RoomLabStore } from './room-lab-store.ts';
import { conversationBelongsToUser } from '../config/session.ts';
import { curatedForMap } from '../learning/curated-maps.ts';
import { curatedHomeId, curatedHomeTopic } from '../learning/placement-view.ts';
import type { LabRecord, LabRoom } from '../learning/room-lab.ts';
import { recordCheck, spacedClearMs, type SkillMap } from '../learning/skill-map.ts';
import { onlyPointsToMap, sawHelp } from '../learning/seen-help.ts';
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
/** A message that only asks for the map. Its reply should only point to it, but may teach all the same (taught). */
const asksForMap = (text: string) => /^\W*(?:(?:open|show|see|go to|back to)\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?\W*$/iu.test(text);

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
	/** The learner message this reply answered: its own grade must not read the reply as earlier help. */
	by: string,
	/** When that message was sent. */
	askedAt?: number): Promise<boolean> {
	if (asksForMap(asked) && !taught(reply.live ? finished(reply) : reply)) return !reply.live;
	for (let attempt = 0; attempt < 2; attempt += 1) {
		const { record, version } = await lab.read(owner, mapId, roomId);
		// One note for each message: a second pass for the same reply moves nothing.
		if (record.talk?.some((entry) => entry.by === by)) return true;
		if (await lab.write(owner, mapId, roomId, withHelp(record, at, by, askedAt), version, at)) return true;
	}
	return false;
}

/** The room's record with help given at `at` in it. Every tutor that helps in a room records it here, in a chat or at the door, so newer
 * help never hides the help before it from an answer that was sent between them (taughtBeforeTalk). A note can be stored well after its
 * words were on screen, when its first write failed, so it also keeps when the help was asked for. */
export function withHelp(record: LabRecord, at: Date, by: string, askedAt?: number): LabRecord {
	const later = !record.taughtAt || Date.parse(record.taughtAt) < at.getTime();
	return { ...record, ...(later ? { taughtAt: at.toISOString() } : {}),
		talk: [...keptTalk(record.talk ?? [], at), { by, at: at.toISOString(), ...(askedAt === undefined ? {} : { asked: new Date(askedAt).toISOString() }),
			...(record.taughtAt ? { before: record.taughtAt } : {}) }] };
}

/** The earlier notes a room keeps beside a new one: each from the hours that help counts, since a dropped one hides which
 * help came first, and always the last few, for a grade that comes later than that. At most `talkMost` in all (about 35 KB),
 * a message every four minutes for those 12 hours. */
const keptTalk = (talk: NonNullable<LabRecord['talk']>, at: Date) => talk
	.filter((entry, index) => index > talk.length - talkFew || at.getTime() - Date.parse(entry.at) < spacedClearMs).slice(1 - talkMost);
const talkFew = 8;
const talkMost = 200;

/** Whether the room had recent help when this message was sent, in its records under each of the learner's ids. Help asked for after that never
 * counts, and the reply to the message itself, noted under it, is no earlier help. `sentAt` is missing only for a message whose log names
 * no time: then the first note of its reply stands for it (a note that lost its first write is stored later in one record), else `now`. */
export function taughtBeforeTalk(records: LabRecord[], by: string, sentAt: number | undefined, now: Date): boolean {
	const own = records.flatMap((record) => record.talk?.filter((entry) => entry.by === by).map((entry) => entry.at) ?? []);
	const at = new Date(sentAt ?? Math.min(now.getTime(), ...own.map((time) => Date.parse(time)))).toISOString();
	// Help that was asked for before the message, and noted after it, was being given as it was sent.
	const given = (entry: { at: string; asked?: string }) => entry.asked !== undefined && entry.asked <= at && entry.at > at ? at : entry.at;
	return records.some((record) => [record.taughtAt, ...(record.talk ?? []).flatMap((entry) => [entry.by === by ? undefined : given(entry), entry.before])]
		.some((taughtAt) => taughtAt !== undefined && !own.includes(taughtAt) && taughtRecently({ ...record, taughtAt }, at)));
}

/** Whether the room had recent help from outside this conversation. Help noted from this conversation's own replies
 * is in its transcript, where its grades already read it (help turns, stopped replies), so it is set aside here: a
 * hint on one written question does not make the next one in the same chat helped. */
export function taughtElsewhere(record: LabRecord, conversationId: string, at: string): boolean {
	return taughtRecently(withoutOwnTalk(record, conversationId), at);
}

/** When the recent help that `taughtElsewhere` finds stops counting, in milliseconds; undefined when there is none. */
export function helpEndsAt(record: LabRecord, conversationId: string, at: string): number | undefined {
	const { taughtAt } = withoutOwnTalk(record, conversationId);
	return taughtAt && taughtRecently({ ...record, taughtAt }, at) ? Date.parse(taughtAt) + spacedClearMs : undefined;
}

function withoutOwnTalk(record: LabRecord, conversationId: string): LabRecord {
	let taughtAt = record.taughtAt;
	for (const entry of [...(record.talk ?? [])].reverse()) {
		if (entry.at === taughtAt && entry.by.startsWith(`${conversationId}/`)) taughtAt = entry.before;
	}
	return { ...record, taughtAt };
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
