import { useEffect, useRef } from 'react';

/** A room or map takes a moment to open, and the learner may go another way meanwhile. A late opening must not pull
 * them back, or say it failed on a page they have left (Astra, PR 641). Take `stillWanted()` when the key is pressed,
 * and ask it again after every wait. It says no once `callOff()` runs, `place` changes, or the key's component goes. */
export function useStillWanted(place?: unknown) {
	const moves = useRef(0);
	const callOff = () => { moves.current += 1; };
	useEffect(() => callOff, [place]);
	const stillWanted = () => {
		const from = moves.current;
		return () => moves.current === from;
	};
	return { stillWanted, callOff };
}
