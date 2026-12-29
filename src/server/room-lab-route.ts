import type { Context, Hono } from 'hono';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { isTutor, type Tutor } from '../config/chat-model.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { doorOpen, doorResult, doorSet, gradeDoorAnswer, labRoom, labView, noAttempt, sessionTurn, teachReply, type Converse, type LabRecord } from '../learning/room-lab.ts';
import { acceptedDay, serverDay } from '../learning/room-lab-day.ts';
import { doorMap, doorHelp, saveDoorChecks, withDoorHelp } from './door-checks.ts';
import { roomHelp, type HelpSources } from './room-help.ts';
import type { SkillMapStore } from './skill-map-store.ts';
import { copiesQuestion, saysDontKnow, type Complete } from '../learning/skill-map-grader.ts';
import type { RoomLabStore } from './room-lab-store.ts';

/** `POST <chat path>/:id/room-lab`: the room lab's door and teach mode (src/learning/room-lab.ts). `:id` is
 * `<learner>:room-lab`; the chat router's session check has confirmed it is this learner's. The server holds the
 * record (room-lab-store.ts): the page sends an answer or a message and gets back what to show. Marks, key ideas,
 * a pass, a miss and the day lock are never taken from the page. */
export const roomLabConversation = (userId: string) => `${userId}:room-lab`;

export function roomDay(c: Context): string {
	return serverDay(process.env.VERCEL === '1' ? c.req.header('x-vercel-ip-timezone') : undefined);
}

const gradeWithinMs = 35_000;
const teachWithinMs = 55_000;
const maxTurns = 60;

