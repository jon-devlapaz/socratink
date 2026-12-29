import { randomInt } from 'node:crypto';
import { tmpdir } from 'node:os';
import type { Hono } from 'hono';
import { askShort, openIn, openToday, type ShortReply } from '../../evals/tutor/short-tutor.ts';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { curatedById, curatedLibrary, sittingChecks, type CuratedCheck } from '../learning/curated-maps.ts';
import type { LabRecord } from '../learning/room-lab.ts';
import { gradeAnswer } from '../learning/skill-map-grader.ts';
import { noAttempt, type Step } from '../learning/step.ts';
import type { ModelConfig } from './durable/contract.ts';
import type { RoomLabStore } from './room-lab-store.ts';
import { leavesOpen } from './room-start.ts';
import { completeWith } from './skill-map-judge.ts';

/** Jon's blind try of the short tutor (experiments/2026-12-29-short-tutor.md). This branch's preview only.
 * Step 1: after each message, a reply from each tutor, unnamed and shuffled, and the picked one goes on. Step 2: two rooms, one on each.
 * The page never gets a tutor's name before the end. */
type Tutor = 'today' | 'short';
type Mark = 'right' | 'half right' | 'not right';
/** `try`: they answered. `help`: they asked for something. `none`: they gave the question up. */
type Said = { text: string; kind: 'try' | 'help' | 'none'; mark?: Mark };
type Reply = { text: string; seeIt?: string; under: string; ms: number };
type Turn = Said & { q: number; tutor: Tutor; /** Step 1: the other reply, and whether it was a tie. */ other?: Reply; tie?: boolean; reply: Reply; /** The learner pressed See it, or read on past it in step 1. */ opened?: boolean };
type Room = { topic: string; room: string; tutor?: Tutor; turns: Turn[]; q: number; waiting?: { said: Said; order: [Tutor, Tutor]; replies: Record<Tutor, Reply> } };
type Guess = { first: string; keep: string; why: string };
type Try = { step: 1 | 2 | 3; rooms: Room[]; pair?: Room[]; /** Step 2: they left the first room. */ second?: boolean; guess?: Guess };

const empty: Try = { step: 1, rooms: [] };
const checksOf = ({ topic, room }: Pick<Room, 'topic' | 'room'>): readonly CuratedCheck[] => sittingChecks(curatedById(topic)?.checks.get(room) ?? []);
const titleOf = ({ topic, room }: Pick<Room, 'topic' | 'room'>) => curatedById(topic)!.map.rooms.find(({ id }) => id === room)!.title;
const done = (room: Room) => room.q >= checksOf(room).length;
const roomNow = (state: Try): Room | undefined => state.step === 1 ? state.rooms.at(-1) : state.pair?.[state.second ? 1 : 0];

