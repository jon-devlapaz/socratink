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

/** A door as a curve that leaves its room straight up and comes into the next room straight from below. The last
 * stretch runs up under the room's name, where the name's paper hides it, so a door never cuts across a name (screen
 * critique fix 5). `x` is 0 to 100 across the width, `y` is pixels down. */
export function doorPath(from: { x: number; y: number }, to: { x: number; y: number }): string {
	const middle = (from.y + to.y) / 2;
	return `M ${from.x} ${from.y} C ${from.x} ${middle} ${to.x} ${middle} ${to.x} ${to.y}`;
}

export type LegendKey = 'here' | 'due' | 'open' | 'cleared' | 'later' | 'fogged' | 'help' | 'trail';

type LegendRoom = { id: string; state: 'cleared' | 'open' | 'later' | 'fogged'; here: boolean; visited: boolean; helped: boolean; title?: string };

/** The marks this map draws, and only those, in the order a learner reads the map: where they are, what to do next,
 * then what is done and what waits (screen critique fix 6). A key for a mark the map does not show is one more thing to read. */
export function legendKeys(view: { rooms: readonly LegendRoom[]; doors: MapView['doors'] }, due: ReadonlySet<string>): LegendKey[] {
	const byId = new Map(view.rooms.map((room) => [room.id, room]));
	// The room the learner is in draws as the bullseye, not as its open or later ring.
	const drawn = (state: LegendRoom['state']) => view.rooms.some((room) => room.state === state && !(room.here && state !== 'cleared'));
	const shown: Record<LegendKey, boolean> = {
		here: view.rooms.some((room) => room.here && room.state !== 'cleared'),
		due: view.rooms.some((room) => due.has(room.id)),
		open: drawn('open'),
		cleared: drawn('cleared'),
		later: drawn('later'),
		fogged: drawn('fogged'),
		help: view.rooms.some((room) => room.helped && room.title !== undefined),
		trail: view.doors.some((door) => byId.get(door.from)?.visited && byId.get(door.to)?.visited && byId.get(door.to)?.state !== 'fogged'),
	};
	return (Object.keys(shown) as LegendKey[]).filter((key) => shown[key]);
}