type RoomLabOptions = {
	store: RoomLabStore;
	maps?: SkillMapStore;
	aliasesOf?: (owner: string) => Promise<string[]>;
	/** The learner's chats, where help for this room may have been given too (room-help.ts). */
	chats?: Pick<HelpSources, 'readChat' | 'recentChats'>;
	modelFor: (conversationId: string, tutor?: Tutor) => Promise<{ complete: Complete; converse: Converse; model: string }>;
	/** Previews only: the page may name any day (`?day=`), may start the room over, and guests may use the room. */
	standIn?: boolean;
	/** Whether this request comes from a signed-in learner. Outside a preview only they get the room: a guest's
	 * model calls here are not counted by the guest turn gate (guest-turns.ts). */
	registered?: (context: Context) => Promise<boolean>;
	gradeWithinMs?: number; teachWithinMs?: number;
};
type Body = { action?: unknown; from?: unknown; attempt?: unknown; question?: unknown; map?: unknown; room?: unknown; day?: unknown; answer?: unknown; dontKnow?: unknown; text?: unknown; id?: unknown; tutor?: unknown };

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
		/** Whether the door's tutor or one of the learner's chats had helped with this room by then. Unsure counts as helped. */
		const helpedBy = async (sent: Date) => {
			if (standIn || !options.maps || !options.chats) return doorHelp(record, sent).length > 0;
			const read = async () => (await roomHelp({ store: options.maps!, conversationId: id, roomLab: store, ...options.chats, learnerIds: [owner, ...await options.aliasesOf?.(owner) ?? []] },
				{ map: room.curated.map, home: target?.home ?? curatedHomeId(owner, room.mapId), roomId: room.roomId }, sent, () => false)).length > 0;
			return read().catch(read).catch(() => true);
		};
		// Pin the selected map when the try starts. A preview never reads or writes the ledger.
		const targetFor = (saved: LabRecord) => !standIn && options.maps && (!saved.door || saved.home)
			? doorMap(options.maps, owner, room, saved.door ? saved.home : body.from, options.aliasesOf) : undefined;
		const target = await targetFor(record);
		// The map this tab returns to can differ from the one pinned when the paper started.
		const returnHome = body.from ?? curatedHomeId(owner, room.mapId);
		const view = (shown: LabRecord, alreadyAnswered = false) => {
			const passed = shown.tries.at(-1)?.passed;
			const verdict = !shown.door && (passed || !doorOpen(shown.tries, day));
			return c.json({ ...labView(room, shown), today: day, standIn, counts: !!target && (!verdict || shown.home === returnHome),
				...(alreadyAnswered && { alreadyAnswered }),
				...(passed && shown.home && target && shown.home !== returnHome && { passedElsewhere: true }) });
		};
		// Keep the winning paper until its checks are durable. A retry after an interrupted write
		// finishes that paper, not the answers or date on the retry request.
		const finish = async (paper: LabRecord, from: number, alreadyAnswered = false) => {
			const set = doorSet(room, paper.tries.length);
			const result = doorResult(set, paper.door!.map((entry, index) => ({ ...entry, prompt: set[index]!.prompt })));
			const selected = paper.home === target?.home ? target : await targetFor(paper);
			if (selected) await saveDoorChecks(selected, room.roomId, paper);
			const next = { tries: [...paper.tries, { day: paper.handedIn!.day, ...result }], home: selected?.home, taughtAt: paper.taughtAt, ...(paper.talk ? { talk: paper.talk } : {}),
				teach: result.passed ? paper.teach : { turns: [], worked: [] } };
			// With a saved map the paper already won before this write. Otherwise this write decides the winner.
			const saved = await store.write(...at, next, from);
			return view(saved ? next : (await store.read(...at)).record, alreadyAnswered || (!saved && !paper.home));
		};
		const current = async () => {
			const saved = await store.read(...at);
			const lostAnswer = body.action === 'door';
			return saved.record.handedIn ? finish(saved.record, saved.version, lostAnswer) : view(saved.record, lostAnswer);
		};
		if (record.handedIn) return finish(record, version, body.action === 'door');
		/** Writes the record if no other request wrote first. Either way the page gets what the server now holds. */
		const commit = async (next: LabRecord, from = version) => await store.write(...at, next, from) ? view(next) : current();
		const last = record.tries.at(-1);

		if (body.action === 'open') return view(record);
		if (body.action === 'reset') {
			if (!standIn) return invalid(c, 'This room cannot be started over.');
			await store.clear(...at);
			return view({ tries: [] });
		}
		if (body.action === 'step') {
			if (record.door || last?.passed || !doorOpen(record.tries, day)) return view(record);
			return commit({ ...record, door: [], home: target?.home });
		}
		if (body.action === 'door') {
			const set = doorSet(room, record.tries.length);
			const check = record.door && set[record.door.length];
			if (!record.door || !check || (body.attempt !== undefined && body.attempt !== record.tries.length)
				|| (body.question !== undefined && body.question !== record.door.length)) return view(record, true);
			const submitted = new Date().toISOString();
			let given: NonNullable<LabRecord['door']>[number];
			const answer = body.dontKnow === true ? '' : body.answer;
			if (typeof answer !== 'string' || (!answer.trim() && body.dontKnow !== true)) return invalid(c, 'Write an answer.');
			const tooLong = learnerMessageLengthError(answer);
			if (tooLong) return invalid(c, tooLong);
			if (copiesQuestion(answer, check.prompt)) return invalid(c, 'That is the question. Answer in your own words.');
			if (!answer || saysDontKnow(answer)) given = { answer: '', grade: { ...noAttempt, ideas: check.keyIdeas.map(() => false) } };
			else {
				const graded = await within((async () => {
					const grader = await model();
					const grade = await gradeDoorAnswer(grader.complete, check, answer);
					return grade && { answer, grade, model: grader.model };
				})(), options.gradeWithinMs ?? gradeWithinMs);
				if (!graded) return c.json({ unchecked: true });
				given = graded;
			}
			if (await helpedBy(new Date(submitted))) given.afterTutor = true;
			const answers = [...record.door, given];
			if (answers.length < set.length) return commit({ ...record, door: answers });
			const paper = { ...record, door: answers, handedIn: { day, at: submitted } };
			if (!target) return finish(paper, version);
			return await store.write(...at, paper, version) ? finish(paper, version + 1) : current();
		}
		if (body.action === 'teach') {
			if (record.door || !last || last.passed || !record.teach) return view(record);
			// A tab left open since an earlier try: its words belong to that session, not to this one.
			if (body.attempt !== undefined && body.attempt !== record.tries.length) return view(record);
			let teach = record.teach;
			let from = version;
			if (body.text !== undefined) {
				if (typeof body.text !== 'string' || body.text.trim() === '') return invalid(c, 'Write a reply.');
				const tooLong = learnerMessageLengthError(body.text);
				if (tooLong) return invalid(c, tooLong);
				if (body.id !== undefined && (typeof body.id !== 'string' || !/^[\w-]{8,64}$/u.test(body.id))) return invalid(c, 'Name the message.');
				// The learner's message is kept before the tutor is called. Sent again after a failed or lost reply, it is not added twice.
				const waiting = teach.turns.at(-1)?.who === 'learner';
				if (body.id !== undefined && teach.turns.some(({ id }) => id === body.id)) {
					if (!waiting) return view(record);
				} else if (!waiting) {
					if (teach.turns.length + 2 > maxTurns) return invalid(c, 'This session is full for today.');
					teach = { ...teach, turns: [...teach.turns, { who: 'learner', text: body.text, ...(body.id !== undefined && { id: body.id }) }] };
					if (!await store.write(...at, { ...record, teach }, from)) return view((await store.read(...at)).record);
					from += 1;
				}
			} else if (teach.turns.at(-1)?.who === 'tutor') return view(record);
			const session = teach;
			const reply = await within((async () => teachReply((await model()).converse, room, last.gaps, session.turns.map(sessionTurn), session.worked))(), options.teachWithinMs ?? teachWithinMs);
			if (!reply) return c.json({ unchecked: true });
			return commit({ ...(standIn ? record : withDoorHelp(record, new Date())), teach: { turns: [...session.turns, { who: 'tutor', text: reply.text, cards: reply.cards }], worked: reply.worked } }, from);
		}
		return invalid(c, 'Unknown action.');
	});
}

function invalid(c: { json: (body: unknown, status: 400) => Response }, message: string) {
	return c.json({ error: { type: 'invalid', message } }, 400);
}
