import { appConfig } from '../../config/app.config.ts';
import type { ConversationOpening } from '../../server/room-start.ts';

/** Ends the wait for Home that index.html starts. */
export function showPlainHome() {
	delete document.documentElement.dataset.homeWaits;
}

/** The opening of a conversation begun at a curated room; `none` when it has none (or the library is off);
 * `failed` when the server did not answer. */
export async function fetchOpening(conversationId: string): Promise<ConversationOpening | 'none' | 'failed'> {
	try {
		const response = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}/opening`,
			{ cache: 'no-store', credentials: 'same-origin', signal: AbortSignal.timeout(10_000) });
		// 404: the library is off, so the route is not there.
		if (response.status === 404) return 'none';
		const body = response.ok ? await response.json() as { opening?: ConversationOpening | null } : undefined;
		if (body?.opening === null) return 'none';
		const opening = body?.opening;
		return opening && (opening.move === 'due' ? opening.roomTitle : opening.question) ? opening : 'failed';
	} catch {
		return 'failed';
	}
}
