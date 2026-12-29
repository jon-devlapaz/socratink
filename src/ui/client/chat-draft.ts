import * as v from 'valibot';
import { dueRooms, practiceOpener, practiceOpenerFor, type MapListing, type MapView } from '../../learning/skill-map-view.ts';

const signInReturnKey = 'socratink-sign-in-return';

/** The sheet a learner signed in from, which opens again on the return (phone audit PR 8). */
export type SignInSheet = 'settings' | 'history';
const signInSheets: readonly string[] = ['settings', 'history'] satisfies SignInSheet[];

/** Leaving for sign-in keeps this tab's unsent work, and the sheet it left from, for the return (#270). */
export function keepDraftsForSignIn(sheet?: SignInSheet) {
	try {
		sessionStorage.setItem(signInReturnKey, sheet ?? '1');
	} catch {
	}
}

/** This load comes back from sign-in. Only looks: returnsToDrafts takes the mark. */
export function returnsFromSignIn(): boolean {
	try { return sessionStorage.getItem(signInReturnKey) !== null; } catch { return false; }
}

/** This tab keeps unsent words, card work, a slip that is open (ask-again.ts) or a send still on its way for the conversation. */
export function hasStoredDraft(conversationId: string): boolean {
	try {
		return ['socratink-chat-draft', 'socratink-question-draft', 'socratink-chat-sending'].some((kind) => Boolean(sessionStorage.getItem(`${kind}:${conversationId}`)))
			|| Object.keys(sessionStorage).some((key) => key.startsWith(`socratink-ask-again:${conversationId}/`));
	} catch {
		return true;
	}
}

const leftKey = 'socratink-tab-left';

/** Takes the mark a page of this tab left as it went away. A copy of a tab is made while the page is open, so it has none. */
function takeLeftMark(): boolean {
	try {
		const left = sessionStorage.getItem(leftKey) !== null;
		sessionStorage.removeItem(leftKey);
		return left;
	} catch {
		return false;
	}
}

let returnedToDrafts: boolean | undefined;
let returnSheet: SignInSheet | undefined;
// A reload, the return from sign-in, or this address opened again after another page (swarm S069, 2026-12-26) is the
// same tab coming back. Read once per page.
function returnsToDrafts() {
	if (returnedToDrafts !== undefined) return returnedToDrafts;
	const navigation = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
	let signInReturn = false;
	try {
		const left = sessionStorage.getItem(signInReturnKey);
		signInReturn = left !== null;
		if (left && signInSheets.includes(left)) returnSheet = left as SignInSheet;
		sessionStorage.removeItem(signInReturnKey);
	} catch {
	}
	const sameTab = takeLeftMark();
	returnedToDrafts = navigation?.type === 'reload' || signInReturn || sameTab;
	globalThis.addEventListener?.('pagehide', () => {
		try { sessionStorage.setItem(leftKey, '1'); } catch {}
	});
	// Back brought this same page out of the browser's cache: it is open again, so a copy made now must find no mark.
	globalThis.addEventListener?.('pageshow', (event) => { if (event.persisted) takeLeftMark(); });
	return returnedToDrafts;
}

/** The sheet to open again after sign-in, once per page; later calls return nothing. */
export function takeSignInSheet() {
	returnsToDrafts();
	const sheet = returnSheet;
	returnSheet = undefined;
	return sheet;
}

function openTabDraft(key: string, copiedKeyPrefix?: string) {
	function save(text: string) {
		try {
			if (text) sessionStorage.setItem(key, text);
			else sessionStorage.removeItem(key);
			return true;
		} catch {
			return false;
		}
	}

	let restored: string | undefined;
	if (returnsToDrafts()) {
		try {
			restored = sessionStorage.getItem(key) ?? '';
		} catch {
		}
	} else {
		// A new tab can inherit its opener's drafts for inactive lessons, too.
		save('');
		if (copiedKeyPrefix) {
			try {
				for (const other of Object.keys(sessionStorage)) {
					if (other.startsWith(copiedKeyPrefix)) sessionStorage.removeItem(other);
				}
			} catch {
			}
		}
	}
	// Back can also show this page as it was, after a later page of this tab sent or changed these words. The old ones
	// must not come back as unsent, so the page starts again from what the tab keeps now.
	const stored = () => { try { return sessionStorage.getItem(key); } catch { return null; } };
	let atLeave: string | null = null;
	globalThis.addEventListener?.('pagehide', () => { atLeave = stored(); });
	globalThis.addEventListener?.('pageshow', (event) => { if (event.persisted && stored() !== atLeave) location.reload(); });
	return { restored, save };
}

/** Words in Home's tray last as a chat draft does: in this tab, until it closes (tray.ts). */
export const openTrayDraft = () => openTabDraft('socratink-tray');

/** Puts text in a conversation's composer for when this tab reloads into it. */
function seedChatDraft(conversationId: string, text: string) {
	try {
		sessionStorage.setItem(`socratink-chat-draft:${conversationId}`, text);
	} catch {
	}
}

