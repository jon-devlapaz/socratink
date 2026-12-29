import { createHash } from 'node:crypto';
import { userIdFromConversationId } from '../config/session.ts';
import { againId } from '../learning/ask-again.ts';
import { curatedForMap } from '../learning/curated-maps.ts';
import { laterHelpLine } from '../learning/learner-text.ts';
import { sentencesOf, wordsOf } from '../learning/page-goals.ts';
import { goalMessage } from '../learning/page-room.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { asksForMap, onlyPointsToMap, sawHelp } from '../learning/seen-help.ts';
import { cleanPageLine, pageRoomId, pageRoomOf, spacedClearMs, type SkillMap } from '../learning/skill-map.ts';
import { roomOver, typedRoom, writtenDue, writtenEnding, type Step } from '../learning/step.ts';
import { revealDataName, revealToolName } from '../reveal.ts';
import { doorHelp } from './door-checks.ts';
import type { ProductMessage, Snapshot } from './durable/contract.ts';
import type { RoomLabStore } from './room-lab-store.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** Which help a learner had for a room, read from the chats themselves each time it is asked. No note of it is kept, so none can be lost,
 * dropped or written late (Astra's reads of PR 753, 2026-12-29). Help is dated by when its message was sent. */
export type HelpSources = { store: SkillMapStore;
	/** The door tutor's own record. Without it no help is looked for, as on a preview whose days are not real. */
	roomLab?: Pick<RoomLabStore, 'read'>;
	/** Every id this learner has now (learner-ids.ts). */
	learnerIds?: readonly string[];
	/** A chat as a grade reads it. It only looks, so an unfinished reply there is not started again. */
	readChat?: (conversationId: string) => Promise<Snapshot>;
	/** The learner's chats that took a message since then. Visits to the room are read without it; a page goal's chat with no map yet is only found here. */
	recentChats?: (ownerIds: readonly string[], since: Date) => Promise<string[]> };
export type HelpRoom = { map: SkillMap | undefined; home: string; roomId: string };
/** Whose help it is: the learner of this conversation. A home that someone else owns now is not theirs. */
type Asker = { conversationId: string };
type Reply = { store: SkillMapStore; conversationId: string; snapshot: Snapshot; submissionId: string; readChat: NonNullable<HelpSources['readChat']> };
type Talk = { mapIds: string[]; roomId: string; reply: ProductMessage | undefined; known: readonly string[] | undefined };

/** When the room gave help that still counted at `at`. `own` names the messages to leave out. */
export async function roomHelp(sources: HelpSources & Asker, room: HelpRoom, at: Date, own: (conversationId: string, submissionId: string) => boolean): Promise<Date[]> {
	const { store, roomLab, readChat } = sources;
	const owner = userIdFromConversationId(sources.conversationId);
	const mapIds = talkMaps(room);
	if (!roomLab || !owner || !mapIds.length) return [];
	const ids = [...new Set([owner, ...sources.learnerIds ?? []])];
	const library = room.map && curatedForMap(room.map);
	const found: Date[] = [];
	for (const id of library ? ids : []) found.push(...doorHelp((await roomLab.read(id, library!.id, room.roomId)).record, at));
	if (!readChat) return found;
	const homes = [...new Set([room.home, ...library ? ids.map((id) => curatedHomeId(id, library.id)) : []])];
	const chats = new Set(homes.filter((home) => ids.includes(userIdFromConversationId(home)!)));
	for (const home of homes) for (const link of await store.mapLinks(home, ids)) if (link.roomId === room.roomId) chats.add(link.conversationId);
	for (const chat of await sources.recentChats?.(ids, new Date(at.getTime() - spacedClearMs)) ?? []) chats.add(chat);
	// One at a time: each read holds one of the few shared database connections (postgres-pool.ts).
	for (const conversationId of chats) {
		const snapshot = await readChat(conversationId);
		for (const { id: submissionId, at: saved } of snapshot.submissions) {
			// A message whose send time is lost may have been help before the answer, so it counts.
			const sent = saved ?? at.getTime();
			if (!helpCounts(sent, at) || own(conversationId, submissionId)) continue;
			if (await wasHelp({ store, conversationId, snapshot, submissionId, readChat }, mapIds, room.roomId)) found.push(new Date(sent));
		}
	}
	return found;
}
const helpCounts = (sent: number, at: Date) => sent <= at.getTime() && at.getTime() - sent < spacedClearMs;

/** When the help for a room stops counting for its check, as an ISO time: what the grade reads, so what the learner is told before the check is
 * what is stored after it. Undefined with no such help. The time is all that leaves here, never the help. A read that fails says nothing: Home and the check open all the same. */
export async function roomHelpUntil(options: HelpSources & HelpRoom & {
	/** The check's own conversation, whose replies the grade reads in its transcript instead. */
	conversationId?: string; now?: Date }): Promise<string | undefined> {
	const times = await roomHelp({ ...options, conversationId: options.conversationId ?? options.home }, options, options.now ?? new Date(), (chat) => chat === options.conversationId).catch(() => []); // guard-ok: hidden-failure: said above
	return times.length ? new Date(Math.max(...times.map((time) => time.getTime())) + spacedClearMs).toISOString() : undefined;
}

/** Whether a reply was help for the room `mapIds` and `roomId` name. A reply that Cancel stopped or that failed after it showed words counts the same.
 * A bare request for the map does not, unless its reply taught. */
async function wasHelp(options: Reply, mapIds: readonly string[], roomId: string): Promise<boolean> {
	const submission = options.snapshot.submissions.find((entry) => entry.id === options.submissionId)!;
	const later = await laterCheckRoom(options);
	const talk: Talk | undefined = later ? { mapIds: talkMaps(later), roomId: later.roomId, reply: replyTo(options), known: knownWords(later.map, later.roomId, submission.step) } : await roomTalk(options);
	if (!talk || talk.roomId !== roomId || !talk.mapIds.some((id) => mapIds.includes(id))) return false;
	const { shown } = submission;
	// Words that showed while the reply ran can be missing from the finished one. The page shows none of a held reply until it ends.
	const early = shown && !shown.held && (shown.beforeMark || shown.text.trim() !== '');
	const reply = helpIn(talk.reply);
	if (shown?.held && !submission.outcome) return false;
	if (!reply.visible && !early) return false;
	if (!asksForMap(submission.text)) return true;
	// A reply that still runs has said its finished sentences for certain. Half a sentence may yet be a question or a line that points to the map.
	// The learner's own words can stop halfway too, so each sentence of them is known by itself.
	const runs = !submission.outcome;
	const known = runs ? talk.known?.flatMap((words) => [words, ...words.split(/[.!?\n]+/)]) : talk.known;
	// Each is judged by itself: what showed and what was stored are mostly the same words, and must not be counted twice.
	const said = [reply.text, ...early ? [shown.text] : []].map((text) => runs ? text.replace(/[^.!?\n]*$/, '') : text);
	return submission.readBeforeCard === true || shown?.beforeMark === true
		|| said.some((text) => sawHelp({ text, revealed: reply.revealed }) || (known !== undefined && !onlyPointsToMap(text, known)));
}
const replyTo = ({ snapshot, submissionId }: Reply) => snapshot.messages.findLast((message) => message.role === 'assistant' && message.submissionId === submissionId);

/** What names a room across a learner's chats: the library map's own, or for a room from the learner's page its
 * home conversation, its page line and its goal. A drafted map's rooms have none (taughtInOtherChat). */
function talkMaps({ map, home, roomId }: HelpRoom): string[] {
	const library = map && curatedForMap(map);
	if (library) return [library.id];
	const page = pageRoomOf(map, roomId);
	return page ? [home, ...pageKeys(page.line, [map!.goal])] : [];
}

const hashed = (text: string) => createHash('sha256').update(text).digest('hex').slice(0, 32);
const lineKey = (line: string) => `page-line:${hashed(cleanPageLine(line))}`;

/** The keys of a page line and of the goals it answers, in every chat of a learner, so help in one chat is help for a check in
 * another. The line of a typed goal is picked afresh for each chat, so the same goal words are one key whatever their line, and
 * each sentence of a line is one, for a line that shares it. A goal with no letter or digit has no key. */
function pageKeys(line: string | undefined, goals: readonly string[]): string[] {
	const lines = line === undefined ? [] : [line, ...sentencesOf(line)].map(lineKey);
	const words = goals.map((goal) => wordsOf(goal).join(' ')).filter(Boolean);
	return [...new Set([...lines, ...words.map((goal) => `page-goal:${hashed(goal)}`)])];
}

/** The rooms a reply outside a later check was help for. Every reply the learner could read in a room of a library map or of their own page
 * that answered no written question is help for that room's next checks, in a fresh chat too: a hint or another move that left the question
 * open (room-help), feedback on an answer that told or hinted at the full one, talk after the room ended (room-over; in older chats also no
 * step), any reply in a practice visit or in any other visit to a page room, any reply in the chat of a page goal (for other chats on the same
 * goal words or on a sentence of the same page line), a line found for it or not. And every reply in the chat of a question that came back, for the
 * room its learner first asked it in (`always`, read as if the reply were there). */
async function roomTalk(options: Reply, always = false): Promise<Talk | undefined> {
	const { snapshot, conversationId, store, readChat } = options;
	if (againId(conversationId)) {
		const from = snapshot.submissions.map(({ step }) => step?.kind === 'asked-again' ? step.from : undefined).find(Boolean);
		const asked = from && await roomTalk({ store, readChat, ...from, snapshot: await readChat(from.conversationId) }, true);
		return asked && { ...asked, reply: replyTo(options) };
	}
	const owner = userIdFromConversationId(conversationId);
	const index = snapshot.submissions.findIndex((entry) => entry.id === options.submissionId);
	const submission = snapshot.submissions[index];
	if (!owner || !submission) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const linked = home !== conversationId;
	const practice = linked && await store.linkMode(conversationId, [owner]) === 'practice';
	const kind = submission.step?.kind;
	// Older chats hold a message with no room step (or a re-check) where the learner lookup failed on its send, and a press
	// on a card under a later check's reply has no step either, so the messages before it say whether the room had ended.
	// The engine now stores room-over when that lookup fails (engine.ts submit).
	const ended = kind === 'room-over' || ((kind === undefined || kind === 'recheck')
		&& roomOver({ ...snapshot, submissions: snapshot.submissions.slice(0, index) }) !== undefined);
	const reply = snapshot.messages.findLast((message) => message.role === 'assistant' && message.submissionId === submission.id);
	// Feedback that told an answer in full, or gave a clue, is help in another visit left open on the same question. A page goal's chat has its own rule below.
	// So is an answer that showed before the tutor marked it: the finished reply is a See it card by then, and holds no such words (late-mark.ts).
	const told = (revealed(reply) || submission.readBeforeCard === true || submission.shown?.beforeMark === true) && goalMessage(snapshot) === undefined;
	const talk = always || practice || kind === 'room-help' || ended || told;
	// A goal message whose first reply still runs, or was stopped after it showed words, names its line itself.
	const page = goalMessage(snapshot);
	const line = linked ? undefined : submission.goalLine ?? page?.line;
	// The goals this chat looked for a line for: one, or more when a stopped or failed goal message was sent again.
	const picked = linked ? [] : snapshot.submissions.filter((entry) => entry.pick).map((entry) => entry.text);
	if (!talk && !linked && !line && !picked.length) return undefined;
	const roomId = linked ? await store.linkedRoom(conversationId, [owner]) : typedRoom(snapshot);
	if (roomId && (talk || linked)) {
		const map = await store.latestMap(home, mapOwners(owner, home));
		const mapIds = talkMaps({ map, home, roomId });
		// Every reply in a visit to a page room that is not its later check is help for that check. Such a visit can store the
		// room's first answer (gradeSubmission), and the feedback on it is help too.
		if (mapIds.length > 0 && (talk || pageRoomOf(map, roomId))) {
			return { mapIds: [...new Set([...mapIds, ...pageKeys(undefined, picked)])], roomId, reply, known: knownWords(map, roomId, submission.step) };
		}
	}
	// Any other reply in the chat of a page goal, before its map is written too, is help for other chats on the same goal or line.
	// Words known without any telling are those of the chat's own goal. A stopped goal message may have named the answer.
	const goal = line ? page?.goal ?? submission.text : picked.at(-1);
	return goal === undefined ? undefined : { mapIds: pageKeys(line, [goal, ...picked]), roomId: pageRoomId,
		reply, known: codeWords(submission.step, goal) };
}

/** What a reply's help is read from, and whether the learner could read any of it. */
export function helpIn(reply: ProductMessage | undefined) {
	const text = reply?.text ?? '';
	return { text, revealed: revealed(reply), visible: Boolean(text.trim()) || revealed(reply) };
}

/** The words a reply in a room from the learner's page can hold without telling them anything: what code writes under it,
 * their goal and the room's name. Undefined for any other room. */
function knownWords(map: SkillMap | undefined, roomId: string, step: Step | undefined): string[] | undefined {
	const page = pageRoomOf(map, roomId);
	return page && codeWords(step, map!.goal, page.title);
}
const codeWords = (step: Step | undefined, ...own: string[]) => [writtenEnding(step) ?? '', laterHelpLine, ...own];

/** The room a conversation opened on the later check of. Every reply the learner could read there is help for that room's next check, in this chat
 * or a fresh one: a hint, a reply that was stopped after it showed words, an explanation given to "just tell me", feedback on an answer
 * (Astra's validation of PR 573, 2026-12-18: each was followed by an independent right answer in a second chat). */
export async function laterCheckRoom({ snapshot, conversationId, store }: Pick<Reply, 'snapshot' | 'conversationId' | 'store'>): Promise<HelpRoom | undefined> {
	const first = snapshot.submissions[0]?.step;
	const due = first?.kind === 'room-help' ? first.due : writtenDue(first);
	const owner = userIdFromConversationId(conversationId);
	if (!due || !owner) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const room = { map: await store.latestMap(home, mapOwners(owner, home)), home, roomId: due.roomId };
	return talkMaps(room).length ? room : undefined;
}

export function revealed(message: ProductMessage | undefined): boolean {
	return (message?.data?.[revealDataName]?.length ?? 0) > 0
		|| message?.tools?.some((tool) => tool.name === revealToolName && tool.state === 'done' && !tool.isError) === true;
}
