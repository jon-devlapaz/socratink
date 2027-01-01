/** What the learner sees of placement (curated maps): one mark per asked room, and
 * the room to start in. Pure. */

const homePrefix = 'curated-';

/** The conversation that holds a learner's copy of a curated map: one per learner and topic, so a second
 * visit to the library continues the same map. It holds the map and placement checks, never messages. */
export function curatedHomeId(userId: string, topicId: string): string {
	return `${userId}:${homePrefix}${topicId}`;
}

/** The topic id a curated home conversation names, if the id is one. */
export function curatedHomeTopic(conversationId: string): string | undefined {
	const name = conversationId.slice(conversationId.indexOf(':') + 1);
	return name.startsWith(homePrefix) ? name.slice(homePrefix.length) : undefined;
}

/** `solid`: every key idea. `partly`: some. `new`: none, or "I don't know yet". `unchecked`: no grade
 * came back, so the room counts as not checked and never as wrong. */
export type PlacementMark = 'solid' | 'partly' | 'new' | 'unchecked';

/** The first asked room that is not solid, or the room after them when all are. Never past the last room. */
export function suggestedStart(marks: readonly PlacementMark[], rooms: number): number {
	const gap = marks.findIndex((mark) => mark !== 'solid');
	return Math.min(gap < 0 ? marks.length : gap, rooms - 1);
}

/** The goal line a begun room shows under its title (room-opening.tsx). */
export function goalLine(canDo: string): string {
	return `By the end you can ${canDo.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '')}.`;
}
