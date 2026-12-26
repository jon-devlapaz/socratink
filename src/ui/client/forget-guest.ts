import { appConfig } from '../../config/app.config.ts';
import { namespacedConversationId } from '../../config/session.ts';
import { replaceGuestSession } from '../session.ts';
import { unwindBackSteps } from './back-steps.ts';
import { removeBrowserStorage, writeBrowserStorage } from './browser-storage.ts';
import { switchChatConversation } from './conversation.ts';
import { randomId } from './random-id.ts';
import { tray } from './tray.ts';

/** Written and taken away at once: only the event matters, which tells the other tabs whose work to forget. */
const forgottenKey = 'socratink-forgotten-guest';

/** Takes away what this browser and this tab keep under the guest's id: the open conversation, room marks and drafts all
 * name it, in their key or their value. Appearance, text size, sound and another learner's drafts do not, so they stay. */
function forgetHere(userId: string) {
	tray.leave();
	for (const storage of ['localStorage', 'sessionStorage'] as const) {
		try {
			const kept = window[storage];
			for (const key of Object.keys(kept)) if (key.includes(userId) || kept.getItem(key)?.includes(userId)) kept.removeItem(key);
		} catch {}
	}
	removeBrowserStorage(appConfig.homeCardStorageKey);
	removeBrowserStorage(appConfig.homeCardOpenStorageKey);
}

/** On a shared computer a guest can leave without their work (Settings). The session ends first, so a failure keeps
 * everything as it was on the page; then every open tab starts again on a new guest's Home. */
export async function forgetGuest(userId: string, onReady: () => void) {
	const next = await replaceGuestSession(userId);
	if (next) {
		forgetHere(userId);
		writeBrowserStorage(forgottenKey, userId);
		removeBrowserStorage(forgottenKey);
		if (switchChatConversation(namespacedConversationId(next, randomId()), onReady)) return;
	}
	unwindBackSteps(() => location.reload());
}

/** The tab that cleared the work also moves the others to the new conversation, which loads them again. */
export function watchForgottenGuest(userId: string) {
	window.addEventListener('storage', (event) => { if (event.key === forgottenKey && event.newValue === userId) forgetHere(userId); });
}
