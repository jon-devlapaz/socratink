import { deriveMap, latestJudgments, type Check, type SkillMap } from './skill-map.ts';

/** What the learner's map page shows (#290 slice 2): each room's derived state and the evidence
 * behind it. Levels stay out of the page until the grader passes its gold bar: a learner sees what
 * they did in a room, never a 0 to 5 score we cannot yet stand behind. A fogged room is past the
 * frontier, so its name and evidence stay hidden. */

/** One mark per standing answer, oldest first: on their own, partly right, with help, or not yet. */
export type Mark = 'own' | 'partly' | 'helped' | 'notYet';

type RoomView = {
	id: string;
	goal: boolean;
	state: 'cleared' | 'open' | 'later' | 'fogged';
	here: boolean;
	/** On the learner's trail: a room they answered a question in. */
	visited: boolean;
	helped: boolean;
	title?: string;
	canDo?: string;
	marks?: Mark[];
	/** When the learner last answered here, as an ISO time. */
	lastTried?: string;
};

export type MapView = {
	goal: string;
	targetLevel: 4 | 5;
	clearedCount: number;
	rooms: RoomView[];
	/** `from` is required by `to`. */
	doors: { from: string; to: string }[];
	otherBranches: string[];
};

/** One row of the learner's "Your maps" list (saved maps, slice A). The id is the map's own conversation. */
export type MapListing = { id: string; title: string; cleared: number; rooms: number; lastActiveAt: string };

export function mapView(map: SkillMap, checks: readonly Check[]): MapView {
	const derived = deriveMap(map, checks, []);
	const standing = latestJudgments([...checks].sort((a, b) => a.turn - b.turn));
	const visited = new Set(derived.trail.map((visit) => visit.roomId));
	const rooms = derived.rooms.map((room): RoomView => {
		// A room the learner already answered in is no longer fog to them, even if it opened nothing.
		const fogged = room.fogged && !visited.has(room.id);
		const state = room.cleared ? 'cleared' : room.open ? 'open' : fogged ? 'fogged' : 'later';
		const shared = { id: room.id, goal: room.goal, state, here: derived.here === room.id,
			visited: visited.has(room.id), helped: room.helped } as const;
		// The goal stays named: the learner should always see where the way leads.
		if (state === 'fogged' && !room.goal) return shared;
		const answers = standing.filter((check) => check.roomId === room.id);
		return { ...shared, title: room.title, canDo: room.canDo, marks: answers.map(markOf),
			...(answers.length ? { lastTried: answers.map((check) => check.at).sort().at(-1)! } : {}) };
	});
	return { goal: map.goal, targetLevel: map.targetLevel, clearedCount: derived.clearedCount, rooms,
		doors: map.doors.map(({ from, to }) => ({ from, to })), otherBranches: map.otherBranches ?? [] };
}

function markOf(check: Check): Mark {
	if (check.aided) return 'helped';
	return check.result === 'correct' ? 'own' : check.result === 'partial' ? 'partly' : 'notYet';
}

const markWords: Record<Mark, string> = { own: 'on your own', partly: 'partly there', helped: 'with help', notYet: 'not there yet' };

/** One plain sentence for a room's answers, such as "3 answers: 2 on your own, 1 with help." */
export function evidenceSentence(marks: readonly Mark[] | undefined): string {
	if (!marks?.length) return 'No answers here yet.';
	const parts = (['own', 'partly', 'helped', 'notYet'] as const).flatMap((mark) => {
		const count = marks.filter((each) => each === mark).length;
		return count ? [`${count} ${markWords[mark]}`] : [];
	});
	return `${marks.length === 1 ? '1 answer' : `${marks.length} answers`}: ${parts.join(', ')}.`;
}

/** The page title: the goal room's short name, not the drafted goal sentence, which can run to 200
 * characters and filled a phone screen in the first dogfood run. */
export function mapTitle(view: MapView): string {
	return view.rooms.find((room) => room.goal)?.title ?? view.goal;
}

/** One line under the title. Checked rooms count too, so four answers never read as "nothing yet". */
export function mapSummary(view: MapView): string {
	const checked = view.rooms.filter((room) => room.visited && room.state !== 'cleared').length;
	const open = view.rooms.filter((room) => room.state === 'open').length;
	return [`${view.clearedCount} of ${view.rooms.length} rooms cleared.`,
		checked === 0 ? '' : checked === 1 ? '1 more checked.' : `${checked} more checked.`,
		open === 0 ? '' : open === 1 ? 'One door is open.' : `${open} doors are open.`].filter(Boolean).join(' ');
}

/** The learner's first message in a conversation started from a room: their own words, shown in the
 * composer to edit or send, so the tutor learns the room the way it learns any topic. */
export function practiceOpener(view: MapView, room: { title?: string; canDo?: string }): string {
	return `I want to practice "${room.title}" from my map for ${mapTitle(view)}. By the end I want to ${lowerFirst(room.canDo ?? '')}.`;
}

function lowerFirst(text: string): string {
	return text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
}

/** One line for what just changed on the map between two reads, shown beside the conversation so
 * an answer's mark and a cleared room land as they happen (2026-12-03 tester: "know immediately if
 * your answers are right"). A cleared room wins over a new mark. Nothing changed gives undefined. */
export function mapNews(before: MapView, after: MapView): string | undefined {
	const was = new Map(before.rooms.map((room) => [room.id, room]));
	const cleared = after.rooms.filter((room) => room.state === 'cleared' && was.get(room.id)?.state !== 'cleared');
	if (cleared.length) {
		const opened = after.rooms.filter((room) => room.state === 'open' && was.get(room.id)?.state !== 'open' && room.title);
		const doors = opened.length === 0 ? '' : ` New ${opened.length === 1 ? 'door' : 'doors'}: ${joinNames(opened.map((room) => room.title!))}.`;
		return `${joinNames(cleared.map((room) => room.title ?? 'A room'))} cleared.${doors}`;
	}
	const answered = after.rooms.filter((room) => (room.marks?.length ?? 0) > (was.get(room.id)?.marks?.length ?? 0));
	const latest = answered.find((room) => room.here) ?? answered[0];
	const mark = latest?.marks?.at(-1);
	return latest?.title && mark ? `Last answer in ${latest.title}: ${markWords[mark]}.` : undefined;
}

function joinNames(names: string[]): string {
	return names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}
