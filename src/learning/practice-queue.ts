import { sittingChecks, type CuratedCheck } from './curated-maps.ts';
import { helpOf } from './help.ts';
import type { Check } from './skill-map.ts';

/** How many written questions one practice visit asks. A short fixed run has an ending (room-start.ts). */
const practiceLength = 2;

type Answer = Pick<Check, 'roomId' | 'kind' | 'result' | 'aided' | 'seenHelp' | 'item'>;

/** The written questions a practice visit asks, as places in the room's list, first to last (practice rule 1, Jon and
 * Astra, 2026-12-18). Practice retrieves before it teaches: it asks the question the learner last missed, then one
 * they got right only with help, then one not tried yet, then the one tried longest ago. It never asks the question
 * held back for the room's check, the first question when placement spent it, or the question the next check asks
 * (`next`, which the caller leaves out for a missed question: practice opens on a miss), so the check still asks
 * something practice did not just rehearse. An answer stored before questions were
 * named (`item`) says nothing, so a room with only such answers is asked in its written order. Practice answers are
 * not stored, so each earlier practice visit to the room (`rounds`) moves the start one question on: the same miss
 * does not open every visit. */
export function practiceQueue(written: readonly CuratedCheck[], history: readonly Answer[],
	options: { roomId: string; placed: boolean; next?: number; rounds?: number }): number[] {
	const sitting = sittingChecks(written).map((_, place) => place);
	const open = sitting.filter((place) => place !== options.next);
	const fresh = open.filter((place) => !(options.placed && place === 0));
	const pool = fresh.length ? fresh : open.length ? open : sitting;
	// The latest answer to each question decides: a later clean answer retires an earlier miss.
	const latest = new Map<number, { rank: number; at: number }>();
	history.forEach((answer, at) => {
		if (answer.roomId !== options.roomId || answer.kind === 'placement' || answer.item === undefined) return;
		latest.set(answer.item, { rank: answer.result !== 'correct' ? 0 : helpOf(answer) === 'own' ? 3 : 1, at });
	});
	const untried = { rank: 2, at: -1 };
	const ranked = pool.map((place) => ({ place, ...(latest.get(place) ?? untried) }))
		.sort((a, b) => a.rank - b.rank || a.at - b.at || a.place - b.place).map((entry) => entry.place);
	const start = (options.rounds ?? 0) % ranked.length;
	return [...ranked.slice(start), ...ranked.slice(0, start)].slice(0, practiceLength);
}
