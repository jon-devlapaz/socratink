import { appConfig } from '../../config/app.config.ts';

export type Kept = { question: string; at: string };
const path = (conversationId: string) => `${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/again`;

/** The questions kept from a chat, by message. Throws when they could not be read. */
export async function fetchKept(conversationId: string): Promise<Record<string, Kept>> {
	const response = await fetch(path(conversationId), { cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10_000) });
	if (!response.ok) throw new Error(`Your kept questions could not load (${response.status}).`);
	const { kept } = await response.json() as { kept?: Record<string, Kept> };
	if (!kept) throw new Error('Your kept questions could not be read.');
	return kept;
}

/** Keeps a message's question, or with none takes it back. Throws when it was not stored. */
export async function keepQuestion(conversationId: string, submissionId: string, question?: string): Promise<Kept | undefined> {
	const response = await fetch(path(conversationId), { method: question === undefined ? 'DELETE' : 'PUT', credentials: 'same-origin',
		headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ submissionId, question }), signal: AbortSignal.timeout(10_000) });
	if (!response.ok) throw new Error('The question was not stored.');
	return (await response.json() as { kept?: Kept | null }).kept ?? undefined;
}
