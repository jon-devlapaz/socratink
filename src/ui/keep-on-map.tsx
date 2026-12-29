import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { cantTell } from './client/ask-again.ts';

/** What the ending of a chat about a goal from the learner's own page offers: to put it on their map, or to take it back until its first
 * check is answered. `press` does the one that shows, and throws when nothing changed. Unset in every other chat. */
export const Keep = createContext<{ kept: boolean; press: () => Promise<void> } | undefined>(undefined);

/** The one question before a page goal goes on the map (Jon, 2026-12-29: nothing the learner did not agree to). Unpressed, there is no map and
 * no check, and nothing asks again. */
export function KeepOnMap() {
	const keep = useContext(Keep);
	const [state, setState] = useState<'rest' | 'busy' | 'failed'>('rest');
	const key = useRef<HTMLButtonElement>(null);
	const focusKey = useRef(false);
	const kept = keep?.kept;
	useEffect(() => { if (state === 'rest' && focusKey.current) { focusKey.current = false; key.current?.focus({ preventScroll: true }); } }, [state, kept]);
	if (!keep) return null;
	const press = async () => {
		if (state === 'busy') return;
		setState('busy');
		try {
			await keep.press();
			focusKey.current = true;
			setState('rest');
		} catch { setState('failed'); }
	};
	const button = { type: 'button', ref: key, className: 'ask-again-key', 'aria-busy': state === 'busy' || undefined, onClick: () => void press() } as const;
	return <div className="keep-on-map">
		{kept ? <><span role="status">On your map.</span>{' '}<button key="undo" {...button} aria-label="Undo: take this off my map">Undo</button></>
			: <><button key="keep" {...button} aria-describedby="keep-on-map-why">Keep this on my map</button>
				<p id="keep-on-map-why">I’ll ask you again tomorrow, then less often. Right answers on your own count.</p></>}
		{state === 'failed' && <p className="ask-again-failed" role="alert">{cantTell}</p>}
	</div>;
}
