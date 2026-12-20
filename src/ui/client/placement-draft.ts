/** The placement a learner has under way on Home, kept for this tab: the logo remounts Home and a reload starts the page
 * again, and neither may drop words the learner wrote (Astra, PR 632). One map at a time, per learner; another map
 * opens clean. Every sent answer and the unfinished draft keep the room and the exact question they were written for:
 * an answer whose grade had not landed comes back "not checked" (never a grade, never sent again), so no later answer
 * moves up into its room, and words never come back under a question they were not written for. */
export type PlacementQuestion = { roomId: string; prompt: string };
export type PlacementDraft = { mapId: string; answers: (PlacementQuestion & { said: string; mark: string })[];
	draft: string; use: string };
type Stored = Omit<PlacementDraft, 'draft'> & { draft: { roomId: string; prompt: string; words: string } | undefined };

const marks: unknown[] = ['solid', 'partly', 'new', 'unchecked', 'pending'];
const key = (userId: string) => `socratink-placement:${userId}`;
/** Words kept from a question that changed or moved since they were written: set aside, never sent, never shown as an
 * answer to another question. */
const unmatchedKey = (userId: string) => `socratink-placement-unmatched:${userId}`;
const keepUnmatched = 20;

const fits = (kept: { roomId?: unknown; prompt?: unknown } | undefined, question: PlacementQuestion | undefined) =>
	Boolean(kept && question && kept.roomId === question.roomId && kept.prompt === question.prompt);

/** `questions` are the map's placement questions in order: kept words come back only while each still matches the room
 * and the prompt it was written for. */
export function readPlacementDraft(userId: string, mapId: string, questions: readonly PlacementQuestion[]): PlacementDraft | undefined {
	try {
		const stored = JSON.parse(sessionStorage.getItem(key(userId)) ?? 'null') as Partial<Stored> | null;
		if (!stored || stored.mapId !== mapId || !Array.isArray(stored.answers)) return undefined;
		const answers: PlacementDraft['answers'] = [];
		const unmatched: { roomId: unknown; prompt: unknown; words: string }[] = [];
		let shifted = false;
		stored.answers.forEach((answer, index) => {
			// A missing slot is a gap too: nothing after it may move up into its question.
			if (!answer || typeof answer.said !== 'string') { shifted = true; return; }
			// One answer that no longer fits its question would shift every later one: keep nothing in place from then on.
			if (!shifted && marks.includes(answer.mark) && fits(answer, questions[index])) {
				answers.push({ roomId: answer.roomId, prompt: answer.prompt, said: answer.said, mark: answer.mark === 'pending' ? 'unchecked' : answer.mark });
				return;
			}
			shifted = true;
			if (answer.said.trim()) unmatched.push({ roomId: answer.roomId, prompt: answer.prompt, words: answer.said });
		});
		const draft = stored.draft && typeof stored.draft.words === 'string' ? stored.draft : undefined;
		const draftFits = !shifted && fits(draft, questions[answers.length]);
		if (draft && !draftFits && draft.words.trim()) unmatched.push(draft);
		if (unmatched.length) setAside(userId, mapId, unmatched);
		return { mapId, answers, draft: draftFits ? draft!.words : '', use: typeof stored.use === 'string' ? stored.use : '' };
	} catch {
		return undefined;
	}
}

function setAside(userId: string, mapId: string, words: { roomId: unknown; prompt: unknown; words: string }[]) {
	try {
		const earlier = JSON.parse(sessionStorage.getItem(unmatchedKey(userId)) ?? '[]') as unknown;
		const all = [...(Array.isArray(earlier) ? earlier : []), ...words.map((each) => ({ mapId, ...each }))];
		sessionStorage.setItem(unmatchedKey(userId), JSON.stringify(all.slice(-keepUnmatched)));
	} catch {
	}
}

/** `next` is the question the draft is written for: the one after the sent answers. */
export function writePlacementDraft(userId: string, placement: PlacementDraft, next: PlacementQuestion | undefined) {
	try {
		if (!placement.answers.length && !placement.draft.trim() && !placement.use.trim()) {
			sessionStorage.removeItem(key(userId));
			return;
		}
		const stored: Stored = { ...placement,
			draft: next && placement.draft ? { roomId: next.roomId, prompt: next.prompt, words: placement.draft } : undefined };
		sessionStorage.setItem(key(userId), JSON.stringify(stored));
	} catch {
	}
}

export function clearPlacementDraft(userId: string) {
	try {
		sessionStorage.removeItem(key(userId));
	} catch {
	}
}
