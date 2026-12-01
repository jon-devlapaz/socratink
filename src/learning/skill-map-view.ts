import { deriveMap, type Check, type SkillMap } from './skill-map.ts';

/** What the learner's map page shows (#290 slice 2): each room's derived state, never a
 * level the model set. A fogged room is past the frontier, so its name and level stay
 * hidden. Only judged checks feed it; reveals do not carry a room yet. */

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
	level?: number;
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
	const visited = new Set(derived.trail.map((visit) => visit.roomId));
	const rooms = derived.rooms.map((room): RoomView => {
		// A room the learner already answered in is no longer fog to them, even if it opened nothing.
		const fogged = room.fogged && !visited.has(room.id);
		const state = room.cleared ? 'cleared' : room.open ? 'open' : fogged ? 'fogged' : 'later';
		const shared = { id: room.id, goal: room.goal, state, here: derived.here === room.id,
			visited: visited.has(room.id), helped: room.helped } as const;
		// The goal stays named: the learner should always see where the way leads.
		if (state === 'fogged' && !room.goal) return shared;
		return { ...shared, title: room.title, canDo: room.canDo, level: room.level };
	});
	return { goal: map.goal, targetLevel: map.targetLevel, clearedCount: derived.clearedCount, rooms,
		doors: map.doors.map(({ from, to }) => ({ from, to })), otherBranches: map.otherBranches ?? [] };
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
