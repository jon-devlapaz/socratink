import type { Hono } from 'hono';
import { appConfig } from '../config/app.config.ts';
import { chatConversationIdFromPath } from '../config/session.ts';
import type { AuthDb } from './auth-db.ts';
import { admitSignedSession } from './chat-access.ts';
import type { ConversationSummary } from '../config/conversations.ts';
import { againId } from '../learning/ask-again.ts';
import { curatedAtHome, curatedForMap } from '../learning/curated-maps.ts';
import type { ConversationIndex } from './conversation-index.ts';
import { reportFailure } from './logging.ts';
import type { RateLimiter } from './rate-limit.ts';
import type { SkillMapStore, VisitMode } from './skill-map-store.ts';

type ConversationHistoryOptions = Readonly<{
	secret: string;
	rateLimiter: RateLimiter;
	authDb: AuthDb;
	index: ConversationIndex;
	/** The app always passes it. Absent (tests that only check the index), titles are the stored ones.
	 * A failing read fails History: stored titles may be answers. */
	skillMap?: HistoryMaps;
}>;

type HistoryMaps = Pick<SkillMapStore, 'linkModes' | 'drawnMaps' | 'latestMap' | 'mapName'>;

/** A stored title is the first of the learner's messages the index managed to record, which in a room or on a map can be
 * an answer. History shows a room visit by its kind and a map's own conversation by the map's name, so an earlier answer
 * is never on screen before a check (Alpha 1, 2026-12-19; Astra audit of PR 628 for typed topics). Wording: Experience Astra. */
const visitTitles: Record<VisitMode, string> = { due: 'Memory check', practice: 'Practice session', study: 'Study session' };

async function neutralTitles(rows: ConversationSummary[], ownerIds: readonly string[], maps?: HistoryMaps) {
	if (!maps) return rows;
	const ids = rows.map((row) => row.id);
	const [modes, drawn] = await Promise.all([maps.linkModes(ids, ownerIds), maps.drawnMaps(ids, ownerIds)]);
	return Promise.all(rows.map(async (row) => {
		// Its first message is the learner's answer to a question they kept (ask-again.ts).
		if (againId(row.id)) return { ...row, title: 'From memory' };
		const mode = modes.get(row.id);
		const title = mode ? visitTitles[mode] : modes.has(row.id) ? 'Room visit'
			: drawn.has(row.id) ? await mapName(maps, row.id, ownerIds) : curatedAtHome(row.id)?.topic;
		return title ? { ...row, title } : row;
	}));
}

/** The name the learner gave the map, else its library topic, else its goal: never words the learner wrote in it. */
async function mapName(maps: HistoryMaps, id: string, ownerIds: readonly string[]) {
	const [name, map] = await Promise.all([maps.mapName(id, ownerIds), maps.latestMap(id, ownerIds)]);
	return name?.title ?? curatedAtHome(id)?.topic ?? (map && (curatedForMap(map)?.topic ?? map.goal)) ?? 'Map';
}

export function mountConversationHistory(app: Hono, options: ConversationHistoryOptions) {
	app.use(`${appConfig.chatAgentPath}/*`, async (context, next) => {
		const message = context.req.method === 'POST' ? await context.req.json().catch(() => null) : null;
		await next();
		if (context.res.status !== 202 || typeof message?.body !== 'string') return;
		const conversationId = chatConversationIdFromPath(context.req.path);
		if (!conversationId) return;
		try {
			await options.index.recordAdmitted(conversationId, message.body);
		} catch {
			reportFailure('conversation_index_failed');
		}
	});

	app.get(appConfig.conversationsPath, async (context) => {
		const session = await admitSignedSession(context, options);
		if (session instanceof Response) return session;
		const owners = [session.userId, ...await options.authDb.findAliases(session.userId)];
		const rows = await options.index.list(owners);
		context.header('Cache-Control', 'no-store');
		return context.json({ conversations: await neutralTitles(rows, owners, options.skillMap) });
	});
}
