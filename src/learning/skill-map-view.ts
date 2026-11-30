import { deriveMap, type Check, type SkillMap } from './skill-map.ts';

/** What the learner's map page shows (#290 slice 2): each room's derived state, never a
 * level the model set. A fogged room is past the frontier, so its name and level stay
 * hidden. Only judged checks feed it; reveals do not carry a room yet. */

type RoomView = {
	id: string;
	goal: boolean;
	state: 'cleared' | 'open' | 'locked' | 'fogged';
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

export function mapView(map: SkillMap, checks: readonly Check[]): MapView {
	const derived = deriveMap(map, checks, []);
	const visited = new Set(derived.trail.map((visit) => visit.roomId));
	const rooms = derived.rooms.map((room): RoomView => {
		// A room the learner already answered in is no longer fog to them, even if it opened nothing.
		const fogged = room.fogged && !visited.has(room.id);
		const state = room.cleared ? 'cleared' : room.open ? 'open' : fogged ? 'fogged' : 'locked';
		const shared = { id: room.id, goal: room.goal, state, here: derived.here === room.id,
			visited: visited.has(room.id), helped: room.helped } as const;
		// The goal stays named: the learner should always see where the way leads.
		if (state === 'fogged' && !room.goal) return shared;
		return { ...shared, title: room.title, canDo: room.canDo, level: room.level };
	});
	return { goal: map.goal, targetLevel: map.targetLevel, clearedCount: derived.clearedCount, rooms,
		doors: map.doors.map(({ from, to }) => ({ from, to })), otherBranches: map.otherBranches ?? [] };
}
