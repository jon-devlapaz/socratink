import type { Hono } from 'hono';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { gauntletTopics, gradeGauntletAnswer, isGauntletTopic } from '../learning/gauntlet-content.ts';
import type { Complete } from '../learning/skill-map-grader.ts';

/** `POST <chat path>/:id/gauntlet`: grades one gauntlet answer (src/learning/gauntlet.ts) against the key
 * points of the question asked. `:id` is `<learner>:gauntlet`; the chat router's session check has
 * confirmed it is this learner's. It stores nothing: the page keeps the learner's progress, and no map,
 * check or north-star count changes. Learner text goes only to the model this learner's tutor uses. */
export const gauntletConversation = (userId: string) => `${userId}:gauntlet`;

/** A learner waits on this, so a slow grade gives up before the model call's own 60 s limit. Dogfood on the
 * preview (2026-12-08) saw grades take up to 19.9 s, so 20 s would drop some real answers as unchecked. */
const gradeWithinMs = 35_000;

type GauntletOptions = {
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete }>;
	gradeWithinMs?: number;
};

export function mountGauntletRoute(app: Hono, options: GauntletOptions) {
	app.post('/:id/gauntlet', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { topic?: unknown; listener?: unknown; again?: unknown; answer?: unknown; tutor?: unknown } | undefined;
		if (!owner || id !== gauntletConversation(owner)) return invalid(c, 'Open the gauntlet from its own page.');
		const topic = body?.topic === undefined ? 'opportunity-cost' : body.topic;
		if (!body || typeof body !== 'object' || !isGauntletTopic(topic) || typeof body.listener !== 'number' || !gauntletTopics[topic].listeners[body.listener]
			|| typeof body.answer !== 'string' || body.answer.trim() === '') return invalid(c, 'Answer one listener.');
		if (body.tutor !== undefined && !isTutor(body.tutor)) return invalid(c, 'Unknown tutor.');
		const tooLong = learnerMessageLengthError(body.answer);
		if (tooLong) return invalid(c, tooLong);
		const { listener, answer } = body;
		const graded = (async () => {
			const { complete } = await options.modelFor(id, body.tutor as Tutor | undefined);
			return gradeGauntletAnswer(complete, topic, listener, body.again === true, answer);
		})();
		let timer: ReturnType<typeof setTimeout> | undefined;
		const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, options.gradeWithinMs ?? gradeWithinMs, undefined); });
		// A failed, unreadable or slow grade is "unchecked": the page changes nothing and goes on.
		const grade = await Promise.race([graded.catch(() => undefined), late]).finally(() => clearTimeout(timer));
		return c.json(grade ? { grade } : { unchecked: true });
	});
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
