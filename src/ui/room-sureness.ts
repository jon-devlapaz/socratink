import type { MapView } from '../learning/skill-map-view.ts';

/** How sure Socratink is of the learner in the room they are working on, 0 to 1, or nothing
 * before the conversation has a map or a room. */
export function roomSureness(view: MapView | undefined): number | undefined {
	return view?.rooms.find((room) => room.here)?.sureness;
}

/** The paper saturates toward one hue as sureness grows (stage-tint.css). No room, no tint. */
export function showRoomSureness(root: HTMLElement, sureness: number | undefined) {
	if (sureness === undefined) root.style.removeProperty('--room-sure');
	else root.style.setProperty('--room-sure', String(sureness));
}
