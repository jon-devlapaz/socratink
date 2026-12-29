import { beforeExplain, goalMessage, squeezed } from '../learning/page-room.ts';
import type { OpenGoal } from '../learning/skill-map-view.ts';
import { openFixedQuestion } from '../learning/step.ts';
import { conversationListLimit, type ConversationIndex } from './conversation-index.ts';
import type { OpenedEngine } from './durable/contract.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** How many of the newest chats without a map are read, and how long the map list waits for the look. */
const looksAt = 5;
const withinMs = 1_000;

/** `peek`, never `snapshot`: a look at a chat the learner is not in must not start its unfinished reply again. */
export type OpenGoalSource = { index: Pick<ConversationIndex, 'list'>; peek: OpenedEngine['peek'] };

/** The learner's newest chat on a goal from their page whose written question has not come yet, or still waits for its answer.
 * It has no map the learner kept (keep-route.ts), so Home has no other way back to it. Worked out from what is stored; nothing is
 * written. `onScreen` is the conversation the page shows: other chats are read only when it is blank, which is Home.
 * Every read holds one of the few shared database connections (postgres-pool.ts) and cannot be cancelled, so they go one at
 * a time, and none starts once `late` has aborted. */
export async function openGoal(source: OpenGoalSource, maps: Pick<SkillMapStore, 'linkModes' | 'drawnMaps' | 'latestMap'>, owners: readonly string[], onScreen: string,
	late?: AbortSignal): Promise<OpenGoal | undefined> {
	const rows = await source.index.list(owners);
	if (rows.length === 0 || rows.some((row) => row.id === onScreen)) return undefined;
	const ids = rows.map((row) => row.id);
	late?.throwIfAborted();
	const visits = await maps.linkModes([onScreen, ...ids], owners);
	if (visits.has(onScreen)) return undefined;
	late?.throwIfAborted();
	const drawn = await maps.drawnMaps(ids, owners);
	late?.throwIfAborted();
	// A full list may have left out an old chat that is on screen, so that chat's own record says whether it is blank.
	if (rows.length >= conversationListLimit && (await source.peek(onScreen)).submissions.length > 0) return undefined;
	const chats = rows.filter((row) => !visits.has(row.id) && !drawn.has(row.id)).slice(0, looksAt);
	/** Goals the learner answered in a newer chat and did not keep: an older chat on the same words is not one to finish. */
	const finished = new Set<string>();
	look: for (const row of chats) {
		late?.throwIfAborted();
		const state = await source.peek(row.id).catch(() => undefined);
		const goal = state && goalMessage(state)?.goal;
		if (!goal || finished.has(squeezed(goal))) continue;
		if (!beforeExplain(state) && !openFixedQuestion(state)) { finished.add(squeezed(goal)); continue; }
		// The same goal begun again since, in a chat that has its map, replaces this one: Home would name the goal twice, once as
		// not finished. The list is newest first. Its titles are cut, so they pick the maps to read and the whole goal decides.
		const since = rows.slice(0, rows.indexOf(row)).filter((each) => drawn.has(each.id) && each.title === row.title);
		for (const each of since) {
			late?.throwIfAborted();
			const again = (await maps.latestMap(each.id, owners))?.goal;
			if (again !== undefined && squeezed(again) === squeezed(goal)) continue look;
		}
		// Only the goal's words leave here: the line beside them is the grading key.
		return { id: row.id, goal, at: row.updatedAt };
	}
	return undefined;
}

/** The same look, which never delays or fails the map list: slow or failed, it finds nothing. When its time is up it also
 * starts no further read, so a slow database has at most one read left over from each load of Home. */
export async function openGoalSoon(source: OpenGoalSource, maps: Parameters<typeof openGoal>[1], owners: readonly string[], onScreen: string): Promise<OpenGoal | undefined> {
	const late = new AbortController();
	let timer: ReturnType<typeof setTimeout> | undefined;
	const timeUp = new Promise<undefined>((done) => { timer = setTimeout(() => { late.abort(); done(undefined); }, withinMs); });
	try { return await Promise.race([openGoal(source, maps, owners, onScreen, late.signal).catch(() => undefined), timeUp]); } finally { clearTimeout(timer); }
}
