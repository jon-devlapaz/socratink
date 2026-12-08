import type { MapView } from '../learning/skill-map-view.ts';

type Placed = { id: string; row: number; x: number };

/** A layered layout: foundations on the bottom row, each room one row above its highest
 * prerequisite. Every room leads to the goal, so the goal is alone on the top row. Rooms in a row sit near the rooms they need,
 * so doors cross as little as a single pass allows. `x` runs 0 to 100 across the width. */
export function layoutMap(view: { rooms: readonly { id: string }[]; doors: MapView['doors'] }): { rows: number; rooms: Placed[] } {
	const order = new Map(view.rooms.map((room, index) => [room.id, index]));
	const needs = (id: string) => view.doors.filter((door) => door.to === id).map((door) => door.from);
	const depth = new Map<string, number>();
	const depthOf = (id: string): number => {
		const known = depth.get(id);
		if (known !== undefined) return known;
		const value = Math.max(-1, ...needs(id).map(depthOf)) + 1;
		depth.set(id, value);
		return value;
	};
	const top = Math.max(0, ...view.rooms.map((room) => depthOf(room.id)));
	const x = new Map<string, number>();
	const placed: Placed[] = [];
	for (let layer = 0; layer <= top; layer += 1) {
		const ids = view.rooms.map((room) => room.id).filter((id) => depthOf(id) === layer);
		const pull = (id: string) => {
			const below = needs(id).map((from) => x.get(from)).filter((value) => value !== undefined);
			return below.length ? below.reduce((sum, value) => sum + value, 0) / below.length : order.get(id)!;
		};
		if (layer > 0) ids.sort((a, b) => pull(a) - pull(b) || order.get(a)! - order.get(b)!);
		ids.forEach((id, index) => {
			x.set(id, ((index + 1) / (ids.length + 1)) * 100);
			placed.push({ id, row: top - layer, x: x.get(id)! });
		});
	}
	return { rows: top + 1, rooms: placed.sort((a, b) => a.row - b.row || a.x - b.x) };
}
