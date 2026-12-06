import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, placementRooms } from '../learning/curated-maps.ts';
import type { Step } from '../learning/step.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** A conversation begun at a room of a curated map, after placement, opens on what placement found
 * there instead of the tutor's own diagnostic. A room the learner missed or did not know is taught
 * first; a room half there is finished; a room they had, or one placement never asked, opens on its
 * fixed check. Code picks the move and the question; the tutor writes the reply. */
export async function roomStartStep(store: SkillMapStore, conversationId: string): Promise<Step | undefined> {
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
	const move = !asked ? 'ask' : asked.result === 'correct' ? 'ask' : asked.result === 'partial' ? 'finish' : 'teach';
	// The placement question is spent once asked; the room's next check opens instead.
	const check = (asked ? checks[1] : undefined) ?? checks[0];
	// Teaching draws on the spent placement question's ideas, so it never gives away the answer to the question it then asks.
	return { kind: 'room-start', roomTitle: room.title, canDo: room.canDo, move, question: check.prompt, keyIdeas: (asked ? checks[0] : check).keyIdeas,
		...(asked ? { placementQuestion: checks[0].prompt } : {}),
		...(asked?.misconception ? { misconception: asked.misconception } : {}),
		placed: curated.map.rooms.slice(0, placementRooms).map((entry) => {
			const check = at(entry.id);
			return { title: entry.title, mark: !check ? 'not checked' : check.result === 'correct' ? 'had it' : check.result === 'partial' ? 'half there' : 'new to them' };
		}) };
}
