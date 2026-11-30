import type { Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { mapView } from '../learning/skill-map-view.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** `GET <chat path>/:id/map`: the learner's map for one conversation, or `null` before the
 * first map is drawn. `off: true` says skill map judging is off, so the page stops asking.
 * The chat router's session check has already confirmed the conversation is this learner's. */
export function mountSkillMapRoute(app: Hono, store: SkillMapStore | undefined) {
	app.get('/:id/map', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ map: null, off: true });
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const map = owner ? await store.latestMap(id, [owner]) : undefined;
		if (!owner || !map) return c.json({ map: null });
		return c.json({ map: mapView(map, await store.checks(id, [owner])) });
	});
}
