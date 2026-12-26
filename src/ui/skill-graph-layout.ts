/** Where the skill graph's ideas sit. Two drawings of the same links: a loose graph that reads left to right on a wide
 * screen, and one vertical path on a phone. Both are pure and give the same answer every time. */
export type GraphNode = { id: string; leansOn: readonly string[] };
/** A name's size as the page draws it, in pixels. */
export type Size = { width: number; height: number };
/** `side` is where the name sits beside its idea. */
export type Spot = { x: number; y: number; side: Side };
type Side = 'below' | 'above' | 'right' | 'left';
const sides: readonly Side[] = ['below', 'above', 'right', 'left'];
export type Box = { left: number; top: number; right: number; bottom: number };
type Point = { x: number; y: number };

/** From an idea's centre to the near edge of its name. */
const nameGap = 16;
const nodeReach = 14;

export function nameBox(spot: Spot, size: Size): Box {
	const across = spot.side === 'right' ? nameGap + size.width / 2 : spot.side === 'left' ? -nameGap - size.width / 2 : 0;
	const down = spot.side === 'below' ? nameGap + size.height / 2 : spot.side === 'above' ? -nameGap - size.height / 2 : 0;
	const x = spot.x + across;
	const y = spot.y + down;
	return { left: x - size.width / 2, right: x + size.width / 2, top: y - size.height / 2, bottom: y + size.height / 2 };
}

/** An idea and its name together. */
function ideaBox(spot: Spot, size: Size): Box {
	const name = nameBox(spot, size);
	return {
		left: Math.min(name.left, spot.x - nodeReach), right: Math.max(name.right, spot.x + nodeReach),
		top: Math.min(name.top, spot.y - nodeReach), bottom: Math.max(name.bottom, spot.y + nodeReach),
	};
}

/** Ideas in an order that never puts one before something it leans on. After each idea comes one that leans on it, when
 * one is ready, so the phone's path runs unbroken for as long as it can. */
export function pathOrder<T extends GraphNode>(nodes: readonly T[]): T[] {
	const left = [...nodes];
	const placed: T[] = [];
	const done = new Set<string>();
	while (left.length) {
		const ready = left.filter((node) => node.leansOn.every((id) => done.has(id)));
		const last = placed.at(-1);
		const next = ready.find((node) => last && node.leansOn.includes(last.id)) ?? ready[0];
		if (!next) throw new Error('These ideas lean on each other in a circle, or on one that is missing.');
		left.splice(left.indexOf(next), 1);
		placed.push(next);
		done.add(next.id);
	}
	return placed;
}

function depths(nodes: readonly GraphNode[]): Map<string, number> {
	const depth = new Map<string, number>();
	for (const node of pathOrder(nodes)) depth.set(node.id, Math.max(-1, ...node.leansOn.map((id) => depth.get(id)!)) + 1);
	return depth;
}

