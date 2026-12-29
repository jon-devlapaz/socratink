import type { Context, Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { unkept, type Check } from '../learning/skill-map.ts';
import { roomOver } from '../learning/step.ts';
import { changedElsewhere } from './ask-again.ts';
import type { Engine } from './durable/contract.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** Undo takes a room back until its first check is answered. After that it is work the learner did, and archiving hides it. */
export const mayUndo = (checks: readonly Check[]): boolean => !checks.some((check) => check.later !== undefined);

/** `/:id/map/keep`: PUT puts the goal of this chat, from the learner's own page, on their map, and DELETE takes it back. The map is the one
 * stored with the explain question (room-start.ts), with their real first answer, so a press sends no goal, question or key: it only says
 * yes. Each change is a new version of the map, so of two presses at once one is stored. DELETE names the press it takes back (`kept`), so a tab
 * left open never undoes a newer one. The chat router has already checked that the chat is this learner's. */
export function mountKeepRoute(app: Hono, store: SkillMapStore, { snapshot, now = () => new Date() }: { snapshot: Engine['snapshot']; now?: () => Date }) {
	const change = async (c: Context) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id')!;
		const owner = userIdFromConversationId(id);
		const map = owner && await store.latestMap(id, [owner]);
		if (!owner || !map || map.kept === undefined) return c.json({ error: { type: 'not_found', message: 'This chat has no goal to keep.' } }, 404);
		const changed = (message: string) => c.json({ error: { type: 'conflict', message } }, 409);
		const keep = c.req.method === 'PUT';
		if (keep !== unkept(map)) return c.json({ kept: map.kept });
		if (keep && !roomOver(await snapshot(id))) return changed('Answer the question first.');
		if (!keep) {
			const body = await c.req.json().catch(() => undefined) as { kept?: unknown } | undefined;
			if (body?.kept !== map.kept) return changed(changedElsewhere);
			if (!mayUndo(await store.mapChecks(id, [owner]))) return changed('You already answered its first check.');
		}
		const at = now();
		const next = { ...map, version: map.version + 1, kept: keep ? at.toISOString() : null };
		if (!await store.saveMap(id, next, at)) return changed(changedElsewhere);
		return c.json({ kept: next.kept });
	};
	app.put('/:id/map/keep', change);
	app.delete('/:id/map/keep', change);
}
