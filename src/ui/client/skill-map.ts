import { appConfig } from '../../config/app.config.ts';
import type { JournalView } from '../../learning/journal-view.ts';
import type { MapListing, MapView } from '../../learning/skill-map-view.ts';

/** This conversation's skill map, null before one is drawn, or 'off' when the server does not
 * judge skill maps at all. Throws when it cannot be read. */
export async function fetchSkillMap(conversationId: string): Promise<MapView | null | 'off'> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map`,
		{ cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { map?: MapView | null; off?: boolean } | undefined : undefined;
	if (!body || body.map === undefined) throw new Error(`The map could not load (${response.status}).`);
	return body.off === true ? 'off' : body.map;
}

/** Starts the new conversation `conversationId` on the map of `from`, at `roomId`. Throws on failure. */
export async function linkSkillMap(conversationId: string, from: string, roomId: string): Promise<void> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map/link`, {
		method: 'POST', cache: 'no-store', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ from, roomId }),
	});
	if (!response.ok) throw new Error(`The room could not open (${response.status}).`);
}

/** Every map this learner owns, latest activity first. Throws when the list cannot be read. */
export async function fetchMapList(): Promise<MapListing[]> {
	const response = await fetch(appConfig.mapsPath, { cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { maps?: unknown } | undefined : undefined;
	if (!Array.isArray(body?.maps)) throw new Error(`Your maps could not load (${response.status}).`);
	return body.maps as MapListing[];
}

/** The learner's journal for the map this conversation works on, null before a map is drawn, or 'off'
 * when skill maps are off. Throws when it cannot be read. */
export async function fetchJournal(conversationId: string): Promise<JournalView | null | 'off'> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/journal`,
		{ cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { journal?: JournalView | null; off?: boolean } | undefined : undefined;
	if (!body || body.journal === undefined) throw new Error(`Your journal could not load (${response.status}).`);
	return body.off === true ? 'off' : body.journal;
}
