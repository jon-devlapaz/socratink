import type { Hono } from 'hono';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { goalsConversation, isLearnerPage, maxGoalLineLength, type PageGoals } from '../config/chat-wire.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { goalLinesFrom } from '../learning/page-goals.ts';
import type { Complete } from '../learning/skill-map-grader.ts';
import { logGoals } from './logging.ts';
import { createRateLimiter } from './rate-limit.ts';

/** `POST <chat path>/:id/goals`: the goals a page the learner just added offers (page-goals.ts). `:id` is `<learner>:goals`;
 * the chat router's session check has confirmed it is this learner's. Nothing is stored: not the page, not the goals. */

/** The learner can write their own at any moment, so a slow reply is given up. */
const readWithinMs = 30_000;
/** Each call reads up to a whole page (chat-message.ts), and no guest turn is spent on it. */
const perLearner = { windowMs: 10 * 60_000, max: 15 };
/** Learners share these, since a guest is free to come back as someone new: so many at once, and so many in any hour, not each
 * hour, or twice as many could be read across its turn. All the limits hold for one server process. */
const atOnce = 4;
const everyone = { windowMs: 60 * 60_000, max: 60 };

type GoalsOptions = {
	modelFor: (conversationId: string, tutor: Tutor | undefined, signal: AbortSignal) => Promise<{ complete: Complete }>;
	readWithinMs?: number;
};

export function mountGoalsRoute(app: Hono, options: GoalsOptions) {
	const limiter = createRateLimiter(perLearner);
	/** When each of the last reads began, oldest first. */
	const lately: number[] = [];
	let running = 0;
	app.post('/:id/goals', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { page?: unknown; tutor?: unknown } | undefined;
		const page = body?.page;
		if (!owner || id !== goalsConversation(owner) || !isLearnerPage(page) || (body?.tutor !== undefined && !isTutor(body.tutor))) {
			return c.json({ error: { type: 'invalid', message: 'Add a page first.' } }, 400);
		}
		const started = Date.now();
		while ((lately[0] ?? started) <= started - everyone.windowMs) lately.shift();
		if (running >= atOnce || lately.length >= everyone.max || !limiter.consume(owner).ok) return c.json({ error: { type: 'rate_limited', message: 'Too many pages at once.' } }, 429);
		lately.push(started);
		let outcome: 'read' | 'none' | 'threw' | 'timeout' = 'timeout';
		// Past its time, or once the learner has gone, the model call itself is told to stop. The provider may still charge for what it had done.
		const stop = AbortSignal.any([AbortSignal.timeout(options.readWithinMs ?? readWithinMs), c.req.raw.signal]);
		const stopped = new Promise<undefined>((resolve) => { stop.addEventListener('abort', () => resolve(undefined), { once: true }); });
		running += 1;
		const reading = (async () => {
			const { complete } = await options.modelFor(id, body?.tutor as Tutor | undefined, stop);
			return goalLinesFrom(complete, page.text);
		})().then((found) => { outcome = found.length > 0 ? 'read' : 'none'; return found; },
			() => { if (!stop.aborted) outcome = 'threw'; return undefined; }).finally(() => { running -= 1; });
		const found = await Promise.race([reading, stopped]);
		logGoals(id, { outcome, goals: found?.length ?? 0, pageLength: page.text.length, latencyMs: Date.now() - started });
		if (!found) return c.json({ error: { type: 'unread', message: 'The page could not be read for goals.' } }, 503);
		const goals = found.map((each) => each.goal);
		const lines = found.map((each) => each.line.length <= maxGoalLineLength ? each.line : '');
		return c.json({ goals, lines } satisfies PageGoals);
	});
}
