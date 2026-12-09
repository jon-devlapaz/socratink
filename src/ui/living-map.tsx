import { useEffect, useState } from 'react';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { layoutMap } from './skill-map-layout.ts';

/** How far the example walk goes before it starts again, and how long each step holds. */
const walkRooms = 4;
const stepMs = 2200;
/** The frame shown without motion: every mark the walk uses is on the page at once. */
const stillStep = 3;
/** Rows sit closer on a phone, so the map does not push the composer far down. */
const rowHeight = { wide: 84, narrow: 68 };
const narrowQuery = '(max-width: 40rem)';

type Mark = 'cleared' | 'due' | 'answered' | 'reading' | 'ahead';

/** Where room `index` stands at walk step `step`: each room is read, answered, asked again on a later
 * day, then cleared, one step behind the room before it. */
function walkMark(index: number, step: number): Mark {
	const lag = step - index;
	return lag >= 3 ? 'cleared' : lag === 2 ? 'due' : lag === 1 ? 'answered' : lag === 0 ? 'reading' : 'ahead';
}

/** The map's own marks (skill-map.css) for each step of the walk. */
const room = { cleared: { room: 'cleared' }, due: { room: 'later', checked: true, due: true }, answered: { room: 'later', checked: true },
	reading: { room: 'open', here: true }, ahead: { room: 'later' } } as const;

/** One line per step, so a first visitor reads the walk instead of learning a key. */
const said: Record<Mark, string> = { reading: 'being read', answered: 'answered from memory', due: 'asked again a day later',
	cleared: 'cleared', ahead: 'ahead' };

/** The room the line follows: the first room until it clears, then each room as it clears. */
function narrated(step: number) {
	const index = Math.max(0, step - 3);
	return { index, mark: walkMark(index, step) };
}

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Home's picture of a library map: the real map drawn the way the map page draws it, with an example
 * learner walking its first rooms. Each room is read, answered, asked again days later, then cleared,
 * so a first visitor sees what happens after Start. The walk is marked as an example; nothing in it is
 * the visitor's own. */
export function LivingMap({ entry }: { entry: LibraryEntry }) {
	const [step, setStep] = useState(stillStep);
	const [narrow, setNarrow] = useState(() => typeof matchMedia === 'function' && matchMedia(narrowQuery).matches);
	useEffect(() => {
		if (typeof matchMedia !== 'function') return;
		const query = matchMedia(narrowQuery);
		const change = () => setNarrow(query.matches);
		query.addEventListener('change', change);
		return () => query.removeEventListener('change', change);
	}, []);
	useEffect(() => {
		if (reducedMotion()) { setStep(stillStep); return; }
		setStep(0);
		const last = Math.min(walkRooms, entry.rooms.length) + 2;
		const timer = setInterval(() => setStep((now) => now >= last ? 0 : now + 1), stepMs);
		return () => clearInterval(timer);
	}, [entry.id, entry.rooms.length]);
	const layout = layoutMap(entry);
	const at = new Map(layout.rooms.map((place) => [place.id, place]));
	const order = new Map(entry.rooms.map((each, index) => [each.id, index]));
	const rows = narrow ? rowHeight.narrow : rowHeight.wide;
	// First rooms on top and the goal at the foot, in the order the preview lists them.
	const y = (row: number) => (layout.rows - 1 - row) * rows + 24;
	const height = layout.rows * rows;
	const markOf = (id: string) => walkMark(order.get(id)!, step);
	const line = narrated(step);
	return (
		<figure className="living-map" aria-label={`The ${entry.topic} map, with an example walk`}>
			<p className="living-map-title">{entry.topic} · {entry.rooms.length} ideas</p>
			<div className="living-map-graph" style={{ height }}>
				<svg aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
					{entry.doors.map((door) => {
						const from = at.get(door.from)!;
						const to = at.get(door.to)!;
						const walked = markOf(door.from) === 'cleared' && markOf(door.to) !== 'ahead';
						return <line key={`${door.from}>${door.to}`} className="skill-map-door" data-walked={walked || undefined}
							x1={from.x} y1={y(from.row)} x2={to.x} y2={y(to.row)} vectorEffect="non-scaling-stroke" />;
					})}
				</svg>
				<ol aria-label={`${entry.rooms.length} rooms`}>
					{layout.rooms.map((place) => {
						const each = entry.rooms[order.get(place.id)!]!;
						const mark = room[markOf(place.id)];
						const inRow = layout.rooms.filter((other) => other.row === place.row).length;
						return (
							<li key={place.id} className="skill-map-room living-map-room" data-room={mark.room}
								data-here={'here' in mark || undefined} data-checked={'checked' in mark || undefined}
								data-due={'due' in mark || undefined} data-goal={each.goal || undefined}
								style={{ left: `${place.x}%`, top: y(place.row), maxWidth: `${100 / (inRow + 1)}%` }}>
								<span className="skill-map-node" aria-hidden="true" />
								<span className="skill-map-label"><span className="skill-map-name">{each.title}</span></span>
							</li>
						);
					})}
				</ol>
			</div>
			<figcaption className="living-map-line">
				<span className="living-map-example">Example ·</span> {entry.rooms[line.index]!.title}, {said[line.mark]}
			</figcaption>
		</figure>
	);
}
