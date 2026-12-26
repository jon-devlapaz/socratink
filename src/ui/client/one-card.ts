import { appConfig } from '../../config/app.config.ts';
import { ChatApiError, ChatTurnError } from '../../config/chat-wire.ts';
import type { OneCard } from '../../learning/one-card.ts';
import { tutorField } from '../tutor-pick.ts';
import { createStreamClient } from './conversation-stream.ts';

/** What the card page asks of the server (one-card-route.ts). Every read is the stored cards, so the page shows only what is kept. */
const cardsUrl = (userId: string) => `${appConfig.chatAgentPath}/${encodeURIComponent(`${userId}:one-card`)}/one-card`;

async function cards(userId: string, method: 'GET' | 'POST'): Promise<OneCard[]> {
	const response = await fetch(cardsUrl(userId), { method, cache: 'no-store' });
	if (!response.ok) throw new ChatApiError(response.status, await response.json().catch(() => undefined));
	return (await response.json() as { cards: OneCard[] }).cards;
}

export const readCards = (userId: string) => cards(userId, 'GET');
/** The card the learner has not finished, or a new one. */
export const openCard = (userId: string) => cards(userId, 'POST');

const chatOf = (card: OneCard) => createStreamClient({ url: `${appConfig.chatAgentPath}/${encodeURIComponent(card.id)}` });

/** Sends the learner's words, or a press, to the card's conversation. The first message names the question it answers, so the
 * server refuses words written to another one. */
export async function sendToCard(card: OneCard, body: string): Promise<void> {
	const first = card.turns.length === 0 && card.unsent === undefined;
	await chatOf(card).send({ message: { kind: 'user', body, ...(first ? { shown: card.question } : {}), ...tutorField() } });
}

const replyWaitMs = 90_000;

/** Waits for the reply on its way. True once it settled, finished or not; false when it takes too long or cannot be followed. */
export async function replySettled(card: OneCard): Promise<boolean> {
	if (!card.pending) return true;
	try {
		await chatOf(card).read(card.pending, { signal: AbortSignal.timeout(replyWaitMs) });
		return true;
	} catch (error) {
		return error instanceof ChatTurnError;
	}
}

/** Whether the server refused because a guest has used their turns. */
export function needsSignIn(error: unknown): boolean {
	const type = error instanceof ChatApiError ? (error.body as { error?: { type?: unknown } } | undefined)?.error?.type : undefined;
	return type === 'guest_turn_limit' || type === 'guest_card_only';
}
