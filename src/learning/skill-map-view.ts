import { nextCheckAt } from './check-schedule.ts';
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
	/** When to try this room again without help, as an ISO time (check-schedule.ts). */
	nextCheckAt?: string;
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

/** `here` names the room a conversation started from this map is in (skill-map-route.ts). Without it,
 * "here" is the room of the map's latest answer. */
export function mapView(map: SkillMap, checks: readonly Check[], here?: string): MapView {
	const derived = deriveMap(map, checks, []);
	const hereId = here && map.rooms.some((room) => room.id === here) ? here : derived.here;
	const standing = latestJudgments([...checks].sort((a, b) => a.turn - b.turn));
	const visited = new Set(derived.trail.map((visit) => visit.roomId));
	const rooms = derived.rooms.map((room): RoomView => {
		// A room the learner already answered in, or chose to begin in, is no longer fog to them, even if it opened nothing.
		const fogged = room.fogged && !visited.has(room.id) && room.id !== hereId;
		const state = room.cleared ? 'cleared' : room.open ? 'open' : fogged ? 'fogged' : 'later';
		const shared = { id: room.id, goal: room.goal, state, here: hereId === room.id,
			visited: visited.has(room.id), helped: room.helped } as const;
		// The goal stays named: the learner should always see where the way leads.
		if (state === 'fogged' && !room.goal) return shared;
		const answers = standing.filter((check) => check.roomId === room.id);
		return { ...shared, title: room.title, canDo: room.canDo, marks: answers.map(markOf),
			...(answers.length ? { lastTried: answers.map((check) => check.at).sort().at(-1)!, nextCheckAt: nextCheckAt(answers) } : {}) };
	});
	return { goal: map.goal, targetLevel: map.targetLevel, clearedCount: derived.clearedCount, rooms,
		doors: map.doors.map(({ from, to }) => ({ from, to })), otherBranches: map.otherBranches ?? [] };
}

export function markOf(check: Check): Mark {
	if (check.aided) return 'helped';
	return check.result === 'correct' ? 'own' : check.result === 'partial' ? 'partly' : 'notYet';
}

export const markWords: Record<Mark, string> = { own: 'on your own', partly: 'partly there', helped: 'with help', notYet: 'not there yet' };

/** One plain sentence for a room's answers, such as "3 answers: 2 on your own, 1 with help." */
export function evidenceSentence(marks: readonly Mark[] | undefined): string {
	if (!marks?.length) return 'No answers here yet.';
	return `${marks.length === 1 ? '1 answer' : `${marks.length} answers`}: ${evidenceCounts(marks)}.`;
}

/** The counts alone, such as "2 on your own, 1 with help", for the room details beside the marks. */
export function evidenceCounts(marks: readonly Mark[]): string {
	return (['own', 'partly', 'helped', 'notYet'] as const).flatMap((mark) => {
		const count = marks.filter((each) => each === mark).length;
		return count ? [`${count} ${markWords[mark]}`] : [];
	}).join(', ');
}

/** The page title: the goal room's short name, not the drafted goal sentence, which can run to 200
 * characters and filled a phone screen in the first dogfood run. */
export function mapTitle(view: MapView): string {
	return view.rooms.find((room) => room.goal)?.title ?? view.goal;
}

/** Rooms whose next check has come, so the learner tries them before rereading anything. */
export function dueRooms(view: MapView, now: number): MapView['rooms'] {
	return view.rooms.filter((room) => room.title && room.nextCheckAt && Date.parse(room.nextCheckAt) <= now);
}

/** The room the map page opens on: a room due for a check before the room the learner is in, because
 * the spaced check is what the map is for when a learner comes back (critique 2026-12-06). */
export function startRoom(view: MapView, now: number): string | undefined {
	return dueRooms(view, now)[0]?.id ?? view.rooms.find((room) => room.here)?.id;
}

/** One line under the title. A room due for a check leads, because trying to recall beats rereading.
 * Otherwise the room the learner is working on, so a new map reads as a step, not "0 of 5 rooms
 * cleared" (skeptic sim, 2026-12-03). The count shows once a room is cleared. */
export function mapSummary(view: MapView, now: number): string {
	const due = dueRooms(view, now);
	const here = view.rooms.find((room) => room.here && room.title);
	const next = view.rooms.find((room) => room.state === 'open' && room.title);
	return [due.length ? `Ready to check: ${names(due.map((room) => room.title!))}. Try ${due.length === 1 ? 'it' : 'them'} without help.`
		: here ? `Working on ${here.title}.` : next ? `Start with ${next.title}.` : '',
		view.clearedCount === 0 ? '' : `${view.clearedCount} of ${view.rooms.length} rooms cleared.`].filter(Boolean).join(' ');
}

/** The learner's first message in a conversation started from a room: their own words, shown in the
 * composer to edit or send, so the tutor learns the room the way it learns any topic. */
export function practiceOpener(view: MapView, room: { title?: string; canDo?: string }): string {
	return `I want to practice "${room.title}" from my map for ${mapTitle(view)}. By the end I want to ${lowerFirst(room.canDo ?? '')}.`;
}

function lowerFirst(text: string): string {
	return text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
}

/** What just changed on the map between two reads, shown on that room beside the conversation so an
 * answer's mark and a cleared room land as they happen (2026-12-03 tester: "know immediately if your
 * answers are right"). It uses the map page's own words, never right or wrong: the grader is unproven,
 * so a wrong mark costs a label, not a false verdict. A cleared room wins over a new mark. */
export type MapNews = { roomId: string; text: string };

export function mapNews(before: MapView, after: MapView): MapNews | undefined {
	const was = new Map(before.rooms.map((room) => [room.id, room]));
	const cleared = after.rooms.find((room) => room.state === 'cleared' && was.get(room.id)?.state !== 'cleared');
	if (cleared) return { roomId: cleared.id, text: 'Cleared' };
	const answered = after.rooms.filter((room) => (room.marks?.length ?? 0) > (was.get(room.id)?.marks?.length ?? 0));
	const latest = answered.find((room) => room.here) ?? answered[0];
	const mark = latest?.marks?.at(-1);
	return latest?.title && mark ? { roomId: latest.id, text: `Last answer: ${markWords[mark]}` } : undefined;
}

export function names(titles: string[]): string {
	return titles.length < 2 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}
