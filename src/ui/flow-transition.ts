import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';

/** Moves between two screens of one flow as one page: what both screens show (the question, each room on the
 * trail) glides to its new place while the rest crossfades. The names that pair the two screens apply only
 * while `data-flow` is on the root (discovery.css), so the appearance reveal (theme.ts) is not touched.
 * Without the View Transitions API the screen just changes. */
let latest: ViewTransition | undefined;

/** `kind` names the move for the stylesheet (`card`: a question card carried between the deck and its map,
 * question-card.css). Resolves once the move has ended, at once when nothing moves. */
export function flowTo(apply: () => void, kind = ''): Promise<void> {
	const start = document.startViewTransition?.bind(document);
	if (!start || document.visibilityState !== 'visible') {
		apply();
		return Promise.resolve();
	}
	const root = document.documentElement;
	root.dataset.flow = kind;
	const transition = start(() => flushSync(apply));
	latest = transition;
	// A quicker press starts the next move and skips this one: that is not an error, and the names stay for it.
	transition.ready.then(startFadesOver, () => {});
	return transition.finished.then(() => undefined, () => undefined).finally(() => { if (latest === transition) delete root.dataset.flow; });
}

/** WebKit can give a named image the fade it ran in an earlier move, already finished, so the image shows at full
 * ink from the first frame: on placement to the result, the rooms printed over the old card (expensive pass item 9).
 * Playing a finished fade starts it over, in step with the fresh ones of this move. */
function startFadesOver() {
	for (const animation of document.getAnimations()) {
		const effect = animation.effect;
		if (effect instanceof KeyframeEffect && effect.pseudoElement?.startsWith('::view-transition') && animation.playState === 'finished') animation.play();
	}
}

/** The name that pairs one element across the flow's screens; discovery.css reads it. */
export const flowName = (name: string) => ({ '--flow-name': name }) as CSSProperties;
