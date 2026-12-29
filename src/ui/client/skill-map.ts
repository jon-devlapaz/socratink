import type { WaitingQuestion } from '../../learning/ask-again.ts';
import { appConfig } from '../../config/app.config.ts';
import type { LibraryEntry } from '../../learning/curated-maps.ts';
import type { JournalView } from '../../learning/journal-view.ts';
import type { MapListing, MapView, OpenGoal } from '../../learning/skill-map-view.ts';

/** This conversation's skill map, null before one is drawn, or 'off' when the server does not
 * judge skill maps at all. `whole` asks for the map as itself, as Your maps and Home show it, not as one conversation's:
 * "here" is then the room its card names. Throws when it cannot be read. */
export const fetchSkillMap = async (conversationId: string, whole = false): Promise<MapView | null | 'off'> => (await readChatMap(conversationId, whole)).found;

/** The same read, with `unkept`: the chat works on a goal from the learner's own page that they have not put on their map (keep-route.ts). */
export async function readChatMap(conversationId: string, whole = false): Promise<{ found: MapView | null | 'off'; unkept: boolean }> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map${whole ? '?whole=1' : ''}`,
		{ cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { map?: MapView | null; off?: boolean; unkept?: boolean; lastAnswer?: MapView['lastAnswer'] } | undefined : undefined;
	if (!body || body.map === undefined) throw new Error(`The map could not load (${response.status}).`);
	if (body.off === true) return { found: 'off', unkept: false };
	return { found: body.map && body.lastAnswer ? { ...body.map, lastAnswer: body.lastAnswer } : body.map, unkept: body.unkept === true };
}

/** Puts the goal of this chat on the learner's map, or with `kept`, the press it names, takes it back. It throws when no answer came, and then
 * it may be stored all the same: read the map after it. */
export async function changeKept(conversationId: string, kept?: string): Promise<void> {
	await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map/keep`, { method: kept ? 'DELETE' : 'PUT', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(kept ? { kept } : {}), signal: AbortSignal.timeout(10_000) });
}

/** Starts the new conversation `conversationId` on the map of `from`, at `roomId`, keeping `use` (where the learner
 * will use the map) when they gave one. With `resume`, a conversation the learner left open in that room comes back
 * instead (`resume`), and `conversationId` stays unused. Every caller says which: a default once started each room again
 * from its first question (#565). `opening` says the room shows a written opening, so nothing
 * is written in the answer box. Throws on failure. */
export async function linkSkillMap(conversationId: string, from: string, roomId: string, use: string | undefined, resume: boolean): Promise<{ resume?: string; opening: boolean }> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map/link`, {
		method: 'POST', cache: 'no-store', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, roomId, ...(use ? { use } : {}), ...(resume ? { resume } : {}) }),
	});
	if (!response.ok) throw new Error(`The room could not open (${response.status}).`);
	const body = await response.json().catch(() => undefined) as { resume?: unknown; opening?: unknown } | undefined;
	const open = typeof body?.resume === 'string' ? body.resume : undefined;
	rememberMapStrip(open ?? conversationId, true);
	return { ...(open ? { resume: open } : {}), opening: body?.opening === true };
}

/** Keeps whether `conversationId` has a map, so the next load of it holds the map strip's room before the map
 * arrives (index.html sets `data-map-strip`; map-rail.css). Without it the strip pushed the conversation down
 * 47px on a phone (phone audit, 2026-12-12). No map gives the held room back at once. */
export function rememberMapStrip(conversationId: string, hasMap: boolean) {
	if (!hasMap) delete document.documentElement.dataset.mapStrip;
	try {
		if (hasMap) localStorage.setItem(appConfig.mapStripStorageKey, conversationId);
		else if (localStorage.getItem(appConfig.mapStripStorageKey) === conversationId) localStorage.removeItem(appConfig.mapStripStorageKey);
	} catch {}
}

/** Every map this learner owns, latest activity first. Throws when the list cannot be read. */
export const fetchMapList = async () => (await readMaps()).maps as MapListing[];

/** The same list for Home, with the page goal the learner left before its map, if there is one. The server looks for it only
 * when `onScreen`, the conversation the page shows, is blank: this page cannot tell before its history has loaded, and
 * waiting for that would hold Home back. */
export async function fetchHomeMaps(onScreen: string): Promise<{ maps: MapListing[]; open?: OpenGoal; waiting?: WaitingQuestion[] }> {
	const { maps, open, waiting } = await readMaps(`?open=${encodeURIComponent(onScreen)}`);
	const { id, goal, at } = (open ?? {}) as Partial<OpenGoal>;
	const whole = typeof id === 'string' && typeof goal === 'string' && typeof at === 'string';
	return { maps: maps as MapListing[], ...(whole && { open: { id, goal, at } }), ...(Array.isArray(waiting) && { waiting: waiting as WaitingQuestion[] }) };
}

async function readMaps(query = ''): Promise<{ maps: unknown[]; open?: unknown; waiting?: unknown }> {
	const response = await fetch(`${appConfig.mapsPath}${query}`, { cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { maps?: unknown; open?: unknown; waiting?: unknown } | undefined : undefined;
	if (!Array.isArray(body?.maps)) throw new Error(`Your maps could not load (${response.status}).`);
	return { maps: body.maps, open: body.open, waiting: body.waiting };
}

/** The learner's journal for the map this conversation works on, null before a map is drawn, or 'off'
 * when skill maps are off. Throws when it cannot be read. */
export async function fetchJournal(conversationId: string): Promise<JournalView | null | 'off'> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/journal`,
		{ cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { journal?: JournalView | null; off?: boolean } | undefined : undefined;
	if (!body || body.journal === undefined) throw new Error(`Your words could not load (${response.status}).`);
	return body.off === true ? 'off' : body.journal;
}

/** Renames (`title`, '' for the map's own title) or archives one of the learner's maps. Throws on failure. */
export async function updateMap(id: string, change: { title?: string; archived?: boolean }): Promise<void> {
	const response = await fetch(`${appConfig.mapsPath}/${encodeURIComponent(id)}`, {
		method: 'PATCH', cache: 'no-store', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
	});
	if (!response.ok) throw new Error(`The map could not change (${response.status}).`);
}

/** The library's maps for "Add from library", or none when the library is off or cannot be read. */
export async function readLibrary(): Promise<LibraryEntry[]> {
	const response = await fetch(appConfig.libraryPath, { credentials: 'same-origin' }).catch(() => undefined);
	const body = response?.ok ? await response.json().catch(() => undefined) as { library?: unknown } | undefined : undefined;
	return Array.isArray(body?.library) ? body.library as LibraryEntry[] : [];
}
