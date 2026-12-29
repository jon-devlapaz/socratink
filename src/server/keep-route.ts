import type { Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { unkept } from '../learning/skill-map.ts';
import { roomOver } from '../learning/step.ts';
import type { Engine } from './durable/contract.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** `PUT /:id/map/keep` puts the goal of this chat, from the learner's own page, on their map. The map is the one stored with the explain
 * question (room-start.ts), with their real first answer, so a press sends no goal, question or key: it only says yes. It goes one way, so a
 * press sent twice, or one that comes late, changes nothing. A learner who changes their mind archives the map, as any other: a second way
 * back let a withdrawn check earn credit and an old press undo a newer choice (Astra's audit of PR 758). The chat router has already
 * checked that the chat is this learner's. */
export function mountKeepRoute(app: Hono, store: SkillMapStore, { snapshot, now = () => new Date() }: { snapshot: Engine['snapshot']; now?: () => Date }) {
	app.put('/:id/map/keep', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const map = owner && await store.latestMap(id, [owner]);
		if (!owner || !map || map.kept === undefined) return c.json({ error: { type: 'not_found', message: 'This chat has no goal to keep.' } }, 404);
		if (!unkept(map)) return c.json({ kept: map.kept });
		if (!roomOver(await snapshot(id))) return c.json({ error: { type: 'conflict', message: 'Answer the question first.' } }, 409);
		const at = now();
		await store.saveMap(id, { ...map, version: map.version + 1, kept: at.toISOString() }, at);
		// Another press may have been stored first: its day stands.
		return c.json({ kept: (await store.latestMap(id, [owner]))?.kept });
	});
}
