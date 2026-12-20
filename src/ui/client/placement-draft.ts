/** The placement a learner has under way on Home, kept for this tab: the logo remounts Home and a reload starts the page
 * again, and neither may drop words the learner wrote (Astra, PR 632). One map at a time, per learner; another map
 * opens clean. Answers still being graded are not kept: their grade lands on the server, and the question asks again. */
export type PlacementDraft = { mapId: string; answers: { said: string; mark: string }[]; draft: string; use: string };

const marks: unknown[] = ['solid', 'partly', 'new', 'unchecked'];
const key = (userId: string) => `socratink-placement:${userId}`;

export function readPlacementDraft(userId: string, mapId: string): PlacementDraft | undefined {
	try {
		const stored = JSON.parse(sessionStorage.getItem(key(userId)) ?? 'null') as Partial<PlacementDraft> | null;
		if (!stored || stored.mapId !== mapId || !Array.isArray(stored.answers)) return undefined;
		const answers = stored.answers.filter((answer): answer is PlacementDraft['answers'][number] =>
			typeof answer?.said === 'string' && marks.includes(answer?.mark));
		return { mapId, answers, draft: typeof stored.draft === 'string' ? stored.draft : '', use: typeof stored.use === 'string' ? stored.use : '' };
	} catch {
		return undefined;
	}
}

export function writePlacementDraft(userId: string, placement: PlacementDraft) {
	try {
		const settled = placement.answers.filter((answer) => answer.mark !== 'pending');
		if (!settled.length && !placement.draft.trim() && !placement.use.trim()) sessionStorage.removeItem(key(userId));
		else sessionStorage.setItem(key(userId), JSON.stringify({ ...placement, answers: settled }));
	} catch {
	}
}

export function clearPlacementDraft(userId: string) {
	try {
		sessionStorage.removeItem(key(userId));
	} catch {
	}
}
