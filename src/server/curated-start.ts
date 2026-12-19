import { userIdFromConversationId } from '../config/session.ts';
import { curatedFor } from '../learning/curated-maps.ts';
import type { Step } from '../learning/step.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** A new conversation whose first message names a curated topic starts on that map before the first
 * reply, and the tutor opens with the first room's fixed question instead of its own diagnostic. */
export async function curatedStartStep(store: SkillMapStore, conversationId: string, text: string, now = new Date()): Promise<Step | undefined> {
	const owner = userIdFromConversationId(conversationId);
	const match = owner ? curatedFor(text) : undefined;
	if (!owner || !match) return undefined;
	// A conversation started at a room of an earlier map, or one that has a map already, keeps it.
	if (await store.linkedRoom(conversationId, [owner]) || await store.latestMap(conversationId, [owner])) return undefined;
	await store.saveMap(conversationId, match.map, now);
	const first = match.map.rooms[0]!;
	const check = match.checks.get(first.id)?.[0];
	return check ? { kind: 'curated-start', topic: match.topic, rooms: match.map.rooms.map((room) => room.title), roomTitle: first.title, question: check.prompt,
		roomId: first.id, keyIdeas: check.keyIdeas } : undefined;
}