/** A check from memory on a due room: the room stays on screen while its opening loads, without the goal or an
 * answer. A room with a goal opens on its question (due-check.ts), so the composer stays empty for the answer;
 * one without asks for the check in the learner's words. The map page and Home both start checks this way. */
export function seedDueCheck(id: string, room: { title: string; canDo?: string }) {
	markRoomStart(id, { roomTitle: room.title, canDo: '' });
	if (!room.canDo) seedChatDraft(id, 'Ask me a question about this room.');
}

/** Home's Continue: the map's next room as the map page would open it. A map with no answers yet opens on the
 * room itself, as "Start with" does. So does a room with a written opening (`authored`, linkSkillMap): its question is
 * on screen, so an opener in the composer would be sent as the answer (phone dogfood, 2026-12-17). Otherwise the
 * learner's opener waits in the composer, as Practice leaves it. */
export function seedNextRoom(id: string, map: Pick<MapListing, 'title' | 'start'>, room: NonNullable<MapListing['next']>, authored = false) {
	if (map.start || authored) markRoomStart(id, { roomTitle: room.title, canDo: room.canDo });
	else {
		seedChatDraft(id, practiceOpenerFor(map.title, room));
		markPracticeStart(id, { roomTitle: room.title, canDo: room.canDo });
	}
}

/** Keep a due room on screen while its opening loads, without seeding the goal or an answer. A room with a written
 * opening (`authored`) shows its question, so the composer stays empty for the answer. */
export function seedRoomPractice(id: string, view: MapView, room: MapView['rooms'][number], now: number, authored = false) {
	if (room.title && dueRooms(view, now).includes(room)) seedDueCheck(id, { title: room.title, ...(room.canDo ? { canDo: room.canDo } : {}) });
	else if (room.title && (authored || (room.canDo && !view.rooms.some((each) => each.visited)))) {
		markRoomStart(id, { roomTitle: room.title, canDo: room.canDo ?? '' });
	} else {
		seedChatDraft(id, practiceOpener(view, room));
		if (room.title) markPracticeStart(id, { roomTitle: room.title, canDo: room.canDo ?? '' });
	}
}

const roomStartKey = (conversationId: string) => `socratink-room-start:${conversationId}`;

/** A conversation begun at a curated room ("Start with"): it opens on that room (room-opening.tsx), never
 * on Home. The room shows before the server answers; `said` is the learner's own placement answer. */
export type RoomStart = { roomTitle: string; canDo: string; said?: string; skipped?: boolean };

export function markRoomStart(conversationId: string, start: RoomStart) {
	try {
		localStorage.setItem(roomStartKey(conversationId), JSON.stringify(start));
	} catch {
	}
}

/** Words left in Home's composer when another conversation is opened from Home wait for the learner's next Home in this
 * tab: they would sit under the Home they left, where nothing leads back (Astra, PR 632). No words clears any kept before. */
const homeDraftKey = (userId: string) => `socratink-home-draft:${userId}`;

export function keepHomeDraft(userId: string, text: string) {
	try {
		if (text.trim()) sessionStorage.setItem(homeDraftKey(userId), text);
		else sessionStorage.removeItem(homeDraftKey(userId));
	} catch {
	}
}

/** The words keepHomeDraft kept, once: taking them clears them. */
export function takeHomeDraft(userId: string): string | undefined {
	try {
		const text = sessionStorage.getItem(homeDraftKey(userId)) ?? undefined;
		sessionStorage.removeItem(homeDraftKey(userId));
		return text;
	} catch {
		return undefined;
	}
}

/** The mark markRoomStart left, if this conversation was begun at a room in this browser. */
export function roomStart(conversationId: string): RoomStart | undefined {
	try {
		const stored = JSON.parse(localStorage.getItem(roomStartKey(conversationId)) ?? 'null') as Partial<Record<keyof RoomStart, unknown>> | null;
		if (!stored || typeof stored.roomTitle !== 'string' || typeof stored.canDo !== 'string') return undefined;
		return { roomTitle: stored.roomTitle, canDo: stored.canDo, ...(typeof stored.said === 'string' && stored.said ? { said: stored.said } : {}),
			...(stored.skipped === true ? { skipped: true } : {}) };
	} catch {
		return undefined;
	}
}

const practiceStartKey = (conversationId: string) => `socratink-practice-start:${conversationId}`;

/** A conversation begun by Practice or Home's Continue, with the learner's opener in the composer. A drafted room
 * has no authored opening (room-start.ts), so without this mark the conversation looked empty and showed Home,
 * with the opener under the fold (preview, 2026-12-14). The room's name and goal stay on screen instead. */
function markPracticeStart(conversationId: string, room: { roomTitle: string; canDo: string }) {
	try {
		localStorage.setItem(practiceStartKey(conversationId), JSON.stringify(room));
	} catch {
	}
}

