import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { fetchSkillMap } from './client/skill-map.ts';

/** A message that asks for the map and nothing else. A bare "map" is not one: it can be the answer to a question. */
export const asksForMap = (text: string) => /^(?:please\s+)?(?:(?:can|could|may) (?:you|i)\s+)?(?:open|show|see|view|go to|back to)\s+(?:me\s+)?(?:(?:my|the|your)\s+)?map(?:\s+please)?[.!?]*$/iu.test(text.trim());

/** The app's own answer to that, over the writing box, where it is in view however long the chat is. The map belongs to the app, so the tutor
 * is not asked: nothing is sent, the question that is open stays open, and it is no help (Jon, 2026-12-29). `onOpen` is set once the page has
 * read a map. Until then the map is looked for here, so "no map" is only said of a chat that has none. */
export function MapAnswer({ conversationId, hasMap, onOpen }: { conversationId?: string; hasMap: boolean; onOpen: () => void }) {
	const [looked, setLooked] = useState<'looking' | 'found' | 'none' | 'failed'>('looking');
	useEffect(() => {
		if (hasMap || !conversationId) return;
		let active = true;
		fetchSkillMap(conversationId).then((map) => { if (active) setLooked(map && map !== 'off' ? 'found' : 'none'); }, () => { if (active) setLooked('failed'); });
		return () => { active = false; };
	}, [conversationId, hasMap]);
	if (hasMap || looked === 'found') return <Button type="button" variant="link" className="turn-map-open" onClick={onOpen}>Open your map</Button>;
	return looked === 'looking' ? 'Looking for your map…' : looked === 'none' ? 'This chat has no map.' : 'Your map could not load. Check your connection and ask again.';
}
