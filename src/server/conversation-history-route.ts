import type { Hono } from 'hono';
import { appConfig } from '../config/app.config.ts';
import { chatConversationIdFromPath } from '../config/session.ts';
import type { AuthDb } from './auth-db.ts';
import { admitSignedSession } from './chat-access.ts';
import type { ConversationSummary } from '../config/conversations.ts';
import { curatedAtHome } from '../learning/curated-maps.ts';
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
	skillMap?: Pick<SkillMapStore, 'linkModes'>;
}>;

/** A stored title is the learner's first message, which in a room is an answer. History shows a room visit by its
 * kind and a library map by its topic, so an earlier answer is never on screen before a check (Alpha 1, 2026-12-19). */
const visitTitles: Record<VisitMode, string> = { due: 'Check', practice: 'Practice', study: 'Study' };

async function neutralTitles(rows: ConversationSummary[], ownerIds: readonly string[], skillMap?: Pick<SkillMapStore, 'linkModes'>) {
	const modes = skillMap ? await skillMap.linkModes(rows.map((row) => row.id), ownerIds) : new Map<string, VisitMode | undefined>();
	return rows.map((row) => {
		const mode = modes.get(row.id);
		const title = mode ? visitTitles[mode] : modes.has(row.id) ? 'Room visit' : curatedAtHome(row.id)?.topic;
		return title ? { ...row, title } : row;
	});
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
