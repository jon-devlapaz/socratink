import { existsSync } from 'node:fs';
import { serveStatic } from '@hono/node-server/serve-static';
import { Hono } from 'hono';
import { resolveAuthConfig, resolveAuthStoreTarget } from './config/auth.ts';
import { appConfig } from './config/app.config.ts';
import { resolveSessionSecret } from './config/session.ts';
import { getAuthDb } from './server/auth-runtime.ts';
import { requireChatSession } from './server/chat-access.ts';
import { mountConversationHistory } from './server/conversation-history-route.ts';
import { createConversationIndex } from './server/conversation-index.ts';
import { guestTurnGateMiddleware } from './server/guest-turns.ts';
import { mountOAuthRoutes } from './server/oauth.ts';
import {
	chatRateLimitMax,
	chatRateLimitWindowMs,
	createRateLimiter,
} from './server/rate-limit.ts';
import { mountSessionRoutes } from './server/session.ts';
import { getTraceStore } from './server/trace-store.ts';
import { mountFeedbackRoute } from './server/feedback-route.ts';
import { reportFailure } from './server/logging.ts';
import { logPlacementRefusals } from './server/placement-route.ts';
import type { RoomLabStore } from './server/room-lab-store.ts';
import type { HelpSources } from './server/room-help.ts';
import { mountMapListRoute } from './server/skill-map-route.ts';
import type { WaitingQuestion } from './learning/ask-again.ts';
import type { OpenGoalSource } from './server/open-goal.ts';
import type { SkillMapStore } from './server/skill-map-store.ts';
import type { Inference } from './inference/index.ts';

const sessionSecret = resolveSessionSecret(process.env);
const authDb = getAuthDb();
const conversationIndex = createConversationIndex(resolveAuthStoreTarget(process.env));
/** The learner's chats that took a message since a time, for the reads that look for help (room-help.ts). */
export const recentChats: NonNullable<HelpSources['recentChats']> = (ownerIds, since) => conversationIndex.since(ownerIds, since);
const authConfig = resolveAuthConfig(process.env);
const chatRateLimiter = createRateLimiter({
	windowMs: chatRateLimitWindowMs,
	max: chatRateLimitMax,
});

/** The app always passes `skillMap` (src/app.ts); tests may leave it out, and then `/api/maps` answers 404.
 * The app always passes `mountLibrary` too; without it `/api/library` answers 404.
 * `roomLab` and `readChat` are the room help the grades read, so Home can warn before a check that help reaches.
 * With `peek`, the map list can also name a page goal left before its map; the app passes it only with page rooms on. */
export function createApp(chatRouter: Hono, inference: Pick<Inference, 'operatorStatus'> & Partial<Pick<Inference, 'tutorModels'>>, skillMap?: SkillMapStore,
	mountLibrary?: (app: Hono) => void, peek?: OpenGoalSource['peek'], roomLab?: RoomLabStore, readChat?: HelpSources['readChat'],
	/** The learner's kept questions that wait to come back, for Home. */
	waiting?: (ownerIds: readonly string[]) => Promise<WaitingQuestion[]>) {
	const app = new Hono();
	app.onError((_error, context) => {
		reportFailure('request_failed');
		return context.json({ error: { type: 'internal_error', message: 'Unable to complete this request.' } }, 500);
	});

	// API answers name the learner or carry their work, so no shared cache or browser store may keep one (#291).
	// A route that sets its own Cache-Control keeps it.
	app.use('/api/*', async (context, next) => {
		await next();
		if (!context.res.headers.has('Cache-Control')) context.res.headers.set('Cache-Control', 'private, no-store');
	});
	app.get('/healthz', (context) => {
		const status = inference.operatorStatus();
		return status.state === 'ready'
			? context.json({ status: 'ok', inference: status.route })
			: context.json({ status: 'unconfigured', inference: 'unconfigured' }, 503);
	});
	mountSessionRoutes(app, { secret: sessionSecret, authDb, tutorModels: () => inference.tutorModels?.(), library: mountLibrary !== undefined,
		invites: { recordInvite: (code, userId) => getTraceStore().recordInvite(code, userId) } });
	mountFeedbackRoute(app, { secret: sessionSecret, authDb });
	if (authConfig) {
		mountOAuthRoutes(app, {
			config: authConfig,
			secret: sessionSecret,
			authDb,
			onRekey: async () => {},
		});
	}
	// First, so a placement answer refused by any check below still leaves a log line.
	app.use(`${appConfig.chatAgentPath}/*`, logPlacementRefusals);
	app.use(
		`${appConfig.chatAgentPath}/*`,
		guestTurnGateMiddleware({ secret: sessionSecret, authDb }),
	);
	app.use(
		`${appConfig.chatAgentPath}/*`,
		requireChatSession({ secret: sessionSecret, rateLimiter: chatRateLimiter, authDb }),
	);
	mountConversationHistory(app, { secret: sessionSecret, rateLimiter: chatRateLimiter, authDb, index: conversationIndex, skillMap });
	mountMapListRoute(app, { secret: sessionSecret, rateLimiter: chatRateLimiter, authDb, store: skillMap, roomLab, chats: { readChat, recentChats }, waiting,
		goals: peek && { index: conversationIndex, peek } });
	mountLibrary?.(app);

	app.route(appConfig.chatAgentPath, chatRouter);
	app.all('/api/*', (context) =>
		context.json({ error: { type: 'not_found', message: 'API route not found.' } }, 404),
	);
	// Page aliases keep the query, as Vercel's redirects do (/gauntlet?topic=agent-loop).
	for (const [alias, page] of [['/login', '/login.html'], ['/gauntlet', '/gauntlet.html'], ['/room-lab', '/room-lab.html']] as const) {
		app.get(alias, (context) => context.redirect(page + new URL(context.req.url).search));
	}
	// Vercel serves the built UI from its CDN, and its function bundle has no
	// dist/client. Mounting there only logs a missing-root error on every cold start.
	if (existsSync('./dist/client')) {
		app.use('*', serveStatic({ root: './dist/client' }));
		app.get('*', serveStatic({ path: './dist/client/index.html' }));
	}

	return app;
}
