import type { Hono } from 'hono';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { goalsConversation, isLearnerPage, type PageGoals } from '../config/chat-wire.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { goalsFrom } from '../learning/page-goals.ts';
import type { Complete } from '../learning/skill-map-grader.ts';
import { logGoals } from './logging.ts';
import { createRateLimiter } from './rate-limit.ts';

/** `POST <chat path>/:id/goals`: the goals a page the learner just added offers (page-goals.ts). `:id` is `<learner>:goals`;
 * the chat router's session check has confirmed it is this learner's. Nothing is stored: not the page, not the goals. */

/** The learner can write their own at any moment, so a slow reply is given up. */
const readWithinMs = 30_000;
/** Each call reads up to a whole page (chat-message.ts), and no guest turn is spent on it. */
const perLearner = { windowMs: 10 * 60_000, max: 15 };

type GoalsOptions = {
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete }>;
	readWithinMs?: number;
};

export function mountGoalsRoute(app: Hono, options: GoalsOptions) {
	const limiter = createRateLimiter(perLearner);
	app.post('/:id/goals', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { page?: unknown; tutor?: unknown } | undefined;
		const page = body?.page;
		if (!owner || id !== goalsConversation(owner) || !isLearnerPage(page) || (body?.tutor !== undefined && !isTutor(body.tutor))) {
			return c.json({ error: { type: 'invalid', message: 'Add a page first.' } }, 400);
		}
		if (!limiter.consume(owner).ok) return c.json({ error: { type: 'rate_limited', message: 'Too many pages at once.' } }, 429);
		const started = Date.now();
		let outcome: 'read' | 'none' | 'threw' | 'timeout' = 'timeout';
		const reading = (async () => {
			const { complete } = await options.modelFor(id, body?.tutor as Tutor | undefined);
			return goalsFrom(complete, page.text);
		})().then((goals) => { outcome = goals.length > 0 ? 'read' : 'none'; return goals; }, () => { outcome = 'threw'; return undefined; });
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, options.readWithinMs ?? readWithinMs, undefined); });
		const goals = await Promise.race([reading, late]).finally(() => clearTimeout(timer));
		logGoals(id, { outcome, goals: goals?.length ?? 0, pageLength: page.text.length, latencyMs: Date.now() - started });
		return c.json({ goals: goals ?? [] } satisfies PageGoals);
	});
}
