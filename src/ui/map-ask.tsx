import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchSkillMap } from './client/skill-map.ts';

/** A message that asks for the map and nothing else. A bare "map" is not one: it can be the answer to a question. */
export const asksForMap = (text: string) => /^(?:please\s+)?(?:(?:can|could|may) (?:you|i)\s+)?(?:open|show|see|view|go to|back to)\s+(?:me\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?[.!?]*$/iu.test(text.trim());

/** The app's own answer to that, over the writing box, where it is in view however long the chat is. The map belongs to the app, so the tutor
 * is not asked: nothing is sent, the question that is open stays open, and it is no help (Jon, 2026-12-29). With no map read yet it looks
 * for one, so "no map" is only said of a chat that has none. What it reads goes to the page (`onRead`), which alone says whether there is a map:
 * the button shows only when the map can open. */
export function MapAnswer({ conversationId, hasMap, onRead, onOpen }: { conversationId: string; hasMap: boolean; onRead: (found: Awaited<ReturnType<typeof fetchSkillMap>>) => void; onOpen: (event: { currentTarget: EventTarget | null }) => void }) {
	const [words, setWords] = useState('Looking for your map…');
	const read = useRef(onRead);
	read.current = onRead;
	useEffect(() => {
		if (hasMap) return;
		let active = true;
		fetchSkillMap(conversationId).then((found) => {
			if (!active) return;
			read.current(found);
			if (!found || found === 'off') setWords('This chat has no map.');
		}, () => { if (active) setWords('Your map could not load. Check your connection and ask again.'); });
		return () => { active = false; };
	}, [conversationId, hasMap]);
	return hasMap ? <Button type="button" variant="link" className="turn-map-open" onClick={onOpen}>Open your map</Button> : words;
}
