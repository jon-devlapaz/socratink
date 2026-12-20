/** The placement a learner has under way on Home, kept for this tab: the logo remounts Home and a reload starts the page
 * again, and neither may drop words the learner wrote (Astra, PR 632). One map at a time, per learner; another map
 * opens clean. Every sent answer keeps its place and its room: an answer whose grade had not landed comes back
 * "not checked" (never a grade, never sent again), so no later answer moves up into its room. */
export type PlacementDraft = { mapId: string; answers: { roomId: string; said: string; mark: string }[]; draft: string; use: string };

const marks: unknown[] = ['solid', 'partly', 'new', 'unchecked', 'pending'];
const key = (userId: string) => `socratink-placement:${userId}`;

/** `roomIds` are the map's placement rooms in order: kept answers come back only while each still matches its room. */
export function readPlacementDraft(userId: string, mapId: string, roomIds: readonly string[]): PlacementDraft | undefined {
	try {
		const stored = JSON.parse(sessionStorage.getItem(key(userId)) ?? 'null') as Partial<PlacementDraft> | null;
		if (!stored || stored.mapId !== mapId || !Array.isArray(stored.answers)) return undefined;
		const answers = stored.answers.map((answer, index) => (answer && typeof answer.said === 'string' && marks.includes(answer.mark)
			&& answer.roomId === roomIds[index] ? { roomId: answer.roomId, said: answer.said, mark: answer.mark === 'pending' ? 'unchecked' : answer.mark } : undefined));
		// One answer that no longer fits its room would shift every later one: keep nothing kept from then on.
		const fit = answers.findIndex((answer) => !answer);
		return { mapId, answers: (fit === -1 ? answers : answers.slice(0, fit)) as PlacementDraft['answers'],
			draft: fit === -1 && typeof stored.draft === 'string' ? stored.draft : '', use: typeof stored.use === 'string' ? stored.use : '' };
	} catch {
		return undefined;
	}
}

export function writePlacementDraft(userId: string, placement: PlacementDraft) {
	try {
		if (!placement.answers.length && !placement.draft.trim() && !placement.use.trim()) sessionStorage.removeItem(key(userId));
		else sessionStorage.setItem(key(userId), JSON.stringify(placement));
	} catch {
	}
}

export function clearPlacementDraft(userId: string) {
	try {
		sessionStorage.removeItem(key(userId));
	} catch {
	}
}
