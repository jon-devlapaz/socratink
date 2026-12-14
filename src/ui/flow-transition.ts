import type { CSSProperties } from 'react';
import { flushSync } from 'react-dom';

/** Moves between two screens of one flow as one page: what both screens show (the question, each room on the
 * trail) glides to its new place while the rest crossfades. The names that pair the two screens apply only
 * while `data-flow` is on the root (discovery.css), so the appearance reveal (theme.ts) is not touched.
 * Without the View Transitions API the screen just changes. */
let latest: ViewTransition | undefined;

export function flowTo(apply: () => void) {
	const start = document.startViewTransition?.bind(document);
	if (!start || document.visibilityState !== 'visible') {
		apply();
		return;
	}
	const root = document.documentElement;
	root.dataset.flow = '';
	const transition = start(() => flushSync(apply));
	latest = transition;
	// A quicker press starts the next move and skips this one: that is not an error, and the names stay for it.
	transition.ready.catch(() => {});
	void transition.finished.finally(() => { if (latest === transition) delete root.dataset.flow; });
}

/** The name that pairs one element across the flow's screens; discovery.css reads it. */
export const flowName = (name: string) => ({ '--flow-name': name }) as CSSProperties;
