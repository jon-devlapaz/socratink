import { appConfig } from '../../config/app.config.ts';
import { conversationBelongsToUser, namespacedConversationId } from '../../config/session.ts';
import { ChatApiError } from '../../config/chat-wire.ts';
import { endsRoom } from '../../learning/learner-text.ts';
import { returnsToday } from '../../learning/ask-again.ts';
import { readyToCheck } from '../../learning/skill-map-view.ts';
import type { SessionUser } from '../session.ts';
import { readBrowserStorage, writeBrowserStorage } from './browser-storage.ts';
import { hasStoredDraft, returnsFromSignIn } from './chat-draft.ts';
import { createStreamClient } from './conversation-stream.ts';
import { takeChosenLoad, unsettledSubmissionFromHistory } from './conversation.ts';
import { fetchOpening } from './discovery.ts';
import { randomId } from './random-id.ts';
import { fetchHomeMaps, fetchSkillMap } from './skill-map.ts';
import { workInAnotherTab } from './unsent-work.ts';

type HomeMaps = Awaited<ReturnType<typeof fetchHomeMaps>>;
/** The read of the learner's maps already under way, so nobody waits for it twice. Undefined when it failed. */
export type MapsAsked = { answer: Promise<HomeMaps | undefined> };

/** The chat comes back when the maps and that chat take longer than this to read. */
const decideWithinMs = 2_000;

/** A fresh load with a check due opens on Home, where the check leads, instead of on the chat left open. A question typed
 * in that chat is answered, and the reply counts as help for the check for 12 hours (noteRoomHelp), so the learner sees
 * the check first (browser walk, 2026-12-26). The chat stays in History and on its map; nothing is sent and the blank
 * conversation is not on the server until a first message.
 *
 * Call it as the page's script starts: the maps are asked for beside the session. The returned function decides once the
 * session has answered, and gives those maps, for the conversation they were read for, so Home does not ask again. */
export function homeFirst(): (user: SessionUser) => Promise<MapsAsked | undefined> {
	const chosen = takeChosenLoad();
	const id = readBrowserStorage(appConfig.chatConversationStorageKey).value;
	const maps = !chosen && id && opensPlainly() && !returnsFromSignIn() && !hasStoredDraft(id)
		? fetchHomeMaps(id).catch(() => undefined) : undefined;
	return async (user) => {
		if (!id || !maps || user.fresh || !user.library || !conversationBelongsToUser(id, user.userId, user.aliases)) return undefined;
		const leaves = maps.then((found) => found && !workInAnotherTab(user.userId) ? checkWaitsElsewhere(id, found) : false).catch(() => false);
		const goHome = await Promise.race([leaves, new Promise<false>((done) => { setTimeout(done, decideWithinMs, false); })]);
		// Another tab may have moved on while this one was reading.
		if (!goHome || readBrowserStorage(appConfig.chatConversationStorageKey).value !== id) return { answer: maps };
		// Other tabs keep their chat: only a switch the learner makes resets them.
		if (writeBrowserStorage(appConfig.chatConversationStorageKey, namespacedConversationId(user.userId, randomId()))) {
			delete document.documentElement.dataset.mapStrip;
			return undefined;
		}
		return { answer: maps };
	};
}

/** The app opened at its own address: no conversation, map or invite named there, and not by a link from another page.
 * A reload keeps the page's first referrer, so there it says nothing. */
function opensPlainly(): boolean {
	const { search, hash } = window.location;
	const { type } = (performance.getEntriesByType('navigation')[0] ?? {}) as Partial<PerformanceNavigationTiming>;
	return !search && !hash && (type === 'reload' || (type === 'navigate' && !document.referrer));
}

/** A check is due or a question the learner kept is back, the chat left open is not that check still waiting for its answer, and no reply runs there. */
async function checkWaitsElsewhere(id: string, { maps, waiting = [] }: HomeMaps): Promise<boolean> {
	const due = readyToCheck(maps);
	if (!due.length && !waiting.some(({ back }) => returnsToday(back, Date.now()))) return false;
	const [history, opening, map] = await Promise.all([
		createStreamClient({ url: `${appConfig.chatAgentPath}/${encodeURIComponent(id)}` }).history()
			.catch((error: unknown) => { if (error instanceof ChatApiError && error.status === 404) return undefined; throw error; }),
		fetchOpening(id), fetchSkillMap(id)]);
	if (history && unsettledSubmissionFromHistory(history)) return false;
	if (opening === 'failed') return false;
	// A question that came back is on screen, still waiting for its answer.
	if (opening !== 'none' && opening.move === 'again' && !history?.messages.length) return false;
	if (opening === 'none' || opening.move !== 'due') return true;
	const view = map && map !== 'off' ? map : undefined;
	const isDue = due.some((room) => room.mapId === view?.id && room.title === opening.roomTitle);
	// A graded answer, or the words that end a sitting: this chat's check is over, and the one due now is another.
	const over = Boolean(view?.lastAnswer) || history?.messages.some((message) => message.role === 'assistant'
		&& message.parts.some((part) => part.type === 'text' && endsRoom(part.text)));
	return !isDue || Boolean(over);
}