/** Markdown marks would tell the two apart, so both are shown as plain text. */
export const plain = (text: string) => text.replace(/^```.*$/gmu, '').replace(/^#{1,6}\s+/gmu, '').replace(/^[ \t]*[*-][ \t]+/gmu, '• ').replace(/\*\*([^*\n]+)\*\*/gu, '$1')
	.replace(/(?<![\w*])\*(?!\s)([^*\n]+)(?<!\s)\*(?![\w*])/gu, '$1').replace(/`([^`\n]+)`/gu, '$1').replace(/\n{3,}/gu, '\n\n').trim();

/** The question a reply leaves on the screen: the same one, the next, or none left. */
function nextQuestion(room: Room, under: string): number {
	const at = checksOf(room).findIndex(({ prompt }) => prompt === under);
	return at < 0 ? checksOf(room).length : at;
}

const words = ({ text, seeIt }: Reply, opened = true) => [text, opened ? seeIt : undefined].filter(Boolean).join('\n\n');

/** The chat so far in the form the test's harness plays: today's tutor in the real engine, the short one in one call. */
function chatOf(room: Room, said: Said) {
	const checks = checksOf(room);
	const past = room.turns.map((turn, at) => ({ learner: turn.text, tutor: words(turn.reply, turn.opened), ...((room.turns[at + 1]?.q ?? room.q) === turn.q ? { hint: true as const } : {}) }));
	return { id: `try-${room.topic}`, topic: room.topic, room: room.room, moment: said.kind === 'help' ? 'help' as const : 'study' as const, past, say: said.text, ...(said.mark ? { mark: { result: said.mark } } : {}), checks };
}

async function replyOfToday(model: ModelConfig, room: Room, said: Said): Promise<Reply> {
	const today = await openToday(model, undefined, { root: tmpdir(), quick: true, fresh: true });
	try {
		const { reply, moment } = await today.ask(chatOf(room, said), 'try');
		// Both tutors must be answering the question that was on the screen.
		const open = openIn(moment.step).question;
		if (open !== checksOf(room)[room.q]!.prompt) throw new Error(`Today's tutor had another question open: ${open}`);
		return { text: reply.seeIt === undefined ? reply.text : reply.before ?? '', ...(reply.seeIt === undefined ? {} : { seeIt: reply.seeIt }), under: reply.under, ms: reply.ms };
	} finally { await today.close(); }
}

async function replyOfShort(model: ModelConfig, room: Room, said: Said): Promise<Reply> {
	const { checks, past, ...chat } = chatOf(room, said);
	const asked = (at: number) => ({ question: checks[at]!.prompt, keyIdeas: checks[at]!.keyIdeas });
	const open = asked(room.q);
	const next = checks[room.q + 1] ? { next: asked(room.q + 1) } : {};
	const roomTitle = titleOf(room);
	const step = (said.kind === 'help' ? { kind: 'room-help', roomTitle, open } : { kind: 'room-next', roomTitle, open, ...next }) satisfies Step;
	// Only an earlier try at this question uses up its second one, as in the app: a hint does not.
	const tried = room.turns.some((turn) => turn.q === room.q && turn.kind === 'try');
	const history = room.turns.map((turn, at) => ({ learner: turn.text, tutor: `${words(turn.reply, turn.opened)}\n\n${checks[room.turns[at + 1]?.q ?? room.q]?.prompt ?? ''}`.trim() }));
	const reply: ShortReply = await askShort(model, { ...chat, past: past.map(({ hint: _hint, ...entry }, at) => at === past.length - 1 && tried ? { ...entry, hint: true as const } : entry) },
		{ step, opened: checks[0]!.prompt, history });
	return { text: reply.text, under: reply.under, ms: reply.ms };
}

async function readAnswer(model: ModelConfig, room: Room, text: string): Promise<Said> {
	if (leavesOpen({ text })) return { text, kind: 'help' };
	if (noAttempt({ text })) return { text, kind: 'none' };
	const check = checksOf(room)[room.q]!;
	// guard-ok: help-left-out (the try stores no check and gives no credit: only right, half right or not right is read)
	const graded = await gradeAnswer(completeWith(model), { map: curatedById(room.topic)!.map, checks: [], reveals: [], question: check.prompt, answer: text, target: { roomId: room.room, keyIdeas: check.keyIdeas },
		submissionId: 'try', callId: 'try', turn: 0, at: new Date().toISOString() });
	if (!graded.ok) throw new Error(`The answer was not marked: ${graded.problems.join(' ')}`);
	if ('skipped' in graded) return { text, kind: 'help' };
	return { text, kind: 'try', mark: graded.check.result === 'correct' ? 'right' : graded.check.result === 'partial' ? 'half right' : 'not right' };
}

const nameOf = { today: "Today's tutor (Sonnet 5.5)", short: 'The short one (Opus 5.6)' } as const;

/** What the page may see. A name leaves the server only once the guess is in. */
function viewOf(state: Try) {
	const room = roomNow(state);
	const used = new Set([...state.rooms, ...state.pair ?? []].map((entry) => `${entry.topic}/${entry.room}`));
	const second = state.step === 2;
	return {
		step: state.step, roomsDone: state.rooms.filter(done).length, number: second ? state.pair!.indexOf(room!) + 1 : state.rooms.length,
		topics: curatedLibrary().map(({ id, topic }) => ({ id, topic, rooms: curatedById(id)!.map.rooms.filter((entry) => !used.has(`${id}/${entry.id}`)).map(({ id: roomId, title }) => ({ id: roomId, title })) })),
		...(room && state.step !== 3 ? { room: { title: titleOf(room), topic: curatedById(room.topic)!.topic, done: done(room), q: room.q, count: checksOf(room).length, question: checksOf(room)[room.q]?.prompt, ...(room.turns.length ? {} : { reading: curatedById(room.topic)!.readings.get(room.room) }),
			turns: room.turns.map((turn) => ({ learner: turn.text, tutor: plain(words(turn.reply, turn.opened)), question: checksOf(room)[turn.q]!.prompt, ...(second && turn.reply.seeIt && !turn.opened ? { seeIt: true } : {}) })),
			...(room.waiting ? { waiting: { said: room.waiting.said.text, replies: room.waiting.order.map((tutor) => plain(words(room.waiting!.replies[tutor]))) } } : {}) } } : {}),
		...(state.step === 3 ? { pair: state.pair!.map(titleOf) } : {}),
		...(state.guess ? { result: resultOf(state, state.guess) } : {}),
	};
}

function resultOf(state: Try, guess: Guess) {
	const turns = state.rooms.flatMap((room) => room.turns.map((turn) => ({ ...turn, title: titleOf(room) })));
	const picks = turns.filter(({ tie }) => !tie);
	return { guess, names: nameOf, today: picks.filter(({ tutor }) => tutor === 'today').length, short: picks.filter(({ tutor }) => tutor === 'short').length, same: turns.length - picks.length,
		pair: state.pair!.map((room) => ({ title: titleOf(room), tutor: nameOf[room.tutor!] })) };
}

type Options = { store: RoomLabStore; models: (id: string) => Promise<{ today: ModelConfig; short: ModelConfig; grader: ModelConfig }>; /** Every step 2 reply takes at least this long, so its speed names no tutor. */ leastMs?: number };
const at = ['tutor-try', 'v1'] as const;

/** `POST <chat path>/:id/tutor-try`. `:id` is `<learner>:tutor-try`. The chat router's session check has confirmed that it is this learner's. */
export function mountTutorTry(app: Hono, { store, models, leastMs = 7_000 }: Options) {
	app.post('/:id/tutor-try', async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id);
		const bad = (message: string) => c.json({ error: { type: 'invalid', message } }, 400);
		if (!owner || id !== `${owner}:tutor-try`) return bad('Open the try from its own page.');
		const body = await c.req.json().catch(() => ({})) as Record<string, unknown>;
		const { record, version } = await store.read(owner, ...at);
		const state = (record as unknown as { state?: Try }).state ?? empty;
		/** When another tab wrote first, nothing is kept and the page gets what the server holds. */
		const commit = async (next: Try) => await store.write(owner, ...at, { tries: [], state: next } as unknown as LabRecord, version) ? c.json(viewOf(next))
			: c.json(viewOf((((await store.read(owner, ...at)).record) as unknown as { state?: Try }).state ?? empty));
		const room = roomNow(state);
		const withRoom = (next: Room): Try => state.step === 1 ? { ...state, rooms: [...state.rooms.slice(0, -1), next] } : { ...state, pair: state.pair!.map((entry) => entry === room ? next : entry) };

		if (body.action === 'open') return c.json(viewOf(state));
		if (body.action === 'choose' && state.step === 1 && (!room || done(room))) {
			const picked = { topic: String(body.topic), room: String(body.room) };
			if (!checksOf(picked).length || state.rooms.some((entry) => entry.topic === picked.topic && entry.room === picked.room)) return bad('Pick a room from the list.');
			return commit({ ...state, rooms: [...state.rooms, { ...picked, turns: [], q: 0 }] });
		}
		if (body.action === 'step-two' && state.step === 1 && state.rooms.filter(done).length >= 2 && room && done(room)) {
			const free = curatedById(String(body.topic))?.map.rooms.filter((entry) => !state.rooms.some((used) => used.topic === body.topic && used.room === entry.id)) ?? [];
			if (free.length < 2) return bad('Pick a topic with two rooms left.');
			// Neighbours on one map are the nearest thing to equal rooms. Which comes first, and which tutor gets it, is chance.
			const start = randomInt(free.length - 1);
			const two = free.slice(start, start + 2);
			if (randomInt(2)) two.reverse();
			const first: Tutor = randomInt(2) ? 'today' : 'short';
			return commit({ ...state, step: 2, pair: two.map((entry, index) => ({ topic: String(body.topic), room: entry.id, turns: [], q: 0, tutor: index === 0 ? first : first === 'today' ? 'short' : 'today' })) });
		}
		if (body.action === 'say' && room && state.step !== 3 && !done(room) && !room.waiting) {
			const text = typeof body.text === 'string' ? body.text.trim() : '';
			if (!text) return bad('Write something first.');
			const tooLong = learnerMessageLengthError(text);
			if (tooLong) return bad(tooLong);
			if (body.turn !== room.turns.length) return c.json(viewOf(state));
			const started = Date.now();
			try {
				const use = await models(id);
				if (state.step === 1) {
					const today = (said: Said) => replyOfToday(use.today, room, said);
					const said = await readAnswer(use.grader, room, text);
					const [first, second] = await Promise.all([today(said), replyOfShort(use.short, room, said)]);
					return commit(withRoom({ ...room, waiting: { said, order: randomInt(2) ? ['today', 'short'] : ['short', 'today'], replies: { today: first, short: second } } }));
				}
				const said = await readAnswer(use.grader, room, text);
				const reply = await (room.tutor === 'today' ? replyOfToday(use.today, room, said) : replyOfShort(use.short, room, said));
				await new Promise((resolve) => setTimeout(resolve, Math.max(0, leastMs - (Date.now() - started))));
				// Until See it is pressed the question stays open, for another try.
				return commit(withRoom({ ...room, q: reply.seeIt === undefined ? nextQuestion(room, reply.under) : room.q, turns: [...room.turns, { ...said, q: room.q, tutor: room.tutor!, reply }] }));
			} catch (error) {
				console.error(JSON.stringify({ event: 'socratink_tutor_try_failed', step: state.step, reason: error instanceof Error ? error.message.slice(0, 300) : 'unknown' }));
				return c.json({ failed: true });
			}
		}
		if (body.action === 'see-it' && state.step === 2 && room) {
			const last = room.turns.at(-1);
			if (!last?.reply.seeIt || last.opened) return c.json(viewOf(state));
			return commit(withRoom({ ...room, q: nextQuestion(room, last.reply.under), turns: [...room.turns.slice(0, -1), { ...last, opened: true }] }));
		}
		if (body.action === 'pick' && state.step === 1 && room?.waiting) {
			const { said, order, replies } = room.waiting;
			const tie = body.which === 'same';
			if (!tie && body.which !== 0 && body.which !== 1) return bad('Pick one of the two.');
			const tutor: Tutor = order[tie ? randomInt(2) as 0 | 1 : body.which as 0 | 1];
			const { waiting: _waiting, ...rest } = room;
			return commit(withRoom({ ...rest, q: nextQuestion(room, replies[tutor].under), turns: [...room.turns, { ...said, q: room.q, tutor, opened: true, reply: replies[tutor], other: replies[tutor === 'today' ? 'short' : 'today'], ...(tie ? { tie } : {}) }] }));
		}
		if (body.action === 'next-room' && state.step === 2 && !state.second && done(room!)) return commit({ ...state, second: true });
		if (body.action === 'to-end' && state.step === 2 && state.pair!.every(done)) return commit({ ...state, step: 3 });
		if (body.action === 'guess' && state.step === 3 && !state.guess) {
			const { first, keep, why } = body;
			if (![first, keep].every((value) => value === 1 || value === 2 || value === 0)) return bad('Answer both questions first.');
			return commit({ ...state, guess: { first: String(first), keep: String(keep), why: typeof why === 'string' ? why.slice(0, 4_000) : '' } });
		}
		return c.json(viewOf(state));
	});
}
