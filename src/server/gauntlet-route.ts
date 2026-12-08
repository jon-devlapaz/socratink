import type { Hono } from 'hono';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome } from '../learning/curated-maps.ts';
import { gauntletTopics, gradeAgainst, gradeGauntletAnswer, isGauntletTopic, type Question } from '../learning/gauntlet-content.ts';
import { listeners } from '../learning/gauntlet.ts';
import { writeListener } from '../learning/gauntlet-writer.ts';
import type { Complete } from '../learning/skill-map-grader.ts';
import { mapView } from '../learning/skill-map-view.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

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
	/** The learner's maps, for a map room's gauntlet. Without it, only the hand-written topics work. */
	store?: SkillMapStore;
};

/** A map room's question as the page sends it back for grading: the listener the writer wrote (gauntlet-writer.ts).
 * The page could send anything, but the verdict only moves this learner's own browser-kept progress. */
function sentQuestion(value: unknown): { question: Question; misconception: string } | undefined {
	if (!value || typeof value !== 'object') return undefined;
	const { text, points, misconception } = value as { text?: unknown; points?: unknown; misconception?: unknown };
	const short = (field: unknown, max: number): field is string => typeof field === 'string' && field.trim() !== '' && field.length <= max;
	if (!short(text, 300) || !short(misconception, 160) || !Array.isArray(points) || points.length < 1 || points.length > 3
		|| !points.every((point) => short(point, 160))) return undefined;
	return { question: { text, points: points as string[] }, misconception };
}

/** Races a model call against the learner's wait. A failed, unreadable or slow call is undefined. */
async function within<T>(work: Promise<T | undefined>, ms: number): Promise<T | undefined> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, ms, undefined); });
	return Promise.race([work.catch(() => undefined), late]).finally(() => clearTimeout(timer));
}

export function mountGauntletRoute(app: Hono, options: GauntletOptions) {
	app.post('/:id/gauntlet', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { topic?: unknown; listener?: unknown; again?: unknown; answer?: unknown; tutor?: unknown;
			question?: unknown } | undefined;
		if (!owner || id !== gauntletConversation(owner)) return invalid(c, 'Open the gauntlet from its own page.');
		const topic = body?.topic === undefined ? 'opportunity-cost' : body.topic;
		const sent = body?.question === undefined ? undefined : sentQuestion(body.question);
		if (!body || typeof body !== 'object' || (body.question === undefined ? !isGauntletTopic(topic) : !sent) || typeof body.listener !== 'number'
			|| !listeners[body.listener] || typeof body.answer !== 'string' || body.answer.trim() === '') return invalid(c, 'Answer one listener.');
		if (body.tutor !== undefined && !isTutor(body.tutor)) return invalid(c, 'Unknown tutor.');
		const tooLong = learnerMessageLengthError(body.answer);
		if (tooLong) return invalid(c, tooLong);
		const { listener, answer } = body;
		const graded = (async () => {
			const { complete } = await options.modelFor(id, body.tutor as Tutor | undefined);
			return sent ? gradeAgainst(complete, sent.question, sent.misconception, answer)
				: gradeGauntletAnswer(complete, topic as keyof typeof gauntletTopics, listener, body.again === true, answer);
		})();
		// A failed, unreadable or slow grade is "unchecked": the page changes nothing and goes on.
		const grade = await within(graded, options.gradeWithinMs ?? gradeWithinMs);
		return c.json(grade ? { grade } : { unchecked: true });
	});

	/** `POST <chat path>/:id/gauntlet/listener`: writes one listener for a room of the map whose conversation is
	 * `:id` (this learner's; the chat router checked). Only after the room's 1-day check (skill-map-view.ts
	 * `laterDay`), so the gauntlet never adds practice before the check the dogfood counts. Stores nothing. */
	app.post('/:id/gauntlet/listener', async (c) => {
		c.header('Cache-Control', 'no-store');
		const { store } = options;
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as { room?: unknown; listener?: unknown; tutor?: unknown } | undefined;
		if (!body || typeof body.room !== 'string' || typeof body.listener !== 'number' || !listeners[body.listener]
			|| (body.tutor !== undefined && !isTutor(body.tutor))) return invalid(c, 'Ask for one listener of one room.');
		if (!store || !owner) return c.json({ error: { type: 'not_found', message: 'No such map.' } }, 404);
		const home = await store.mapHome(id, [owner]);
		const owners = mapOwners(owner, home);
		const map = await store.latestMap(home, owners);
		const room = map?.rooms.find((each) => each.id === body.room);
		if (!map || !room) return c.json({ error: { type: 'not_found', message: 'No such room.' } }, 404);
		if (!mapView(map, await store.mapChecks(home, owners)).rooms.find((each) => each.id === room.id)?.laterDay) {
			return c.json({ error: { type: 'not_yet', message: 'This room’s gauntlet opens after its first check on a later day.' } }, 403);
		}
		const library = curatedAtHome(home);
		const brief = { topic: library?.topic ?? map.goal, title: room.title, canDo: room.canDo, lesson: library?.lessons.get(room.id),
			keyIdeas: library?.checks.get(room.id)?.flatMap((check) => check.keyIdeas) };
		const written = await within((async () => {
			const { complete } = await options.modelFor(id, body.tutor as Tutor | undefined);
			return writeListener(complete, brief, body.listener as number);
		})(), options.gradeWithinMs ?? gradeWithinMs);
		return c.json(written ? { listener: written, version: map.version } : { unwritten: true });
	});
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
