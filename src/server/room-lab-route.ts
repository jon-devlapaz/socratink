import type { Hono } from 'hono';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { doorResult, doorSet, gradeDoorAnswer, labRoom, noAttempt, teachReply, type Converse, type DoorAnswer, type Gap, type TeachTurn } from '../learning/room-lab.ts';
import type { Complete } from '../learning/skill-map-grader.ts';

/** `POST <chat path>/:id/room-lab`: the room lab's door and teach mode (src/learning/room-lab.ts). `:id` is
 * `<learner>:room-lab`; the chat router's session check has confirmed it is this learner's. It stores nothing:
 * the page keeps the learner's tries, and no map, check or north-star count changes. Key ideas stay here: the
 * page gets the questions, the marks and the gaps. */
export const roomLabConversation = (userId: string) => `${userId}:room-lab`;

const gradeWithinMs = 35_000;
const teachWithinMs = 55_000;
const maxTurns = 60;

type RoomLabOptions = {
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete; converse: Converse }>;
	gradeWithinMs?: number; teachWithinMs?: number;
};
type Body = { action?: unknown; map?: unknown; room?: unknown; tries?: unknown; index?: unknown; answer?: unknown; dontKnow?: unknown; tutor?: unknown;
	answers?: unknown; gaps?: unknown; turns?: unknown; worked?: unknown };

export function mountRoomLabRoute(app: Hono, options: RoomLabOptions) {
	app.post('/:id/room-lab', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as Body | undefined;
		if (!owner || id !== roomLabConversation(owner)) return invalid(c, 'Open the room from its own page.');
		const room = body && typeof body === 'object' ? labRoom(body.map, body.room) : undefined;
		const tries = typeof body?.tries === 'number' && Number.isInteger(body.tries) && body.tries >= 0 ? body.tries : undefined;
		if (!body || !room || tries === undefined) return invalid(c, 'Name a room.');
		if (body.tutor !== undefined && !isTutor(body.tutor)) return invalid(c, 'Unknown tutor.');
		const set = doorSet(room, tries);
		const within = async <T>(work: Promise<T>, ms: number): Promise<T | undefined> => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, ms, undefined); });
			// A failed or slow call is "unchecked": the page changes nothing and the learner sends again. The reason is logged, never the words.
			return Promise.race([work.catch((error: unknown) => { console.error(JSON.stringify({ event: 'socratink_room_lab_failed', action: body.action, reason: error instanceof Error ? error.message.slice(0, 300) : 'unknown' })); return undefined; }), late]).finally(() => clearTimeout(timer));
		};
		const model = () => options.modelFor(id, body.tutor as Tutor | undefined);

		if (body.action === 'open') {
			return c.json({ title: room.title, goal: room.goal, topic: room.topic, questions: set.map((check) => check.prompt) });
		}
		if (body.action === 'door') {
			const check = typeof body.index === 'number' ? set[body.index] : undefined;
			if (!check) return invalid(c, 'Answer one of the door questions.');
			if (body.dontKnow === true) return c.json({ grade: { ...noAttempt, ideas: check.keyIdeas.map(() => false) } });
			if (typeof body.answer !== 'string' || body.answer.trim() === '') return invalid(c, 'Write an answer.');
			const tooLong = learnerMessageLengthError(body.answer);
			if (tooLong) return invalid(c, tooLong);
			const answer = body.answer;
			const grade = await within((async () => gradeDoorAnswer((await model()).complete, check, answer))(), options.gradeWithinMs ?? gradeWithinMs);
			return c.json(grade ? { grade } : { unchecked: true });
		}
		if (body.action === 'verdict') {
			const answers = doorAnswers(body.answers, set.length);
			if (!answers) return invalid(c, 'Send every door answer.');
			const result = doorResult(set, answers.map((given, index) => ({ ...given, prompt: set[index]!.prompt })));
			return c.json(result);
		}
		if (body.action === 'teach') {
			const gaps = teachGaps(body.gaps);
			const turns = teachTurns(body.turns);
			const worked = Array.isArray(body.worked) ? body.worked.filter((index): index is number => Number.isInteger(index)) : [];
			if (!gaps || !turns) return invalid(c, 'Send the gaps and the session so far.');
			const reply = await within((async () => teachReply((await model()).converse, room, gaps, turns, worked))(), options.teachWithinMs ?? teachWithinMs);
			return c.json(reply ? { reply } : { unchecked: true });
		}
		return invalid(c, 'Unknown action.');
	});
}

const short = (value: unknown, max: number): value is string => typeof value === 'string' && value.length <= max;
/** One limit for a learner's answer on every action: what the door takes, the verdict and the tutor take. */
const learnerAnswer = (value: unknown): value is string => typeof value === 'string' && !learnerMessageLengthError(value);

function doorAnswers(value: unknown, count: number): Omit<DoorAnswer, 'prompt'>[] | undefined {
	if (!Array.isArray(value) || value.length !== count) return undefined;
	const answers = value.map((entry: { answer?: unknown; grade?: { ideas?: unknown; slip?: unknown } }) => {
		const ideas = entry?.grade?.ideas;
		return learnerAnswer(entry?.answer) && Array.isArray(ideas) && ideas.every((idea) => typeof idea === 'boolean') && short(entry.grade?.slip ?? '', 400)
			? { answer: entry.answer, grade: { ideas: ideas as boolean[], slip: (entry.grade?.slip ?? '') as string } } : undefined;
	});
	return answers.every((answer) => answer !== undefined) ? answers : undefined;
}

function teachGaps(value: unknown): Gap[] | undefined {
	if (!Array.isArray(value) || value.length === 0 || value.length > 12) return undefined;
	const ok = value.every((gap: Partial<Gap>) => short(gap?.prompt, 1000) && short(gap.idea, 400) && learnerAnswer(gap.answer) && short(gap.slip, 400));
	return ok ? value.map(({ prompt, idea, answer, slip }: Gap) => ({ prompt, idea, answer, slip })) : undefined;
}

function teachTurns(value: unknown): TeachTurn[] | undefined {
	if (!Array.isArray(value) || value.length > maxTurns) return undefined;
	const ok = value.every((turn: Partial<TeachTurn>) => (turn?.who === 'learner' || turn?.who === 'tutor') && short(turn.text, 6000));
	return ok ? value.map(({ who, text }: TeachTurn) => ({ who, text })) : undefined;
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
