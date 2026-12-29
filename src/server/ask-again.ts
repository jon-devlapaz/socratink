import { createHash } from 'node:crypto';
import type { Hono } from 'hono';
import { userIdFromConversationId } from '../config/session.ts';
import { againChatName, againId, maxAgainLength, type WaitingQuestion } from '../learning/ask-again.ts';
import type { Engine, Snapshot } from './durable/contract.ts';
import type { RoomLabStore } from './room-lab-store.ts';

/** The rows of `socratink_room_lab` that hold kept questions, one for each message, instead of a library room. */
const keptUnder = 'asked-again';
const keptId = (conversationId: string, submissionId: string) => createHash('sha256').update(`${conversationId}/${submissionId}`).digest('hex').slice(0, 24);
type LearnerIds = (owner: string) => Promise<readonly string[]>;

/** The kept questions of a learner whose chat has no answer yet, oldest first. The answer in that chat is the only record that one has returned. */
export async function waitingQuestions({ store, peek }: { store: RoomLabStore; peek: (conversationId: string) => Promise<Pick<Snapshot, 'submissions'>> }, owners: readonly string[]): Promise<WaitingQuestion[]> {
	const waiting: WaitingQuestion[] = [];
	for (const owner of owners) for (const [id, { kept }] of await store.list(owner, keptUnder)) {
		if (!kept) continue;
		let answered = false;
		for (const each of owners) answered ||= (await peek(`${each}:${againChatName(id)}`)).submissions.some(({ outcome }) => outcome === 'completed');
		if (!answered) waiting.push({ id, question: kept.question, at: kept.at });
	}
	return waiting.sort((a, b) => a.at.localeCompare(b.at));
}

/** The question a chat brings back, when its learner kept it. */
export async function askedAgain(store: Pick<RoomLabStore, 'read'>, conversationId: string, learnerIds: LearnerIds): Promise<string | undefined> {
	const id = againId(conversationId);
	const owner = userIdFromConversationId(conversationId);
	if (!id || !owner) return undefined;
	for (const each of new Set([owner, ...await learnerIds(owner)])) {
		const { kept } = (await store.read(each, keptUnder, id)).record;
		if (kept) return kept.question;
	}
	return undefined;
}

/** `/:id/again`: what the learner kept from one chat. GET lists it by message, PUT keeps the question of a message as they edited it, DELETE is Undo.
 * The chat router has already checked that the chat is this learner's. */
export function mountAskAgainRoute(app: Hono, { store, snapshot, now = () => new Date() }: { store: RoomLabStore; snapshot: Engine['snapshot']; now?: () => Date }) {
	const path = '/:id/again';
	app.get(path, async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const rows = await store.list(userIdFromConversationId(id)!, keptUnder);
		return c.json({ kept: Object.fromEntries([...rows.values()].flatMap(({ kept }) => kept?.conversationId === id ? [[kept.submissionId, { question: kept.question, at: kept.at }]] : [])) });
	});
	app.on(['PUT', 'DELETE'], path, async (c) => {
		c.header('Cache-Control', 'no-store');
		const id = c.req.param('id');
		const owner = userIdFromConversationId(id)!;
		const body = await c.req.json().catch(() => undefined) as { submissionId?: unknown; question?: unknown } | undefined;
		const submissionId = body?.submissionId;
		if (typeof submissionId !== 'string') return c.json({ error: { type: 'invalid', message: 'Name one of your messages.' } }, 400);
		const row = keptId(id, submissionId);
		if (c.req.method === 'DELETE') {
			await store.clear(owner, keptUnder, row);
			return c.json({ kept: null });
		}
		const question = typeof body?.question === 'string' ? body.question.replace(/\s+/gu, ' ').trim() : '';
		if (!question || question.length > maxAgainLength) return c.json({ error: { type: 'invalid', message: `Write a question of up to ${maxAgainLength} characters.` } }, 400);
		if (!(await snapshot(id)).submissions.some((entry) => entry.id === submissionId)) return c.json({ error: { type: 'invalid', message: 'Name one of your messages.' } }, 400);
		const { version } = await store.read(owner, keptUnder, row);
		const at = now();
		if (!await store.write(owner, keptUnder, row, { tries: [], kept: { conversationId: id, submissionId, question, at: at.toISOString() } }, version, at)) {
			return c.json({ error: { type: 'conflict', message: 'That changed in another tab. Try again.' } }, 409);
		}
		return c.json({ kept: { question, at: at.toISOString() } });
	});
}
