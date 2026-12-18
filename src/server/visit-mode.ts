import { userIdFromConversationId } from '../config/session.ts';
import { mapView } from '../learning/skill-map-view.ts';
import { mapOwners, type SkillMapStore, type VisitMode } from './skill-map-store.ts';

/** Starts a visit to `roomId` of the map at `home` and says what it is. The server decides once, from its own clock and
 * the room's check time as it stands now: no check to come is study, a check still ahead is practice, a check whose
 * time has come is due. The mode is stored with the link, so a reload, a slow grade or a catch-up pass reads the same
 * one: a practice visit stays practice after the check time passes, and a first study visit does not turn into
 * practice when its own first answer makes a check time. `linked` is false when the conversation already had a link. */
export async function openVisit(store: SkillMapStore, conversationId: string, home: string, roomId: string, now = new Date()): Promise<{ linked: boolean; mode?: VisitMode }> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return { linked: false };
	const owners = mapOwners(owner, home);
	const map = await store.latestMap(home, owners);
	const nextCheckAt = map && mapView(map, await store.mapChecks(home, owners)).rooms.find((room) => room.id === roomId)?.nextCheckAt;
	const mode: VisitMode = !nextCheckAt ? 'study' : Date.parse(nextCheckAt) > now.getTime() ? 'practice' : 'due';
	const linked = await store.linkMap(conversationId, home, roomId, now, mode);
	return { linked, mode: linked ? mode : await store.linkMode(conversationId, [owner]) };
}
