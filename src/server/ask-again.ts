import { createHash, randomUUID } from 'node:crypto';
import type { Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { againChatName, againId, maxAgainLength, mayReturnOn, type WaitingQuestion } from '../learning/ask-again.ts';
import type { LabRecord } from '../learning/room-lab.ts';
import type { AskedAgain, Engine, Snapshot } from './durable/contract.ts';
import type { RoomLabStore } from './room-lab-store.ts';

/** The rows of `socratink_room_lab` that hold kept questions, one for each message, instead of a library room. */
const keptUnder = 'asked-again';
const rowOf = (conversationId: string, submissionId: string) => createHash('sha256').update(`${conversationId}/${submissionId}`).digest('hex').slice(0, 24);
/** Each time a question is kept it gets an id of its own, `<row>-<random>`. So one taken back and kept again is new, and a page left open on the old one can't answer it, undo it or stop it coming back. */
const newId = (row: string) => `${row}-${randomUUID().slice(0, 8)}`;
type Kept = NonNullable<LabRecord['kept']>;
const shown = ({ id, question, back }: Kept) => ({ id, question, back });
type LearnerIds = (owner: string) => Promise<readonly string[]>;

/** The kept questions of a learner whose chat has no answer yet, oldest first. The answer in that chat is the only record that one has returned. */
export async function waitingQuestions({ store, peek }: { store: RoomLabStore; peek: (conversationId: string) => Promise<Pick<Snapshot, 'submissions'>> }, owners: readonly string[]): Promise<WaitingQuestion[]> {
	const waiting: WaitingQuestion[] = [];
	for (const owner of owners) for (const { kept } of (await store.list(owner, keptUnder)).values()) {
		if (!kept) continue;
		let answered = false;
		for (const each of owners) answered ||= (await peek(`${each}:${againChatName(kept.id)}`)).submissions.some(({ outcome }) => outcome === 'completed');
		if (!answered) waiting.push(kept);
	}
	return waiting.sort((a, b) => a.at.localeCompare(b.at));
}

/** The question a chat brings back, and the message it was kept from, while its learner still keeps it. */
export async function askedAgain(store: Pick<RoomLabStore, 'read'>, conversationId: string, learnerIds: LearnerIds): Promise<AskedAgain | undefined> {
	const id = againId(conversationId);
	const owner = userIdFromConversationId(conversationId);
	if (!id || !owner) return undefined;
	const row = id.split('-')[0]!;
	for (const each of new Set([owner, ...await learnerIds(owner)])) {
		const { kept } = (await store.read(each, keptUnder, row)).record;
		if (kept?.id === id) return { question: kept.question, from: { conversationId: kept.conversationId, submissionId: kept.submissionId } };
	}
	return undefined;
}

/** `/:id/again`: what the learner kept from one chat. GET lists it by message, PUT keeps the question of a message as they edited it, DELETE is Undo.
 * A question that is kept stays as it is until it is undone, so no other tab can change its words or start its days over.
 * The chat router has already checked that the chat is this learner's. */
export function mountAskAgainRoute(app: Hono, { store, snapshot, now = () => new Date() }: { store: RoomLabStore; snapshot: Engine['snapshot']; now?: () => Date }) {
	const path = '/:id/again';
	app.get(path, async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const rows = await store.list(userIdFromConversationId(id)!, keptUnder);
		return c.json({ kept: Object.fromEntries([...rows.values()].flatMap(({ kept }) => kept?.conversationId === id ? [[kept.submissionId, shown(kept)]] : [])) });
	});
	app.on(['PUT', 'DELETE'], path, async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id)!;
		const body = await c.req.json().catch(() => undefined) as { submissionId?: unknown; question?: unknown; back?: unknown; id?: unknown } | undefined;
		const submissionId = body?.submissionId;
		const invalid = (message: string) => c.json({ error: { type: 'invalid', message } }, 400);
		if (typeof submissionId !== 'string') return invalid('Name one of your messages.');
		const row = rowOf(id, submissionId);
		const { record, version } = await store.read(owner, keptUnder, row);
		const kept: Kept | undefined = record.kept;
		const at = now();
		// Another tab wrote between the read and this: the learner is asked to look again.
		const changed = () => c.json({ error: { type: 'conflict', message: 'That changed in another tab. Try again.' } }, 409);
		if (c.req.method === 'DELETE') {
			// Only the one this page shows: an old tab does not undo what was kept since.
			if (kept && kept.id !== body?.id) return c.json({ kept: shown(kept) });
			if (kept && !await store.write(owner, keptUnder, row, { tries: [] }, version, at)) return changed();
			return c.json({ kept: null });
		}
		if (kept) return c.json({ kept: shown(kept) });
		// Its help would be traced to this chat, not to the room the first question came from, and that room would give credit for it.
		if (againId(id)) return invalid('A question asked here can\'t be kept.');
		const question = typeof body?.question === 'string' ? body.question.replace(/\s+/gu, ' ').trim() : '';
		if (!question || question.length > maxAgainLength) return invalid(`Write a question of up to ${maxAgainLength} characters.`);
		if (!mayReturnOn(body?.back, at.getTime())) return invalid('Name the day it comes back.');
		if (!(await snapshot(id)).submissions.some((entry) => entry.id === submissionId)) return invalid('Name one of your messages.');
		const next: Kept = { id: newId(row), conversationId: id, submissionId, question, at: at.toISOString(), back: body.back };
		if (!await store.write(owner, keptUnder, row, { tries: [], kept: next }, version, at)) return changed();
		return c.json({ kept: shown(next) });
	});
}