/** The mark markPracticeStart left, if this conversation was begun by Practice in this browser. */
export function practiceStart(conversationId: string): { roomTitle: string; canDo: string } | undefined {
	try {
		const stored = JSON.parse(localStorage.getItem(practiceStartKey(conversationId)) ?? 'null') as { roomTitle?: unknown; canDo?: unknown } | null;
		return stored && typeof stored.roomTitle === 'string' && typeof stored.canDo === 'string' ? { roomTitle: stored.roomTitle, canDo: stored.canDo } : undefined;
	} catch {
		return undefined;
	}
}

export function mountChatDraft(input: HTMLTextAreaElement, conversationId: string) {
	const draft = openTabDraft(`socratink-chat-draft:${conversationId}`);
	const sendingKey = `socratink-chat-sending:${conversationId}`;
	function sending(mark: { text: string; sentBefore: number } | undefined) {
		try {
			if (mark) sessionStorage.setItem(sendingKey, JSON.stringify(mark));
			else sessionStorage.removeItem(sendingKey);
		} catch {
		}
	}
	let inFlight: { text: string; sentBefore: number } | undefined;
	try {
		const stored = JSON.parse(sessionStorage.getItem(sendingKey) ?? 'null') as { text?: unknown; sentBefore?: unknown } | null;
		if (stored && typeof stored.text === 'string' && typeof stored.sentBefore === 'number') inFlight = { text: stored.text, sentBefore: stored.sentBefore };
	} catch {
	}
	// A page that restores nothing has no use for an old mark; a restore keeps it until the conversation is read.
	if (draft.restored === undefined) sending(undefined);
	if (draft.restored !== undefined) input.value = draft.restored;
	input.addEventListener('input', () => draft.save(input.value));
	return {
		clear: () => { draft.save(''); sending(undefined); },
		/** The composer's words are on their way, after `sentBefore` learner messages; a reload must know (dropIfSent). */
		sending: (text: string, sentBefore: number) => sending({ text, sentBefore }),
		/** The server took or refused the send, so the saved words are no longer in flight. */
		taken: () => sending(undefined),
		/** After the page left while the composer's words were in flight, the restored draft is dropped when the
		 * conversation shows those words as the very message that send added (swarm, 2026-12-19), also when another tab
		 * has sent more since. A draft that only repeats an earlier answer stays: its place in the count tells the two apart. */
		dropIfSent(sent: readonly string[]) {
			const restored = draft.restored;
			const mark = inFlight;
			draft.restored = undefined;
			inFlight = undefined;
			sending(undefined);
			if (!restored || !mark || input.value !== restored) return;
			if (mark.text.trim() !== restored.trim() || restored.trim() !== sent[mark.sentBefore]?.trim()) return;
			input.value = '';
			draft.save('');
		},
	};
}

const savedQuestion = v.object({ questionId: v.string(), answer: v.object({ values: v.array(v.string()), freeform: v.string() }) });
type SavedQuestion = v.InferOutput<typeof savedQuestion>;
export type AnswerFields = SavedQuestion['answer'];
export type QuestionDraft = { initial?: AnswerFields; save: (answer: AnswerFields) => void };

export function openQuestionDraft(conversationId: string) {
	const prefix = 'socratink-question-draft:';
	const storage = openTabDraft(prefix + conversationId, prefix);
	const drafts = new Map<string, AnswerFields>();
	if (storage.restored) {
		try {
			const records = v.parse(v.union([savedQuestion, v.array(savedQuestion)]), JSON.parse(storage.restored));
			for (const entry of Array.isArray(records) ? records : [records]) drafts.set(entry.questionId, entry.answer);
		} catch {
			storage.save('');
		}
	}
	function persist() {
		const records = Array.from(drafts, ([questionId, answer]) => ({ questionId, answer }));
		storage.save(records.length ? JSON.stringify(records.length === 1 ? records[0] : records) : '');
	}
	function discard(questionId: string | undefined) {
		if (questionId && drafts.delete(questionId)) persist();
	}
	return {
		forQuestion(questionId: string | undefined): QuestionDraft | undefined {
			if (!questionId) return;
			return {
				initial: drafts.get(questionId),
				save(answer) {
					if (!answer.values.length && !answer.freeform) return discard(questionId);
					drafts.set(questionId, answer);
					persist();
				},
			};
		},
		retain({ current, earlier }: { current?: string; earlier: ReadonlySet<string> }) {
			const before = drafts.size;
			for (const id of drafts.keys()) {
				if (id !== current && !earlier.has(id)) drafts.delete(id);
			}
			if (drafts.size !== before) persist();
		},
		earlierDrafts: (ids: ReadonlySet<string>) => new Map([...drafts].filter(([id]) => ids.has(id))),
		discard,
		hasWork: () => [...drafts.values()].some(answer => answer.values.length || answer.freeform.trim()),
		clear() {
			drafts.clear();
			storage.save('');
		},
	};
}
