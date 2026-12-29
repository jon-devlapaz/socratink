import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { cantTell } from './client/ask-again.ts';

/** Puts this chat's goal, from the learner's own page, on their map. It throws when nothing changed. Unset once it is there, and in every other chat. */
export const Keep = createContext<(() => Promise<void>) | undefined>(undefined);

/** The one question before a page goal goes on the map (Jon, 2026-12-29: nothing the learner did not agree to). Unpressed, it is on no map and
 * has no check to come, and nothing asks again. */
export function KeepOnMap() {
	const keep = useContext(Keep);
	const [state, setState] = useState<'rest' | 'busy' | 'failed' | 'kept'>('rest');
	const said = useRef<HTMLParagraphElement>(null);
	// The button that had the focus is gone, so the words that took its place get it. The map takes room at the top of the view, now or a
	// moment later, so they are brought back when the view changes size, until the learner scrolls or puts the focus elsewhere. Nothing moves when they can be read.
	useEffect(() => {
		const words = said.current;
		const view = words?.closest('.active-scroll');
		if (state !== 'kept' || !words || !view) return;
		words.focus({ preventScroll: true });
		let placed: number | undefined;
		const sized = new ResizeObserver(() => {
			// A view that grew can pull itself up to its new end: that is not the learner.
			const pulled = placed !== undefined && view.scrollTop < placed && view.scrollHeight - view.clientHeight - view.scrollTop <= 1;
			if (placed !== undefined && Math.abs(view.scrollTop - placed) > 1 && !pulled) return sized.disconnect();
			words.scrollIntoView({ block: 'nearest' });
			placed = view.scrollTop;
		});
		sized.observe(view);
		words.addEventListener('blur', () => sized.disconnect(), { once: true });
		return () => sized.disconnect();
	}, [state]);
	if (state === 'kept') return <div className="keep-on-map"><p ref={said} role="status" tabIndex={-1}>On your map.</p></div>;
	if (!keep) return null;
	const press = async () => {
		if (state === 'busy') return;
		setState('busy');
		try {
			await keep();
			setState('kept');
		} catch { setState('failed'); }
	};
	return <div className="keep-on-map">
		<button type="button" className="ask-again-key" aria-busy={state === 'busy' || undefined} aria-describedby="keep-on-map-why" onClick={() => void press()}>Keep this on my map</button>
		<p id="keep-on-map-why">I’ll ask you again tomorrow, then less often. Right answers on your own count.</p>
		{state === 'failed' && <p className="ask-again-failed" role="alert">{cantTell}</p>}
	</div>;
}
