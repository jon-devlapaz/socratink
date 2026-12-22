import { useEffect, useRef } from 'react';

/** A room or map takes a moment to open, and the learner may go another way meanwhile. A late opening must not pull
 * them back, or say it failed on a page they have left (Astra, PR 641). Take `stillWanted()` when the key is pressed,
 * and ask it again after every wait. It says no once a later key is pressed, `callOff()` runs, `place` changes, or the
 * component goes, so the latest press wins. */
export function useStillWanted(place?: unknown) {
	const moves = useRef(0);
	const callOff = () => { moves.current += 1; };
	useEffect(() => callOff, [place]);
	const stillWanted = () => {
		moves.current += 1;
		const press = moves.current;
		return () => moves.current === press;
	};
	return { stillWanted, callOff };
}
