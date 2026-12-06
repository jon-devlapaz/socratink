import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, placementRooms } from '../learning/curated-maps.ts';
import type { Step } from '../learning/step.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** What a room begun from a curated map shows before the learner says anything (room-opening.tsx).
 * Code writes all of it, so it shows at once and puts no words in the learner's mouth. A room the
 * learner missed or did not know opens on its written lesson; a room half there opens on the same
 * lesson as the missing part; a room they had, or one placement never asked, opens on its question. */
export type RoomOpening = { roomTitle: string; canDo: string; move: 'teach' | 'finish' | 'ask'; lesson?: string; question: string };

type Found = RoomOpening & { placementQuestion?: string; misconception?: string; placed: { title: string; mark: string }[] };

async function findOpening(store: SkillMapStore, conversationId: string): Promise<Found | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return undefined;
	const roomId = await store.linkedRoom(conversationId, [owner]);
	if (!roomId) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const curated = curatedAtHome(home);
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	const checks = curated?.checks.get(roomId) ?? [];
	if (!curated || !room || !checks[0]) return undefined;
	const placed = (await store.checks(home, mapOwners(owner, home))).filter((check) => check.kind === 'placement');
	const at = (id: string) => placed.filter((check) => check.roomId === id).at(-1);
	const asked = curated.map.rooms.slice(0, placementRooms).findIndex((entry) => entry.id === roomId) >= 0 ? at(roomId) : undefined;
	const lesson = curated.lessons.get(roomId);
	const move = !asked || asked.result === 'correct' || !lesson ? 'ask' : asked.result === 'partial' ? 'finish' : 'teach';
	// The placement question is spent once asked; the room's next check opens instead.
	const check = (asked ? checks[1] : undefined) ?? checks[0];
	return { roomTitle: room.title, canDo: room.canDo, move, ...(move !== 'ask' ? { lesson } : {}), question: check.prompt,
		...(asked ? { placementQuestion: checks[0].prompt } : {}),
		...(asked?.misconception ? { misconception: asked.misconception } : {}),
		placed: curated.map.rooms.slice(0, placementRooms).map((entry) => {
			const check = at(entry.id);
			return { title: entry.title, mark: !check ? 'not checked' : check.result === 'correct' ? 'had it' : check.result === 'partial' ? 'half there' : 'new to them' };
		}) };
}

/** The opening the learner sees in a conversation begun at a curated room, or none for any other conversation. */
export async function roomOpening(store: SkillMapStore, conversationId: string): Promise<RoomOpening | undefined> {
	const found = await findOpening(store, conversationId);
	if (!found) return undefined;
	const { roomTitle, canDo, move, lesson, question } = found;
	return { roomTitle, canDo, move, ...(lesson ? { lesson } : {}), question };
}

/** The learner's first message in a begun room answers the question its opening showed. The step tells
 * the tutor what the screen showed, so its first reply is feedback on that answer, not a diagnostic. */
export async function roomStartStep(store: SkillMapStore, conversationId: string): Promise<Step | undefined> {
	const found = await findOpening(store, conversationId);
	return found && { kind: 'room-start', ...found };
}
