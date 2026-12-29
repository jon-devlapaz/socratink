import { appConfig } from '../../config/app.config.ts';
import { backOn } from '../../learning/ask-again.ts';

/** `id` is new each time a question is kept. `back`: the day it returns. */
export type Kept = { id: string; question: string; back: string };
/** No answer came to a Save, an Undo or a question let go: it may be stored all the same. */
export const cantTell = 'Couldn’t tell if that went through. Check your connection and try again.';
const path = (conversationId: string) => `${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/again`;

const reading = new Map<string, Promise<Record<string, Kept>>>();
/** The questions kept from a chat, by message. Throws when they could not be read. Every offer in a chat reads at once, so they share one request. */
export function fetchKept(conversationId: string): Promise<Record<string, Kept>> {
	const read = reading.get(conversationId) ?? readKept(conversationId).finally(() => reading.delete(conversationId));
	reading.set(conversationId, read);
	return read;
}
/** As `fetchKept`, but never shares a read that began earlier: what a write whose answer was lost needs. */
export async function readKept(conversationId: string): Promise<Record<string, Kept>> {
	const response = await fetch(path(conversationId), { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10_000) });
	if (!response.ok) throw new Error(`Your kept questions could not load (${response.status}).`);
	const { kept } = await response.json() as { kept?: Record<string, Kept> };
	if (!kept) throw new Error('Your kept questions could not be read.');
	return kept;
}

/** Keeps a message's question and gives what is kept. Throws when no answer came, and then it may be stored all the same. */
export const keepQuestion = (conversationId: string, submissionId: string, question: string) => write(conversationId, 'PUT', { submissionId, question, back: backOn(Date.now()) });
/** Takes back a message's question, whichever tab kept it: the words are the same. */
export const undoQuestion = (conversationId: string, submissionId: string) => write(conversationId, 'DELETE', { submissionId });
async function write(conversationId: string, method: 'PUT' | 'DELETE', body: object): Promise<Kept | undefined> {
	const response = await fetch(path(conversationId), { method, credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
	if (!response.ok) throw new Error('The question was not stored.');
	return (await response.json() as { kept?: Kept | null }).kept ?? undefined;
}