/** The same numbers every run (mulberry32), so a map never rearranges itself between visits. */
function seededRandom(seed: number) {
	return () => {
		seed = (seed + 0x6d2b79f5) | 0;
		let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
		t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/** Math.hypot is many times slower, and the layout measures hundreds of thousands of distances. */
const distance = (a: Point, b: Point) => Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2);
const turn = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
const linesCross = (a: Point, b: Point, c: Point, d: Point) => turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0;

/** Whether the line from a to b passes within `pad` of a box (Liang and Barsky's clipping). */
export function lineHitsBox(a: Point, b: Point, box: Box, pad = 0): boolean {
	const left = box.left - pad;
	const right = box.right + pad;
	const top = box.top - pad;
	const bottom = box.bottom + pad;
	// Most lines are nowhere near most names, and this runs for every pair on every nudge.
	if (Math.max(a.x, b.x) <= left || Math.min(a.x, b.x) >= right || Math.max(a.y, b.y) <= top || Math.min(a.y, b.y) >= bottom) return false;
	const x = b.x - a.x;
	const y = b.y - a.y;
	const enterX = x === 0 ? 0 : ((x > 0 ? left : right) - a.x) / x;
	const leaveX = x === 0 ? 1 : ((x > 0 ? right : left) - a.x) / x;
	const enterY = y === 0 ? 0 : ((y > 0 ? top : bottom) - a.y) / y;
	const leaveY = y === 0 ? 1 : ((y > 0 ? bottom : top) - a.y) / y;
	return Math.max(0, enterX, enterY) < Math.min(1, leaveX, leaveY);
}

/** Places the graph: a few tries from different starts, and more while anything still touches a name. The one with the
 * fewest such faults wins, then the calmest. Undefined when no try leaves every name clear: there is no room for a graph. */
export function layoutGraph(nodes: readonly GraphNode[], names: ReadonlyMap<string, Size>, width: number, height: number): Map<string, Spot> | undefined {
	let best = settle(nodes, names, width, height, 1);
	for (let seed = 2; seed <= 5 || (best.faults > 0 && seed <= 24); seed += 1) {
		const next = settle(nodes, names, width, height, seed);
		if (next.faults < best.faults || (next.faults === best.faults && next.clutter < best.clutter)) best = next;
	}
	return best.faults === 0 ? best.spots : undefined;
}

/** One try, in two steps. First each idea gets a column, right of everything it leans on, and the columns are shuffled
 * until few lines cross. Then simulated annealing (Davidson and Harel, 1996) loosens the columns into a graph: nudge one
 * idea at a time and keep what makes the drawing calmer. Names count as part of the drawing, so they keep clear of each
 * other and of the lines. */
function settle(nodes: readonly GraphNode[], names: ReadonlyMap<string, Size>, width: number, height: number, seed: number) {
	const random = seededRandom(seed);
	const depth = depths(nodes);
	const columns = Math.max(1, ...depth.values());
	const index = new Map(nodes.map((node, at) => [node.id, at]));
	const links = nodes.flatMap((node, to) => node.leansOn.map((id) => [index.get(id)!, to] as const));
	const sizes = nodes.map((node) => names.get(node.id)!);
	const reach = nodes.map((_, at) => sizes[at]!.width / 2);
	const column = nodes.map((node, at) => {
		const share = depth.get(node.id)! / columns;
		return reach[at]! + share * (width - 2 * reach[at]!);
	});
	const spacing = Math.sqrt((width * height) / nodes.length);
	const step = width / (columns + 1);
	const keepIn = (at: number, spot: Spot) => {
		const box = ideaBox(spot, sizes[at]!);
		spot.x += Math.max(0, -box.left) - Math.max(0, box.right - width);
		spot.y += Math.max(0, -box.top) - Math.max(0, box.bottom - height);
	};
	const start = untangle(nodes.map((node) => depth.get(node.id)!), links, random);
	const spots = nodes.map((_, at): Spot => {
		const spot: Spot = { x: column[at]!, y: height * start[at]!, side: 'below' };
		keepIn(at, spot);
		return spot;
	});
	const boxes = spots.map((spot, at) => nameBox(spot, sizes[at]!));
	const dots = spots.map((spot) => around(spot, 20));
	const whole = spots.map((spot, at) => ideaBox(spot, sizes[at]!));
	const move = (at: number, spot: Spot) => {
		spots[at] = spot;
		boxes[at] = nameBox(spot, sizes[at]!);
		dots[at] = around(spot, 20);
		whole[at] = ideaBox(spot, sizes[at]!);
	};

	/** What one idea adds to the drawing's clutter. Everything that changes when it moves is in here. */
	const clutter = (at: number) => {
		const spot = spots[at]!;
		const box = boxes[at]!;
		// Under or over its idea is where a name looks best, so it goes beside one only to get clear of a line.
		let sum = 1.2 * ((spot.x - column[at]!) / step) ** 2 + (spot.side === 'left' || spot.side === 'right' ? 4 : 0);
		for (let other = 0; other < spots.length; other += 1) {
			if (other === at) continue;
			const there = spots[other]!;
			const away = Math.max(8, distance(spot, there));
			sum += 0.5 * (spacing / away) ** 2;
			const across = Math.min(whole[at]!.right, whole[other]!.right) - Math.max(whole[at]!.left, whole[other]!.left) + 16;
			const down = Math.min(whole[at]!.bottom, whole[other]!.bottom) - Math.max(whole[at]!.top, whole[other]!.top) + 12;
			if (across > 0 && down > 0) sum += 30 + Math.min(across, down);
		}
		for (let one = 0; one < links.length; one += 1) {
			const from = links[one]![0];
			const to = links[one]![1];
			const a = spots[from]!;
			const b = spots[to]!;
			const mine = from === at || to === at;
			if (mine) {
				sum += (distance(a, b) / spacing - 0.9) ** 2;
				const forward = b.x - a.x;
				if (forward < 40) sum += 12 + (40 - forward) / 4;
				for (let other = 0; other < spots.length; other += 1) {
					if (other === at) continue;
					if (lineHitsBox(a, b, boxes[other]!, 5)) sum += 30;
					if (other !== from && other !== to && lineHitsBox(a, b, dots[other]!)) sum += 30;
				}
				for (let two = 0; two < links.length; two += 1) {
					if (two === one) continue;
					const c = links[two]![0];
					const d = links[two]![1];
					if (c === from || c === to || d === from || d === to) {
						sum += narrow(spots, from, to, c, d);
					} else if (linesCross(a, b, spots[c]!, spots[d]!)) sum += 24;
				}
			} else if (lineHitsBox(a, b, dots[at]!)) sum += 30;
			if (lineHitsBox(a, b, box, 5)) sum += 30;
		}
		return sum;
	};

	const anySide = () => sides[Math.floor(random() * sides.length)]!;
	const rounds = 240;
	for (let round = 0; round < rounds; round += 1) {
		const heat = 0.5 * (1 - round / rounds) ** 2;
		for (let at = 0; at < spots.length; at += 1) {
			const before = spots[at]!;
			const was = clutter(at);
			const next = { ...before };
			const kind = random();
			if (kind < 0.15) next.side = anySide();
			else if (kind < 0.45) {
				// A leap to anywhere near its column gets an idea out of a corner that small nudges never leave.
				next.x = column[at]! + (random() - 0.5) * 3 * step;
				next.y = random() * height;
				next.side = anySide();
			} else {
				next.x += (random() - 0.5) * (width * 0.3 * heat + 6);
				next.y += (random() - 0.5) * (height * 0.8 * heat + 6);
			}
			keepIn(at, next);
			move(at, next);
			const worse = clutter(at) - was;
			if (worse > 0 && random() >= Math.exp(-worse / (6 * heat + 0.01))) move(at, before);
		}
	}
	return {
		/** Names touched by a line, another name or another idea's dot. */
		faults: boxes.reduce((sum, box, at) => sum
			+ links.filter(([from, to]) => lineHitsBox(spots[from]!, spots[to]!, box, 2)).length
			+ boxes.filter((other, there) => there > at && meet(box, other, 6)).length
			+ spots.filter((spot, there) => there !== at && meet(box, around(spot, 12), 0)).length, 0),
		clutter: spots.reduce((sum, _, at) => sum + clutter(at), 0),
		spots: new Map(nodes.map((node, at) => [node.id, spots[at]!])),
	};
}

const meet = (a: Box, b: Box, by: number) => a.left - by < b.right && a.right + by > b.left && a.top - by < b.bottom && a.bottom + by > b.top;
const around = (point: Point, by: number): Box => ({ left: point.x - by, top: point.y - by, right: point.x + by, bottom: point.y + by });

/** A height for each idea, 0 to 1, that leaves few lines crossing: move one idea at a time to a free slot in its column,
 * or swap two, and keep every change that crosses no more lines than before. */
function untangle(depth: readonly number[], links: readonly (readonly [number, number])[], random: () => number): number[] {
	const slots = Math.max(7, ...depth.map((each) => depth.filter((other) => other === each).length + 2));
	const slot = depth.map(() => 0);
	const taken = (at: number, wanted: number) => depth.findIndex((each, other) => other !== at && each === depth[at] && slot[other] === wanted);
	depth.forEach((_, at) => {
		do slot[at] = Math.floor(random() * slots); while (taken(at, slot[at]!) !== -1);
	});
	const points = depth.map((x, at): Point => ({ x, y: slot[at]! / (slots - 1) }));
	const put = (at: number, wanted: number) => {
		slot[at] = wanted;
		points[at]!.y = wanted / (slots - 1);
	};
	const apart = links.flatMap(([a, b], one) => links.slice(one + 1)
		.filter(([c, d]) => a !== c && a !== d && b !== c && b !== d)
		.map(([c, d]) => [points[a]!, points[b]!, points[c]!, points[d]!] as const));
	/** Ideas in a column a link passes over, which it could run through. */
	const over = links.flatMap(([a, b]) => points.filter((there) => there.x > depth[a]! && there.x < depth[b]!)
		.map((there) => [points[a]!, points[b]!, there] as const));
	const crossings = () => {
		let sum = 0;
		for (const [a, b] of links) sum += Math.abs(points[a]!.y - points[b]!.y) * 0.3;
		for (const [a, b, c, d] of apart) if (linesCross(a, b, c, d)) sum += 1;
		for (const [a, b, there] of over) if (Math.abs(a.y + ((b.y - a.y) * (there.x - a.x)) / (b.x - a.x) - there.y) < 0.08) sum += 1;
		return sum;
	};
	let now = crossings();
	const tries = 1500;
	for (let round = 0; round < tries; round += 1) {
		const at = Math.floor(random() * depth.length);
		const was = slot[at]!;
		const wanted = Math.floor(random() * slots);
		const other = taken(at, wanted);
		put(at, wanted);
		if (other !== -1) put(other, was);
		const next = crossings();
		if (next <= now || random() < Math.exp((now - next) / (0.8 * (1 - round / tries) + 0.001))) now = next;
		else {
			put(at, was);
			if (other !== -1) put(other, wanted);
		}
	}
	return points.map(({ y }) => 0.08 + 0.84 * y);
}

/** Two links that leave one idea almost together read as a single line. */
function narrow(spots: readonly Spot[], a: number, b: number, c: number, d: number): number {
	const shared = a === c || a === d ? a : b;
	const one = spots[a === shared ? b : a]!;
	const two = spots[c === shared ? d : c]!;
	const from = spots[shared]!;
	let angle = Math.abs(Math.atan2(one.y - from.y, one.x - from.x) - Math.atan2(two.y - from.y, two.x - from.x));
	if (angle > Math.PI) angle = 2 * Math.PI - angle;
	return angle < 0.45 ? (0.45 - angle) * 10 : 0;
}

/** A link on the graph: a straight line that stops just short of both ideas. */
export function graphLine(a: Point, b: Point, fromGap: number, toGap: number): string {
	const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
	const x = (b.x - a.x) / length;
	const y = (b.y - a.y) / length;
	return `M ${px(a.x + x * fromGap)} ${px(a.y + y * fromGap)} L ${px(b.x - x * toGap)} ${px(b.y - y * toGap)}`;
}

/** A link on the phone's path. Neighbours join with a straight line; a link that skips ideas bows out to the left, further
 * for a longer skip, and never past `room`. */
export function pathLine(a: Point, b: Point, skips: number, room: number, fromGap: number, toGap: number): string {
	if (skips === 0) return graphLine(a, b, fromGap, toGap);
	const bow = Math.min(room, 14 + skips * 7) / 0.75;
	return `M ${px(a.x - fromGap)} ${px(a.y)} C ${px(a.x - bow)} ${px(a.y)} ${px(b.x - bow)} ${px(b.y)} ${px(b.x - toGap)} ${px(b.y)}`;
}

const px = (value: number) => Math.round(value * 10) / 10;
