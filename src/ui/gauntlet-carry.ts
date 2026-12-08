import { listeners, type Carry } from '../learning/gauntlet.ts';

/** Where this browser keeps a learner's gauntlet progress on one topic. The gauntlet page writes it; a map
 * room with the same id as a topic reads it to show gold (src/ui/skill-map.tsx). */
export const gauntletKey = (topic: string, userId: string) => `socratink-gauntlet-${topic}-${userId}`;

export function loadCarry(key: string): Carry {
	try {
		const value = JSON.parse(localStorage.getItem(key) ?? '{}') as unknown;
		if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
		return Object.fromEntries(Object.entries(value).filter(([index, at]) => listeners[Number(index)] && typeof at === 'number')) as Carry;
	} catch {
		return {};
	}
}
