import type { AnswerCard } from './answer-card.ts';
import { helpedFor } from './help.ts';
import { helpInForce, ownWords, spacedClearMs, standingChecks, type Check } from './skill-map.ts';
import { firstAnswerOf, mapTitle, markOf, type MapView, type Mark } from './skill-map-view.ts';

/** The learner's journal (#395 stage 1): everything they wrote on a map, room by room, with a margin
 * note code writes from the stored checks. No model writes a note and nothing new is stored: the words
 * come from the conversation log, the notes from `socratink_checks`. A note uses the map's own words
 * (on your own, partly there, with help, not there yet), never right or wrong, because the grader is
 * unproven and the journal must never disagree with the map. */

/** One learner turn as the learner saw it on screen, with the question it answered. Turns from a
 * linked practice conversation carry the same `${conversationId}/` prefix `mapChecks` gives their checks. */
export type LearnerWords = { submissionId: string; words: string; question?: string;
	/** The room a linked visit was opened at. A due room holds back these words too, though no check placed them there. */
	roomId?: string;
	/** The written question these words answered and the feedback the learner saw, from the stored conversation (answer-card.ts). */
	card?: AnswerCard };

type JournalNote = {
	mark: Mark;
	/** The wrong idea that showed in this answer, in the grader's words (at most 140 characters, never a quote of the learner). */
	missing?: string;
	/** The learner was sure of a wrong answer here and later answered this room on their own, at this time. */
	fixedAt?: string;
};

type JournalEntry = { submissionId: string; words: string; question?: string; card?: AnswerCard; at?: string; note?: JournalNote };

type JournalRoom = {
	id: string;
	title: string;
	goal: boolean;
	entries: JournalEntry[];
	/** The room's next check has come: worth trying again from memory, not rereading. A due room sends
	 * no entries, growth or share, so nothing earlier shows before the fresh attempt (PEDAGOGY rule 6). */
	due: boolean;
	/** Due rooms only: how many earlier answers come back once the learner has tried the check. */
	held?: number;
	/** The first and latest answers given without help, at least 12 hours apart. Shown side by side, no words added. */
	growth?: { first: JournalEntry; latest: JournalEntry };
	/** Cleared rooms only: the latest right answer given without help, the learner's own words to share. */
	share?: string;
};

export type JournalView = {
	title: string;
	rooms: JournalRoom[];
	/** Turns no check judged: an opener, a question back to the tutor, a turn the grader skipped. Kept, never annotated. */
	other: JournalEntry[];
};

export function journalView(view: MapView, checks: readonly Check[], words: readonly LearnerWords[], now: number): JournalView {
	const standing = standingChecks(checks);
	const rooms = view.rooms.filter((room): room is typeof room & { title: string } => room.title !== undefined);
	const known = new Set(rooms.map((room) => room.id));
	const judged = new Set(standing.filter((check) => known.has(check.roomId)).map((check) => check.submissionId));
	const helped = helpInForce(checks, (roomId) => view.rooms.some((room) => room.id === roomId));
	const own = (check: Check) => !helped(check) && unhelped(check);
	const spoken = new Map(words.map((each) => [each.submissionId, each]));
	const due = new Set(rooms.filter((room) => isDue(room, now)).map((room) => room.id));
	return {
		title: mapTitle(view),
		rooms: rooms.flatMap((room): JournalRoom[] => {
			const inRoom = standing.filter((check) => check.roomId === room.id && spoken.has(check.submissionId));
			if (!inRoom.length) return [];
			const byId = new Map(inRoom.map((check) => [check.submissionId, check]));
			const first = room.fromPage ? firstAnswerOf(standing.filter((check) => check.roomId === room.id)) : undefined;
			const entries = words.filter((each) => byId.has(each.submissionId))
				.map((each) => entryOf(each, byId.get(each.submissionId)!, inRoom, own, helped, first));
			const growth = growthOf(inRoom, own, (check) => entries.find((entry) => entry.submissionId === check.submissionId)!);
			const share = room.state === 'cleared' ? shareOf(inRoom, spoken, own) : undefined;
			if (due.has(room.id)) return [{ id: room.id, title: room.title, goal: room.goal, entries: [], due: true, held: entries.length }];
			return [{ id: room.id, title: room.title, goal: room.goal, entries, due: false,
				...(growth ? { growth } : {}), ...(share ? { share } : {}) }];
		}),
		// Unjudged words of a visit to a due room (practice, a skipped or failed grade) wait as its entries do.
		other: words.filter((each) => !judged.has(each.submissionId) && !(each.roomId && due.has(each.roomId)))
			.map(({ roomId: _room, ...each }) => each),
	};
}

