import { dueRooms, roomGroups, type MapView, type RoomGroupKey } from '../learning/skill-map-view.ts';

type Room = MapView['rooms'][number];

export const doorWords = { untried: 'Not tried', trying: 'Try in progress', missed: 'Opens again tomorrow', again: 'Open again', through: 'Through', elsewhere: 'Passed on another map' };

const groupLabel: Record<RoomGroupKey, string> = { here: 'You are here', due: 'Ready to check', open: 'Open doors',
	later: 'Suggested later', fogged: 'Unexplored', cleared: 'Cleared' };

/** The face switch's words: the card's size on the drawing's side, as Home's card prints it, with "All" for the list. */
export function allRoomsLabel(count: number): string {
	return count === 1 ? '1 room' : `All ${count} rooms`;
}

/** The map card's back face, All rooms (map cards build, 2026-12-15): every room in words, grouped by what to do there,
 * each with what it asks the learner to do, so the whole map reads in one tap. A row turns the card to its room's back,
 * as its stone on the drawing does, and the back's switch leads back to this list. Rooms past the frontier have no names yet, so the
 * back counts them. The map's goal closes the list. */
export function RoomsFace({ map, selected, onSelect, label }: { map: MapView; selected?: string; onSelect: (id: string) => void;
	/** A row's spoken name: the room's name, then its state and answers, as its stone on the drawing says them. */
	label: (room: Room, due: boolean) => string }) {
	const now = Date.now();
	const due = new Set(dueRooms(map, now).map((room) => room.id));
	return (
		<div className="skill-map-rows">
			{roomGroups(map, now).map(({ key, rooms, hidden }) => (
				<div key={key} className="skill-map-group" data-group={key} data-due={key === 'due' || undefined}>
					<h3>{map.library && key === 'open' ? 'Open for practice' : groupLabel[key]}</h3>
					<ul>
						{rooms.map((room) => (
							<li key={room.id} data-id={room.id} data-room={room.state} data-here={room.here || undefined} data-due={due.has(room.id) || undefined}
								data-goal={room.goal || undefined} data-checked={(room.visited && room.state !== 'cleared') || undefined}>
								<button type="button" aria-pressed={room.id === selected} aria-label={label(room, due.has(room.id))}
									aria-describedby={`skill-map-can-${room.id}`} onClick={() => onSelect(room.id)}>
									<span className="skill-map-node" aria-hidden="true">{room.helped && <span className="skill-map-help" />}</span>
									<span className="skill-map-row-text">
										<span className="skill-map-row-name">
											<span className="skill-map-row-title">{room.title}</span>
											{room.goal && room.state !== 'cleared' && <span className="skill-map-row-goal"> · Goal</span>}
										</span>
										{/* The learner's own room is listed under "You are here", so its row says when it is due. */}
										{key !== 'due' && due.has(room.id) && <span className="skill-map-row-due">Ready to check</span>}
										{room.door && <span className="skill-map-row-can">Door: {doorWords[room.door]}</span>}
										<span className="skill-map-row-can" id={`skill-map-can-${room.id}`}>{room.canDo}</span>
									</span>
								</button>
							</li>
						))}
						{hidden && (
							<li className="skill-map-hidden" data-room="fogged">
								<span className="skill-map-node" aria-hidden="true" />
								<span className="skill-map-row-text">
									<span className="skill-map-row-name">{hidden} more {hidden === 1 ? 'room' : 'rooms'}</span>
									{/* deriveMap's two rules (skill-map.ts): a room opens once every room it needs is cleared, and fog lifts
									 * from a room once a room that leads to it is open. A soft door only suggests an order, so not "every room before it". */}
									<span className="skill-map-row-can">A room opens once you clear the rooms it needs. It gets its name once an open room leads to it.</span>
								</span>
							</li>
						)}
					</ul>
				</div>
			))}
			<p className="skill-map-goal"><span>Goal</span><span>{map.goal}</span></p>
			{/* The map's source, credited once, with the whole map in words rather than under its drawing. */}
			{map.course && <p className="skill-map-note skill-map-course">Rooms from {map.course}.</p>}
		</div>
	);
}
