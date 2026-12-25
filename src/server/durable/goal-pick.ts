import { userIdFromConversationId } from '../../config/session.ts';
import { lineOnPage, pickLine, wordsOf } from '../../learning/page-goals.ts';
import { goalWords, maxGoalText, squeezed } from '../../learning/page-room.ts';
import type { Complete } from '../../learning/skill-map-grader.ts';
import type { SkillMapStore } from '../skill-map-store.ts';
import type { PickRecord, Snapshot } from './contract.ts';
import { pageTextOf } from './learner-page.ts';

/** A goal in the learner's own words, and the page to look for its line on. `earlier`: the line that a stopped or failed
 * message with the same words kept in this chat. */
type TypedGoal = { goal: string; pageText: string; earlier?: string };

const minGoalWords = 3;

/** The goal this message types, when a page line is to be looked for. None once a reply completed: the chat's goal is set.
 * A stopped or failed message sent again without its page is looked for on the page stored with it. A goal that is itself
 * on the page has no line: the written question would print its key. `lead` is the page as this request brought it. */
export function typedGoal(state: Snapshot, text: string, lead?: string): TypedGoal | undefined {
	if (state.submissions.some(({ outcome }) => outcome === 'completed')) return undefined;
	const same = state.submissions.filter((sent) => squeezed(sent.text) === squeezed(text));
	const last = state.submissions.at(-1);
	// A failed message sent again is stored with its page's name alone, so the page's text can be on an earlier one.
	const stored = last?.pick && same.includes(last) ? state.submissions.findLast(({ page }) => page?.lead && page.id === last.page?.id)?.page?.lead : undefined;
	const pageText = pageTextOf(lead ?? stored ?? '');
	const goal = goalWords(text);
	if (!pageText || goal.length > maxGoalText || wordsOf(goal).length < minGoalWords || lineOnPage(pageText, goal) !== undefined) return undefined;
	const earlier = same.findLast(({ goalLine }) => goalLine)?.goalLine;
	return { goal, pageText, ...(earlier ? { earlier } : {}) };
}

/** `picked` is there only when the model was asked. */
type Found = { line?: string; picked?: Pick<PickRecord, 'outcome' | 'latencyMs' | 'pageLength'> };

/** Looks for the page line a typed goal rests on, for at most `capMs`, the reads before the model call included. Never throws:
 * with no line the chat is a plain one. An earlier line that still holds on this page is kept with no new call, so the same
 * words sent again keep one key. Undefined in a visit to another room, which has its own. `closing` ends the wait at once. */
export async function findGoalLine({ goal, pageText, earlier }: TypedGoal, { id, store, model, capMs, closing }: {
	id: string; store: SkillMapStore; model: (signal: AbortSignal) => Promise<Complete>; capMs: number; closing: AbortSignal }): Promise<Found | undefined> {
	const started = Date.now();
	const stop = new AbortController();
	const signal = AbortSignal.any([stop.signal, closing]);
	const timer = setTimeout(() => stop.abort(), capMs);
	const ran = (outcome: PickRecord['outcome']) => ({ outcome, latencyMs: Date.now() - started, pageLength: pageText.length });
	const late = new Promise<Found>((resolve) => {
		const end = () => resolve({ picked: ran('timeout') });
		if (signal.aborted) end(); else signal.addEventListener('abort', end, { once: true });
	});
	const look = async (): Promise<Found | undefined> => {
		if (await store.linkedRoom(id, [userIdFromConversationId(id)!])) return undefined;
		if (earlier) {
			const kept = await pickLine(async () => JSON.stringify({ quote: earlier }), pageText, goal);
			if ('line' in kept) return kept;
		}
		const found = await pickLine(await model(signal), pageText, goal);
		return 'line' in found ? { ...found, picked: ran('kept') } : { picked: ran(found.dropped) };
	};
	try { return await Promise.race([look().catch((): Found => ({ picked: ran('threw') })), late]); }
	finally { clearTimeout(timer); stop.abort(); }
}
