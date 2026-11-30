import { appConfig } from '../../config/app.config.ts';
import type { MapView } from '../../learning/skill-map-view.ts';

/** This conversation's skill map, or null before one is drawn. Throws when it cannot be read. */
export async function fetchSkillMap(conversationId: string): Promise<MapView | null> {
	const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/map`,
		{ cache: 'no-store', credentials: 'same-origin' });
	const body = response.ok ? await response.json().catch(() => undefined) as { map?: MapView | null } | undefined : undefined;
	if (!body || body.map === undefined) throw new Error(`The map could not load (${response.status}).`);
	return body.map;
}
