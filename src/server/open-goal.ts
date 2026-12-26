import { beforeExplain, goalMessage, squeezed } from '../learning/page-room.ts';
import type { OpenGoal } from '../learning/skill-map-view.ts';
import { conversationListLimit, type ConversationIndex } from './conversation-index.ts';
import type { OpenedEngine } from './durable/contract.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** How many of the newest chats without a map are read, and how long the map list waits for the look. */
const looksAt = 5;
const withinMs = 1_000;

/** `peek`, never `snapshot`: a look at a chat the learner is not in must not start its unfinished reply again. */
export type OpenGoalSource = { index: Pick<ConversationIndex, 'list'>; peek: OpenedEngine['peek'] };

/** The learner's newest chat on a goal from their page whose written question has not come yet. Its map is written only with
 * that question (room-start.ts), so until then Home has no other way back to it. Worked out from what is stored; nothing is
 * written. `onScreen` is the conversation the page shows: other chats are read only when it is blank, which is Home. */
export async function openGoal(source: OpenGoalSource, maps: Pick<SkillMapStore, 'linkModes' | 'drawnMaps' | 'latestMap'>, owners: readonly string[], onScreen: string): Promise<OpenGoal | undefined> {
	const rows = await source.index.list(owners);
	if (rows.length === 0 || rows.some((row) => row.id === onScreen)) return undefined;
	const ids = rows.map((row) => row.id);
	const [visits, drawn] = await Promise.all([maps.linkModes([onScreen, ...ids], owners), maps.drawnMaps(ids, owners)]);
	if (visits.has(onScreen)) return undefined;
	// A full list may have left out an old chat that is on screen, so that chat's own record says whether it is blank.
	if (rows.length >= conversationListLimit && (await source.peek(onScreen)).submissions.length > 0) return undefined;
	const chats = rows.filter((row) => !visits.has(row.id) && !drawn.has(row.id)).slice(0, looksAt);
	const states = await Promise.all(chats.map((row) => source.peek(row.id).catch(() => undefined)));
	for (const [at, row] of chats.entries()) {
		const state = states[at];
		if (!state || !beforeExplain(state)) continue;
		const { goal } = goalMessage(state)!;
		// The same goal begun again since, in a chat that has its map, replaces this one: Home would name the goal twice, once as
		// not finished. The list is newest first. Its titles are cut, so they pick the maps to read and the whole goal decides.
		const since = rows.slice(0, rows.indexOf(row)).filter((each) => drawn.has(each.id) && each.title === row.title);
		const goals = await Promise.all(since.map(async (each) => (await maps.latestMap(each.id, owners))?.goal));
		if (goals.some((each) => each !== undefined && squeezed(each) === squeezed(goal))) continue;
		// Only the goal's words leave here: the line beside them is the grading key.
		return { id: row.id, goal, at: row.updatedAt };
	}
	return undefined;
}

/** The same look, which never delays or fails the map list: slow or failed, it finds nothing. */
export async function openGoalSoon(...look: Parameters<typeof openGoal>): Promise<OpenGoal | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((done) => { timer = setTimeout(() => done(undefined), withinMs); });
	try { return await Promise.race([openGoal(...look).catch(() => undefined), late]); } finally { clearTimeout(timer); }
}
