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

/** Where a room sits in its row and where its name goes (map cards build, 2026-12-14): one room in a row sits in the
 * middle with its name to the right; two sit at 40% and 60% with their names facing out; three or more share the row
 * evenly, names under their stones. `x` runs 0 to 100 across the width; `count` is the rooms in the row. */
export type Place = { id: string; row: number; x: number; side: 'below' | 'left' | 'right'; count: number };

export function placeRooms(view: Parameters<typeof layoutMap>[0]): Place[] {
	const rows = new Map<number, string[]>();
	for (const room of layoutMap(view).rooms) rows.set(room.row, [...(rows.get(room.row) ?? []), room.id]);
	return [...rows].flatMap(([row, ids]) => ids.map((id, index): Place => {
		const count = ids.length;
		if (count >= 3) return { id, row, x: ((index + 0.5) / count) * 100, side: 'below', count };
		if (count === 2) return { id, row, x: index === 0 ? 40 : 60, side: index === 0 ? 'left' : 'right', count };
		return { id, row, x: 50, side: 'right', count };
	}));
}

/** One row of the drawn map, in pixels: the stones' centre line, how far the row's tallest name reaches below it, and
 * the stretches across the width its rooms cover, stone and name. */
export type DrawnRow = { y: number; below: number; spans: readonly (readonly [number, number])[] };

/** Half a stone: doors enter a stone at its top edge. */
const stoneHalf = 14;

/** A door drawn down from the upper room to the lower one (map cards build, 2026-12-14). It leaves the upper stone
 * straight down, behind that room's own name, turns in the strip between the rows, and enters the lower stone straight
 * from above. A row it skips is crossed at the free gap nearest the door's line, so a door never runs under a stone or
 * a name that is not one of its ends. Drawn from the upper stone, doors into one room share its stem in step. */
export function routeDoor(rows: readonly DrawnRow[], width: number, upper: { row: number; x: number }, lower: { row: number; x: number }): string {
	const at = new Map([[upper.row, upper.x], [lower.row, lower.x]]);
	for (let row = upper.row + 1; row < lower.row; row += 1) {
		at.set(row, freeX(rows[row]!.spans, width, upper.x + ((lower.x - upper.x) * (row - upper.row)) / (lower.row - upper.row)));
	}
	const parts = [`M ${px(upper.x)} ${px(rows[upper.row]!.y)}`];
	for (let row = upper.row; row < lower.row; row += 1) {
		const top = rows[row]!.y + rows[row]!.below;
		const bottom = rows[row + 1]!.y - stoneHalf;
		const middle = (top + bottom) / 2;
		const from = at.get(row)!;
		const to = at.get(row + 1)!;
		const end = row + 1 === lower.row ? rows[row + 1]!.y : rows[row + 1]!.y + rows[row + 1]!.below;
		parts.push(`L ${px(from)} ${px(top)} C ${px(from)} ${px(middle)} ${px(to)} ${px(middle)} ${px(to)} ${px(bottom)} L ${px(to)} ${px(end)}`);
	}
	return parts.join(' ');
}

/** The x nearest `want` where a door can cross a row without touching what its rooms cover, `pad` clear of it. The
 * door keeps 10px from a gap's edges; a gap narrower than 40px is crossed at its middle. */
export function freeX(spans: readonly (readonly [number, number])[], width: number, want: number, pad = 8): number {
	const taken = spans.map(([left, right]) => [left - pad, right + pad] as const).sort((a, b) => a[0] - b[0]);
	const gaps: [number, number][] = [];
	let from = 0;
	for (const [left, right] of taken) {
		if (left > from) gaps.push([from, left]);
		from = Math.max(from, right);
	}
	if (from < width) gaps.push([from, width]);
	if (gaps.length === 0) return want;
	const distance = ([left, right]: [number, number]) => (want >= left && want <= right ? 0 : Math.min(Math.abs(want - left), Math.abs(want - right)));
	const [left, right] = gaps.reduce((best, gap) => (distance(gap) < distance(best) ? gap : best));
	if (right - left < 40) return px((left + right) / 2);
	return px(Math.min(Math.max(want, left + 10), right - 10));
}

const px = (value: number) => Math.round(value * 10) / 10;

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
