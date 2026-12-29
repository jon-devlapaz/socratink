import { useContext, useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { OpenSkillMap } from './chat-markdown.tsx';

/** A message that asks for the map and nothing else. A bare "map" is not one: it can be the answer to a question. */
export const asksForMap = (text: string) => /^(?:please\s+)?(?:(?:can|could|may) (?:you|i)\s+)?(?:open|show|see|view|go to|back to)\s+(?:me\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?[.!?]*$/iu.test(text.trim());

/** The app's own answer to that. The map belongs to the app, so the tutor is not asked: nothing is sent, the question that is open stays
 * open, and it is no help (Jon, 2026-12-29). */
export function MapAsk() {
	const openMap = useContext(OpenSkillMap);
	const key = useRef<HTMLButtonElement>(null);
	useEffect(() => { key.current?.focus(); }, []);
	return <div className="turn" role="status">
		{typeof openMap === 'function'
			? <p><Button ref={key} type="button" variant="link" className="turn-map-open" onClick={openMap}>Open your map</Button></p>
			: <p>This chat has no map.</p>}
	</div>;
}
