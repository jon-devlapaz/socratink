import { appConfig } from '../../config/app.config.ts';
import type { LibraryEntry } from '../../learning/curated-maps.ts';
import type { PlacementMark } from '../../learning/placement-view.ts';
import type { ConversationOpening } from '../../server/room-start.ts';
import { removeBrowserStorage, writeBrowserStorage } from './browser-storage.ts';
import { tutorField } from '../tutor-pick.ts';

/** Home waits this long for the library, then shows as it is without one. */
const libraryWithinMs = 3_000;

/** The server's answer for the library: its curated maps (none when it is off or cannot be read), or undefined
 * when no answer came in time. The library is the same for every learner, so the page asks as its script starts,
 * beside the session (main.tsx); the answer can be read again. */
export async function askForLibrary(withinMs = libraryWithinMs): Promise<LibraryEntry[] | undefined> {
	const response = await fetch(appConfig.libraryPath, { credentials: 'same-origin', signal: AbortSignal.timeout(withinMs) }).catch(() => undefined);
	if (!response) return undefined;
	const body = response.ok ? await response.json().catch(() => undefined) as { library?: unknown } | undefined : undefined;
	return Array.isArray(body?.library) ? body.library as LibraryEntry[] : [];
}

/** The curated maps Home lists, or none when the library is off, slow or cannot be read: Home then stays
 * as it is without one. The answer is remembered, so the next visit does not flash the plain Home. */
export async function fetchLibrary(asked: Promise<LibraryEntry[] | undefined> = askForLibrary()): Promise<LibraryEntry[]> {
	const library = await asked;
	// No answer in time says nothing about the library: only a real answer changes what is remembered.
	if (library) writeBrowserStorage(appConfig.libraryStorageKey, library.length ? '1' : '');
	if (!library?.length) showPlainHome();
	return library ?? [];
}

/** A second ask has this long: Home already shows, so nothing waits on it. */
const libraryAgainWithinMs = 15_000;

/** When the first ask got no answer in time, asks once more and gives the library when it comes. A cold first visit
 * answered after the 3 s limit in 10 of 29 loads, and Home then stayed without its cards until a reload (dogfood swarm
 * on prod, 2026-12-17). An ask that was answered, even with no maps, is not asked again. */
export async function askForLibraryAgain(first: Promise<LibraryEntry[] | undefined>, ask = () => askForLibrary(libraryAgainWithinMs)): Promise<LibraryEntry[] | undefined> {
	if (await first) return undefined;
	const library = await ask();
	if (library) writeBrowserStorage(appConfig.libraryStorageKey, library.length ? '1' : '');
	return library;
}

/** Sends the next Home to the library (map consolidation PR 6, 2026-12-11): on one card's map, so the learner
 * finds where they stand there, or with no card on the question cards themselves. Home is the one way into the
 * library. */
export function openHomeLibrary(topicId?: string) {
	if (topicId) writeBrowserStorage(appConfig.homeCardOpenStorageKey, topicId);
	else removeBrowserStorage(appConfig.homeCardOpenStorageKey);
}

/** The session says the library is off: show Home now, and remember it so the next visit does not wait. */
export function showHomeWithoutLibrary() {
	writeBrowserStorage(appConfig.libraryStorageKey, '');
	showPlainHome();
}

/** Ends the wait for the library that index.html starts unless this browser knows the library is off. */
export function showPlainHome() {
	delete document.documentElement.dataset.library;
}

const placement = (homeId: string, body: object) => fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(homeId)}/placement`, {
	method: 'POST', cache: 'no-store', credentials: 'same-origin',
	headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, ...tutorField() }),
});

/** A grade the server takes 20 s to give up on is given up on here soon after. */
const gradeWithinMs = 25_000;

/** Sends one placement answer (none means "I don't know yet") and gives the room's mark. Any failure
 * is `unchecked`: the learner goes on, and the room counts as not checked. */
export async function sendPlacement(homeId: string, roomId: string, answer?: string): Promise<PlacementMark> {
	try {
		const response = await Promise.race([
			placement(homeId, { roomId, ...(answer === undefined ? { dontKnow: true } : { answer }) }),
			new Promise<undefined>((resolve) => { setTimeout(resolve, gradeWithinMs, undefined); }),
		]);
		const mark = response?.ok ? (await response.json() as { mark?: unknown }).mark : undefined;
		return mark === 'solid' || mark === 'partly' || mark === 'new' ? mark : 'unchecked';
	} catch {
		return 'unchecked';
	}
}

/** Saves the learner's copy of a curated map, so a room on it can be opened. Throws on failure. */
export async function saveCuratedMap(homeId: string): Promise<void> {
	const response = await placement(homeId, {});
	if (!response.ok) throw new Error(`The map could not be saved (${response.status}).`);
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
