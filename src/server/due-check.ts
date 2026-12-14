import { userIdFromConversationId } from '../config/session.ts';
import { decide } from '../learning/decide.ts';
import { checkQuestion, mapView } from '../learning/skill-map-view.ts';
import type { Step } from '../learning/step.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** A conversation started at a map room (Check this room / Practice) whose spaced check is due opens with
 * that check, unaided, before anything new. decide() makes the call; this only reads the map. */
export async function dueCheckStep(store: SkillMapStore, conversationId: string, now = new Date()): Promise<Step | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return undefined;
	const roomId = await store.linkedRoom(conversationId, [owner]);
	if (!roomId) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const map = await store.latestMap(home, mapOwners(owner, home));
	if (!map) return undefined;
	const room = mapView(map, await store.mapChecks(home, mapOwners(owner, home))).rooms.find((entry) => entry.id === roomId);
	if (!room?.title) return undefined;
	// The learner chose this room, so only its own check can open the session.
	const move = decide({ now: now.toISOString(), room: roomId, events: [{ kind: 'session-start', at: now.toISOString() }],
		due: room.nextCheckAt ? [{ room: roomId, at: room.nextCheckAt }] : [] });
	// The room asks the same question Home showed, so the check keeps Home's promise (PR 507 review, 2026-12-13).
	return move.kind === 'recheck' ? { kind: 'due-check', roomId, title: room.title,
		...(room.canDo ? { canDo: room.canDo, question: checkQuestion(room.canDo) } : {}) } : undefined;
}
