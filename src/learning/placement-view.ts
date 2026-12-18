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
	solid: 'looks solid', partly: 'partly there', new: 'new to you', unchecked: 'not checked' };

/** The first asked room that is not solid, or the room after them when all are. Never past the last room. */
export function suggestedStart(marks: readonly PlacementMark[], rooms: number): number {
	const gap = marks.findIndex((mark) => mark !== 'solid');
	return Math.min(gap < 0 ? marks.length : gap, rooms - 1);
}

/** The headline of the result: what looks solid, then the room they start in and why, such as "Base
 * case looks solid. Recursive step is new to you." A miss is named, never left out for the good news.
 * One answer in a sitting is not learning (PEDAGOGY.md), so a right answer "looks solid": never "you have". */
export function placementHeadline(titles: readonly string[], marks: readonly PlacementMark[]): string {
	if (marks.length === 0) return 'Start at the beginning.';
	const of = (kind: PlacementMark) => titles.filter((_, index) => marks[index] === kind);
	const solid = of('solid');
	if (solid.length === marks.length) return `${looksSolid(solid)} On to what comes next.`;
	if (!solid.length && marks.every((mark) => mark === 'new')) return 'All of this is new to you. Good place to start.';
	if (!solid.length && marks.every((mark) => mark === 'unchecked')) return 'Socratink could not check your answers. Start at the beginning.';
	if (!solid.length && marks.every((mark) => mark !== 'partly')) {
		// Some new, some not checked: name only the rooms that were not checked, so one failed check does not
		// read as if every answer failed. The room they start in comes first.
		const fresh = of('new');
		const isNew = `${list(fresh)} ${fresh.length === 1 ? 'is' : 'are'} new to you.`;
		const failed = `Socratink could not check ${list(of('unchecked'))}.`;
		return marks[0] === 'unchecked' ? `${failed} ${isNew}` : `${isNew} ${failed}`;
	}
	const start = suggestedStart(marks, marks.length);
	const why = `${titles[start]} ${{ new: 'is new to you', partly: 'is partly there', unchecked: 'is not checked yet', solid: '' }[marks[start]!]}.`;
	if (solid.length) return `${looksSolid(solid)} ${why}`;
	const partly = of('partly');
	if (marks[start] === 'partly') return `${list(partly)} ${partly.length === 1 ? 'is' : 'are'} partly there.`;
	return `${why}${partly.length ? ` ${partly[0]} is partly there.` : ''}`;
}

/** The goal line a begun room shows under its title (room-opening.tsx). */
export function goalLine(canDo: string): string {
	return `By the end you can ${canDo.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '')}.`;
}

/** "Base case looks solid." or "Base case and Call stack look solid." */
const looksSolid = (titles: readonly string[]) => `${list(titles)} ${titles.length === 1 ? 'looks' : 'look'} solid.`;

function list(titles: readonly string[]): string {
	return titles.length < 2 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}
