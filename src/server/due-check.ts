import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, curatedForMap, laterQuestion } from '../learning/curated-maps.ts';
import { decide } from '../learning/decide.ts';
import { pageRoomOf, type Check } from '../learning/skill-map.ts';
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
	// A visit that opened as practice stays practice after the room's check time passes: the check is its own visit.
	const mode = await store.linkMode(conversationId, [owner]);
	if (mode === 'practice') return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const map = await store.latestMap(home, mapOwners(owner, home));
	if (!map) return undefined;
	// A page room has one written question, so its study visit shows the same words as its later check, and an answer
	// written there on day one could be sent after the check comes due. Only a visit that opened as the check is the check.
	const page = pageRoomOf(map, roomId);
	if (page && mode !== 'due') return undefined;
	const checks = await store.mapChecks(home, mapOwners(owner, home));
	const room = mapView(map, checks).rooms.find((entry) => entry.id === roomId);
	if (!room?.title) return undefined;
	// The learner chose this room, so only its own check can open the session.
	const move = decide({ now: now.toISOString(), room: roomId, events: [{ kind: 'session-start', at: now.toISOString() }],
		due: room.nextCheckAt ? [{ room: roomId, at: room.nextCheckAt }] : [] });
	if (move.kind !== 'recheck') return undefined;
	// The room asks the same question Home showed, so the check keeps Home's promise (PR 507 review, 2026-12-13).
	// A curated room asks a written question held back for this day, graded on its own key. The room of a goal from the
	// learner's own page has one written question, so each later check asks it again, graded on the page line. Any other
	// room asks its goal as a question, with the goal as the key.
	const written = laterQuestion(curatedAtHome(home) ?? curatedForMap(map), roomId, checks)
		?? (page && { prompt: page.question, keyIdeas: [page.line], later: laterCheckOf(roomId, checks) });
	return { kind: 'due-check', roomId, title: room.title, ...(room.canDo ? { canDo: room.canDo } : {}),
		...(written ? { question: written.prompt, keyIdeas: written.keyIdeas, later: written.later, ...(page?.written ? { written: true as const } : {}) } : room.canDo ? { question: checkQuestion(room.canDo) } : {}) };
}

/** Which later check of the room comes next, counted from the stored ones as laterQuestion counts them. */
function laterCheckOf(roomId: string, checks: readonly Check[]): number {
	return Math.max(-1, ...checks.map((check) => check.roomId === roomId && check.later !== undefined ? check.later : -1)) + 1;
}
