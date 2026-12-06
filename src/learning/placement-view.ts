/** What the learner sees of placement (curated maps): one mark per asked room, the result in plain
 * words, and the room to start in. Pure, and shared by the server's reply and the Home page. */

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

export const placementMarkWords: Record<PlacementMark, string> = {
	solid: 'you have this', partly: 'half there', new: 'new to you', unchecked: 'not checked' };

/** The first asked room that is not solid, or the room after them when all are. Never past the last room. */
export function suggestedStart(marks: readonly PlacementMark[], rooms: number): number {
	const gap = marks.findIndex((mark) => mark !== 'solid');
	return Math.min(gap < 0 ? marks.length : gap, rooms - 1);
}

/** The headline of the result: what they have, then the room they start in and why, such as "You have
 * Base case. Recursive step is new to you." A miss is named, never left out for the good news. */
export function placementHeadline(titles: readonly string[], marks: readonly PlacementMark[]): string {
	if (marks.length === 0) return 'Start at the beginning.';
	const of = (kind: PlacementMark) => titles.filter((_, index) => marks[index] === kind);
	const solid = of('solid');
	if (solid.length === marks.length) return `You have ${list(solid)}. On to what comes next.`;
	if (!solid.length && marks.every((mark) => mark === 'new')) return 'All of this is new to you. Good place to start.';
	if (!solid.length && marks.every((mark) => mark !== 'partly')) return 'We could not check your answers. Start at the beginning.';
	const start = suggestedStart(marks, marks.length);
	const why = `${titles[start]} ${{ new: 'is new to you', partly: 'is half there', unchecked: 'is not checked yet', solid: '' }[marks[start]!]}.`;
	if (solid.length) return `You have ${list(solid)}. ${why}`;
	const partly = of('partly');
	if (marks[start] === 'partly') return `${list(partly)} ${partly.length === 1 ? 'is' : 'are'} half there.`;
	return `${why}${partly.length ? ` ${partly[0]} is half there.` : ''}`;
}

/** The learner's first message in the conversation "Begin with" opens: their own words, sent for them,
 * so the tutor's first turn is about that room. */
export function beginOpener(topic: string, room: { title: string; canDo: string }): string {
	const canDo = room.canDo.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
	return `I want to start with "${room.title}" on my ${topic} map. By the end I want to ${canDo}.`;
}

function list(titles: readonly string[]): string {
	return titles.length < 2 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}
