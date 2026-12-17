import type { Context, Hono } from 'hono';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { doorOpen, doorResult, doorSet, gradeDoorAnswer, labRoom, labView, noAttempt, sessionTurn, teachReply, type Converse, type LabRecord } from '../learning/room-lab.ts';
import { acceptedDay, serverDay } from '../learning/room-lab-day.ts';
import type { Complete } from '../learning/skill-map-grader.ts';
import type { RoomLabStore } from './room-lab-store.ts';

/** `POST <chat path>/:id/room-lab`: the room lab's door and teach mode (src/learning/room-lab.ts). `:id` is
 * `<learner>:room-lab`; the chat router's session check has confirmed it is this learner's. The server holds the
 * record (room-lab-store.ts): the page sends an answer or a message and gets back what to show. Marks, key ideas,
 * a pass, a miss and the day lock are never taken from the page. No map, check or north-star count changes. */
export const roomLabConversation = (userId: string) => `${userId}:room-lab`;

export function roomDay(c: Context): string {
	return serverDay(process.env.VERCEL === '1' ? c.req.header('x-vercel-ip-timezone') : undefined);
}

const gradeWithinMs = 35_000;
const teachWithinMs = 55_000;
const maxTurns = 60;

type RoomLabOptions = {
	store: RoomLabStore;
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete; converse: Converse }>;
	/** Previews only: the page may name any day (`?day=`), may start the room over, and guests may use the room. */
	standIn?: boolean;
	/** Whether this request comes from a signed-in learner. Outside a preview only they get the room: a guest's
	 * model calls here are not counted by the guest turn gate (guest-turns.ts). */
	registered?: (context: Context) => Promise<boolean>;
	gradeWithinMs?: number; teachWithinMs?: number;
};
type Body = { action?: unknown; map?: unknown; room?: unknown; day?: unknown; answer?: unknown; dontKnow?: unknown; text?: unknown; tutor?: unknown };

export function mountRoomLabRoute(app: Hono, options: RoomLabOptions) {
	const { store } = options;
	const standIn = options.standIn === true;
	app.post('/:id/room-lab', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const body = await c.req.json().catch(() => undefined) as Body | undefined;
		if (!owner || id !== roomLabConversation(owner)) return invalid(c, 'Open the room from its own page.');
		if (!standIn && !(await options.registered?.(c))) return c.json({ error: { type: 'sign_in', message: 'Sign in to use this room.' } }, 403);
		const room = body && typeof body === 'object' ? labRoom(body.map, body.room) : undefined;
		if (!body || !room) return invalid(c, 'Name a room.');
		const requested = acceptedDay(body.day, standIn);
		if (!requested) return invalid(c, 'Name the day.');
		const day = standIn ? requested : roomDay(c);
		if (body.tutor !== undefined && !isTutor(body.tutor)) return invalid(c, 'Unknown tutor.');
		const within = async <T>(work: Promise<T>, ms: number): Promise<T | undefined> => {
			let timer: ReturnType<typeof setTimeout> | undefined;
			const late = new Promise<undefined>((resolve) => { timer = setTimeout(resolve, ms, undefined); });
			// A failed or slow call is "unchecked": nothing is recorded and the learner sends again. The reason is logged, never the words.
			return Promise.race([work.catch((error: unknown) => { console.error(JSON.stringify({ event: 'socratink_room_lab_failed', action: body.action, reason: error instanceof Error ? error.message.slice(0, 300) : 'unknown' })); return undefined; }), late]).finally(() => clearTimeout(timer));
		};
		const model = () => options.modelFor(id, body.tutor as Tutor | undefined);
		const at = [owner, room.mapId, room.roomId] as const;
		const { record, version } = await store.read(...at);
		const view = (shown: LabRecord) => c.json({ ...labView(room, shown), today: day, standIn });
		/** Writes the record if no other request wrote first. Either way the page gets what the server now holds. */
		const commit = async (next: LabRecord, from = version) => view(await store.write(...at, next, from) ? next : (await store.read(...at)).record);
		const last = record.tries.at(-1);

		if (body.action === 'open') return view(record);
		if (body.action === 'reset') {
			if (!standIn) return invalid(c, 'This room cannot be started over.');
			await store.clear(...at);
			return view({ tries: [] });
		}
		if (body.action === 'step') {
			if (record.door || last?.passed || !doorOpen(record.tries, day)) return view(record);
			return commit({ ...record, door: [] });
		}
		if (body.action === 'door') {
			const set = doorSet(room, record.tries.length);
			const check = record.door && set[record.door.length];
			if (!record.door || !check) return view(record);
			let given: NonNullable<LabRecord['door']>[number];
			if (body.dontKnow === true) given = { answer: '', grade: { ...noAttempt, ideas: check.keyIdeas.map(() => false) } };
			else {
				if (typeof body.answer !== 'string' || body.answer.trim() === '') return invalid(c, 'Write an answer.');
				const tooLong = learnerMessageLengthError(body.answer);
				if (tooLong) return invalid(c, tooLong);
				const answer = body.answer;
				const grade = await within((async () => gradeDoorAnswer((await model()).complete, check, answer))(), options.gradeWithinMs ?? gradeWithinMs);
				if (!grade) return c.json({ unchecked: true });
				given = { answer, grade };
			}
			const answers = [...record.door, given];
			if (answers.length < set.length) return commit({ ...record, door: answers });
			// The last answer ends the try: the verdict is recorded with it, on the day it was handed in.
			const result = doorResult(set, answers.map((entry, index) => ({ ...entry, prompt: set[index]!.prompt })));
			return commit({ tries: [...record.tries, { day, ...result }], ...(result.passed ? (record.teach ? { teach: record.teach } : {}) : { teach: { turns: [], worked: [] } }) });
		}
		if (body.action === 'teach') {
			if (!last || last.passed || !record.teach) return view(record);
			let teach = record.teach;
			let from = version;
			if (body.text !== undefined) {
				if (typeof body.text !== 'string' || body.text.trim() === '') return invalid(c, 'Write a reply.');
				const tooLong = learnerMessageLengthError(body.text);
				if (tooLong) return invalid(c, tooLong);
				// The learner's message is kept before the tutor is called. Sent again after a failed reply, it is not added twice.
				if (teach.turns.at(-1)?.who !== 'learner') {
					if (teach.turns.length + 2 > maxTurns) return invalid(c, 'This session is full for today.');
					teach = { ...teach, turns: [...teach.turns, { who: 'learner', text: body.text }] };
					if (!await store.write(...at, { ...record, teach }, from)) return view((await store.read(...at)).record);
					from += 1;
				}
			} else if (teach.turns.at(-1)?.who === 'tutor') return view(record);
			const session = teach;
			const reply = await within((async () => teachReply((await model()).converse, room, last.gaps, session.turns.map(sessionTurn), session.worked))(), options.teachWithinMs ?? teachWithinMs);
			if (!reply) return c.json({ unchecked: true });
			return commit({ ...record, teach: { turns: [...session.turns, { who: 'tutor', text: reply.text, cards: reply.cards }], worked: reply.worked } }, from);
		}
		return invalid(c, 'Unknown action.');
	});
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
