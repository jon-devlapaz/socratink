import { readSession } from '../session.ts';
import { tray } from './tray.ts';

let learner: string | undefined;
let latest = 0;

/** Asks who is here. What the last learner brought must not wait here for someone who signed in from another tab, nor
 * their words be kept as the last learner's, so for them the page starts again. A slow answer covers the tray until it
 * comes, and a failed one until a later check succeeds. Only the newest check counts. */
export async function checkTrayOwner() {
	if (!learner) return;
	const mine = ++latest;
	tray.ask();
	const slow = setTimeout(() => { if (mine === latest) tray.cover('checking'); }, 150);
	const now = await readSession();
	clearTimeout(slow);
	if (mine !== latest) return;
	if (now === undefined) tray.cover('failed');
	else if (now?.userId === learner || now?.aliases.includes(learner)) tray.cover(undefined);
	else {
		tray.leave();
		location.reload();
	}
}

export function watchTrayOwner(userId: string) {
	learner = userId;
	window.addEventListener('focus', () => void checkTrayOwner());
	window.addEventListener('pageshow', (event) => { if (event.persisted) void checkTrayOwner(); });
}