function isDue(room: { nextCheckAt?: string }, now: number): boolean {
	return room.nextCheckAt !== undefined && Date.parse(room.nextCheckAt) <= now;
}

type Verdict = (check: Check) => boolean;

function entryOf(words: LearnerWords, check: Check, inRoom: readonly Check[], own: Verdict, helped: Verdict, first?: Check): JournalEntry {
	// "I don't know" is honest, and it never lowers a level (#290 decision 3): it gets no mark against it.
	// A placement is stamped when the map is drawn, not when the learner wrote: it carries no time.
	const at = check.kind === 'placement' ? {} : { at: check.at };
	if (check.dontKnow) return { ...words, ...at };
	const fixed = check.confidence === 'sure' && check.result === 'wrong'
		? inRoom.find((later) => later.turn > check.turn && later.result === 'correct' && own(later)) : undefined;
	const note: JournalNote = { mark: check === first ? 'first' : markOf(check, helped(check)),
		...(check.result !== 'correct' && check.misconception ? { missing: check.misconception } : {}),
		...(fixed ? { fixedAt: fixed.at } : {}) };
	return { ...words, ...at, note };
}

/** An answer with no help of its own that the grader or code saw; `journalView` adds help on the room that still holds. A placement or a card pick with no sound reason is not the learner's own words (`ownWords`). */
function unhelped(check: Check): boolean {
	return !helpedFor('journalEvidence', check) && !check.dontKnow && ownWords(check);
}

function shareOf(checks: readonly Check[], spoken: ReadonlyMap<string, LearnerWords>, isOwn: Verdict): string | undefined {
	const own = checks.filter((check) => isOwn(check) && check.result === 'correct').sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	return own.length ? spoken.get(own.at(-1)!.submissionId)!.words : undefined;
}

function growthOf(checks: readonly Check[], isOwn: Verdict, entry: (check: Check) => JournalEntry): JournalRoom['growth'] {
	const own = checks.filter(isOwn).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
	const first = own[0];
	const latest = own.at(-1);
	if (!first || !latest || Date.parse(latest.at) - Date.parse(first.at) < spacedClearMs) return undefined;
	return { first: entry(first), latest: entry(latest) };
}

/** What the map's room details show of the learner's own words (one map page, PR 5): the first and latest
 * answers when the room shows growth, or else the latest thing they wrote there. A room that is due a check
 * shows none of them, so the learner tries it from memory before rereading (PEDAGOGY.md rule 6). */
export type RoomWords =
	| { kind: 'due' }
	| { kind: 'shown'; shown: { label: 'Then' | 'Now' | 'Latest'; words: string; at?: string }[]; more: boolean };

export function roomWords(journal: JournalView, roomId: string): RoomWords | undefined {
	const room = journal.rooms.find((each) => each.id === roomId);
	if (room?.due) return { kind: 'due' };
	const latest = room?.entries.at(-1);
	if (!room || !latest) return undefined;
	const shown = room.growth
		? [{ label: 'Then' as const, ...picked(room.growth.first) }, { label: 'Now' as const, ...picked(room.growth.latest) }]
		: [{ label: 'Latest' as const, ...picked(latest) }];
	return { kind: 'shown', shown, more: room.entries.length > shown.length || room.share !== undefined };
}

function picked(entry: JournalEntry): { words: string; at?: string } {
	return { words: entry.words, ...(entry.at ? { at: entry.at } : {}) };
}
