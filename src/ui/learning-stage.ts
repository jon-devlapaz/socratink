import type { DisplayedTurn } from './chat-turns.ts';

/** Where the learner is, as the page's paper tint shows it: asked to think, or just taught. */
export type LearningStage = 'asking' | 'taught';

/** The stage the latest tutor reply set. A hint still leaves the thinking to the learner;
 * a worked example, partial or full answer taught them something new. */
export function learningStage(turns: readonly DisplayedTurn[]): LearningStage | undefined {
	const reply = turns.findLast((turn) => turn.role === 'Assistant');
	if (!reply) return undefined;
	return reply.reveal && reply.reveal.kind !== 'hint' ? 'taught' : 'asking';
}

/** Marks the page with the stage, or clears the mark when no reply has come yet. */
export function showLearningStage(root: HTMLElement, stage: LearningStage | undefined) {
	if (stage) root.dataset.stage = stage;
	else delete root.dataset.stage;
}

const clearedHoldMs = 6000;

/** A newly cleared room leans the paper toward its own hue for a moment, then the stage tint
 * returns. The returned function ends the moment early. */
export function showRoomCleared(root: HTMLElement): () => void {
	root.dataset.roomCleared = '';
	const timer = setTimeout(() => delete root.dataset.roomCleared, clearedHoldMs);
	return () => {
		clearTimeout(timer);
		delete root.dataset.roomCleared;
	};
}
