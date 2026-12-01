import { appConfig } from '../../config/app.config.ts';
import type { MapView } from '../../learning/skill-map-view.ts';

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
