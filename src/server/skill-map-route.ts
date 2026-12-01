import type { Hono } from 'hono';
import { appConfig } from '../config/app.config.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { mapView } from '../learning/skill-map-view.ts';
import type { AuthDb } from './auth-db.ts';
import { admitSignedSession } from './chat-access.ts';
import type { RateLimiter } from './rate-limit.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** `GET /api/maps`: every map the signed-in learner and their guest aliases own (saved maps,
 * slice A). The owner comes from the session only, as in History. 404 while skill maps are off. */
export function mountMapListRoute(app: Hono, options: { secret: string; rateLimiter: RateLimiter; authDb: AuthDb;
	store: SkillMapStore | undefined }) {
	app.get(appConfig.mapsPath, async (c) => {
		const { store } = options;
		if (!store) return c.json({ error: { type: 'not_found', message: 'API route not found.' } }, 404);
		const session = await admitSignedSession(c, options);
		if (session instanceof Response) return session;
		const aliases = await options.authDb.findAliases(session.userId);
		c.header('Cache-Control', 'no-store');
		return c.json({ maps: await store.listMaps([session.userId, ...aliases]) });
	});
}

/** `GET <chat path>/:id/map`: the learner's map for one conversation, or `null` before the
 * first map is drawn. `off: true` says skill map judging is off, so the page stops asking.
 * The chat router's session check has already confirmed the conversation is this learner's. */
export function mountSkillMapRoute(app: Hono, store: SkillMapStore | undefined) {
	app.get('/:id/map', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ map: null, off: true });
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const home = owner ? await store.mapHome(id, [owner]) : id;
		const map = owner ? await store.latestMap(home, [owner]) : undefined;
		if (!owner || !map) return c.json({ map: null });
		return c.json({ map: mapView(map, await store.mapChecks(home, [owner])) });
	});
	// Practice this room: start the new conversation `:id` on the map of conversation `from`, at a room.
	app.post('/:id/map/link', async (c) => {
		c.header('Cache-Control', 'no-store');
		if (!store) return c.json({ error: { type: 'off', message: 'Skill maps are off.' } }, 404);
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { from?: unknown; roomId?: unknown } | undefined;
		const from = typeof body?.from === 'string' ? body.from : undefined;
		const roomId = typeof body?.roomId === 'string' ? body.roomId : undefined;
		// The session check covered `:id`; the map's conversation must belong to the same learner.
		if (!owner || !from || !roomId || userIdFromConversationId(from) !== owner || from === id) {
			return c.json({ error: { type: 'invalid', message: 'Name a room on one of your maps.' } }, 400);
		}
		const home = await store.mapHome(from, [owner]);
		const map = await store.latestMap(home, [owner]);
		if (!map?.rooms.some((room) => room.id === roomId)) {
			return c.json({ error: { type: 'invalid', message: 'Name a room on one of your maps.' } }, 400);
		}
		// A conversation that has a map or a link of its own keeps it.
		if (await store.latestMap(id, [owner]) || !await store.linkMap(id, home, roomId)) {
			return c.json({ error: { type: 'conflict', message: 'This conversation already has a map.' } }, 409);
		}
		return c.json({ linked: true });
	});
}
