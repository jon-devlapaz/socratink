import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { clearStepWords, dueRooms, evidenceCounts, evidenceSentence, mapNameLimit, mapSummary, mapTitle, names, startRoom, toClearLine, type MapView } from '../learning/skill-map-view.ts';
import { roomWords, type JournalView } from '../learning/journal-view.ts';
import { fetchJournal, fetchSkillMap, updateMap } from './client/skill-map.ts';
import { usedLabel } from './history.tsx';
import { legendKeys, placeRooms, routeDoor, type LegendKey } from './skill-map-layout.ts';
import { MapSwitcher } from './map-switcher.tsx';
import { allRoomsLabel, doorWords, RoomsFace } from './skill-map-rooms.tsx';

type Room = MapView['rooms'][number];
type MapState = { kind: 'loading' | 'error' | 'none' } | { kind: 'loaded'; map: MapView };

const stateLabel = { cleared: 'Cleared', open: 'Open door', later: 'Suggested later', fogged: 'Unexplored' } as const;

type SkillMapProps = { open: boolean; conversationId: string; offeredRoomId?: string; returnRoomId?: string; onClose: () => void; onCloseFocus: () => void;
	/** The map as last read for this conversation (the rail's), so the page opens drawn and reads it again behind. */
	known?: MapView;
	/** Opened as itself, from Your maps, Home or the switcher, not as this conversation's map: the learner is where its card says. */
	whole?: boolean;
	/** Opens the list of every map; set only while skill maps are on. */
	onMaps?: () => void;
	/** Opens another of the learner's maps on this page, from the title's switcher. */
	onSwitch?: (id: string) => void;
	/** Takes the learner to Home's question cards, the one way into the library; set only while the library is on. */
	onLibrary?: () => void;
	/** Starts a new conversation at this room. Resolves false when it could not. */
	onPractice?: (map: MapView, room: Room) => Promise<boolean>;
	/** Opens the learner's own words (the journal, #395): one room's, or every room's with no id. Set only while the journal is on. */
	onWords?: (roomId?: string) => void };

export function SkillMapDialog({ open, conversationId, offeredRoomId, returnRoomId, known, whole, onClose, onCloseFocus, onMaps, onSwitch, onLibrary, onPractice, onWords }: SkillMapProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="skill-map-dialog" aria-describedby="skill-map-summary" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}
				// Escape in the name field cancels the rename (the form handles it), and Escape with the map switcher
				// open closes the switcher (it handles it), instead of closing the page.
				onEscapeKeyDown={(event) => {
					if (document.activeElement?.id === 'skill-map-name' || document.getElementById('skill-map-switcher')) event.preventDefault();
				}}>
				{/* Keyed by the map, so a map opened from the switcher starts fresh: its own room, no news from the last. */}
				<SkillMapPage key={`${conversationId}${whole ? ':whole' : ''}`} conversationId={conversationId} offeredRoomId={offeredRoomId} returnRoomId={returnRoomId} known={known} whole={whole}
					onClose={onClose} onMaps={onMaps} onSwitch={onSwitch}
					onLibrary={onLibrary} onPractice={onPractice} onWords={onWords} />
			</DialogContent>
		</Dialog>
	);
}

function SkillMapPage({ conversationId, offeredRoomId, returnRoomId, known, whole, onClose, onMaps, onSwitch, onLibrary, onPractice, onWords }: Omit<SkillMapProps, 'open' | 'onCloseFocus'>) {
	// Opens drawn on the map the rail already read (map cards build, 2026-12-14): "Loading your map…" showed no drawing
	// until a second read came back, then pushed the page's foot down. The read below still replaces it.
	const [state, setState] = useState<MapState>(known ? { kind: 'loaded', map: known } : { kind: 'loading' });
	const [attempt, setAttempt] = useState(0);
	const [selected, setSelected] = useState<string>();
	useEffect(() => {
		let current = true;
		void fetchSkillMap(conversationId, whole).then(
			(map) => { if (current) setState(map && map !== 'off' ? { kind: 'loaded', map } : { kind: 'none' }); },
			() => { if (current) setState({ kind: 'error' }); },
		);
		return () => { current = false; };
	}, [conversationId, whole, attempt]);
	/** The learner's words, read beside the map so a room shows them in place. The map never waits on them. */
	const [journal, setJournal] = useState<JournalView>();
	const wordsOn = Boolean(onWords);
	useEffect(() => {
		if (!wordsOn) return;
		let current = true;
		void fetchJournal(conversationId).then((read) => { if (current) setJournal(read && read !== 'off' ? read : undefined); }, () => undefined);
		return () => { current = false; };
	}, [conversationId, attempt, wordsOn]);
	const map = state.kind === 'loaded' ? state.map : undefined;
	const returned = map?.rooms.find((room) => room.id === returnRoomId && room.title);
	const chosenId = selected ?? returned?.id ?? (map && startRoom(map, Date.now(), map.id === conversationId ? offeredRoomId : undefined));
	const chosen = map?.rooms.find((room) => room.id === chosenId);
	const [news, setNews] = useState('');
	/** Archiving is one tap, so the news line offers to take it back. */
	const [undo, setUndo] = useState(false);
	const [busy, setBusy] = useState(false);
	/** The control that takes focus once a change lands, so a removed button never drops it on the page. */
	const [focusTo, setFocusTo] = useState<string>();
	useEffect(() => {
		if (busy || !focusTo) return;
		document.getElementById(focusTo)?.focus();
		setFocusTo(undefined);
	}, [busy, focusTo]);
	/** One change at a time; the map is read again after it, so the page shows what the server kept. */
	const change = async (work: () => Promise<void>, done: string, undoable = false, focus?: string) => {
		if (busy) return;
		setBusy(true);
		try {
			await work();
			setNews(done);
			setUndo(undoable);
			setFocusTo(focus);
			setAttempt((value) => value + 1);
		} catch {
			setNews('That did not save. Check your connection and try again.');
			setUndo(false);
		} finally {
			setBusy(false);
		}
	};
	const title = map ? mapTitle(map) : 'Your map';
	const close = <Button id="skill-map-close" type="button" variant="secondary" onClick={onClose}>Done</Button>;
	/** A tapped room names itself on the pinned key at once, and the drawing stays where the learner tapped it: the
	 * page no longer scrolls to the room's details, which follow the drawing (2026-12-14). Nor does the page shrink
	 * under the tap: a room with fewer facts would pull a page scrolled to its end down by the difference. */
	const page = useRef<HTMLDivElement>(null);
	const [floor, setFloor] = useState(0);
	const pick = (id: string) => {
		setFloor((before) => Math.max(before, page.current?.scrollHeight ?? 0));
		setSelected(id);
	};
	/** The card's face: the drawing, or All rooms in words on its back (map cards build, 2026-12-15). Turning it changes
	 * the whole card, so the page may change length with it. */
	const [face, setFace] = useState<'map' | 'rooms'>('map');
	const [turned, setTurned] = useState(false);
	const turn = () => {
		setFloor(0);
		setTurned(true);
		setFace((now) => (now === 'map' ? 'rooms' : 'map'));
	};
	return (
		<div ref={page} className="skill-map-page" style={floor ? { minHeight: floor } : undefined}>
			<div className="sheet-head">
				{onMaps && onSwitch ? (
					<MapSwitcher title={title} openId={map?.id} onMaps={onMaps} onLibrary={onLibrary}
						onSwitch={(id) => { onSwitch(id); requestAnimationFrame(() => document.getElementById('skill-map-switch')?.focus()); }}>
						{close}
					</MapSwitcher>
				) : (
					<>
						<DialogTitle>{title}</DialogTitle>
						{close}
					</>
				)}
			</div>
			{!map && (
				<DialogDescription className="skill-map-note" id="skill-map-summary">
					{state.kind === 'none' ? 'Your map appears after Socratink learns where you stand.'
						: state.kind === 'error' ? 'The map could not load. Check your connection and try again.' : 'Loading your map…'}
				</DialogDescription>
			)}
			{state.kind === 'error' && (
				<Button type="button" variant="secondary" className="skill-map-retry"
					onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>
					Try again
				</Button>
			)}
			{/* The map's card (map cards build, 2026-12-14): the card the learner picked on Home, with its head (field and
			 * size over a rule) and its question on ruled lines over the drawing. The map's status line follows it. The size
			 * turns the card over to All rooms, every room in words, and back (2026-12-15); it keeps its place as it does. */}
			{map && (
				<>
					<div className="skill-map-card" data-face={face} data-turned={turned || undefined}>
						<p className="skill-map-band">
							{map.field && <span className="skill-map-field">{map.field}</span>}
							<button type="button" id="skill-map-face" className="skill-map-size" onClick={turn}>
								{face === 'rooms' ? 'Map' : allRoomsLabel(map.rooms.length)}
							</button>
						</p>
						{face === 'map' ? (
							<>
								{map.hook && <p className="skill-map-question">{map.hook}</p>}
								<MapGraph map={map} selected={chosen?.id} onSelect={pick} />
								<Legend map={map} />
							</>
						) : <RoomsFace map={map} selected={chosen?.id} onSelect={pick} label={roomLabel} />}
						<p className="skill-map-note">{map.course
							? `Rooms from ${map.course}. They open as you answer.`
							: 'Socratink’s plan, drawn from your first answers. It changes as you learn.'}</p>
					</div>
					<DialogDescription className="skill-map-note" id="skill-map-summary">{mapSummary(map, Date.now())}</DialogDescription>
				</>
			)}
			{/* The drawing leads (map cards build, 2026-12-14), the room's facts follow it, and the room's key stays
			 * pinned at the foot of the screen, so the next step is one tap away wherever the page scrolls. */}
			{map && chosen && (
				<>
					<div className="skill-map-next">
						<RoomDetails key={chosen.id} map={map} room={chosen} onPractice={onPractice} onWords={onWords} journal={journal} />
					</div>
					<RoomKey key={chosen.id} map={map} room={chosen} onPractice={onPractice} />
				</>
			)}
			{/* The page's foot: other maps when the title cannot switch, then this map's own tools, where the shelf's close-up kept them (map consolidation, 2026-12-11). */}
			<div className="skill-map-foot">
				{onMaps && !onSwitch && <button type="button" className="skill-map-all" id="skill-map-all" onClick={onMaps}>Your maps</button>}
				{onWords && journal && (journal.rooms.length > 0 || journal.other.length > 0) && (
					<button type="button" className="skill-map-all" id="skill-map-journal" onClick={() => onWords()}>Your words</button>
				)}
				{map?.id && (
					<MapTools title={title} busy={busy}
						onRename={(name) => void change(() => updateMap(map.id!, { title: name }), 'Name saved.')}
						onArchive={() => void change(() => updateMap(map.id!, { archived: true }), `${title} moved to Archived. Your answers are kept.`, true, 'skill-map-undo')} />
				)}
				<div className="maps-news-row">
					<p id="skill-map-news" className="maps-news" role="status">{news}</p>
					{undo && map?.id && (
						<Button id="skill-map-undo" type="button" variant="ghost" className="maps-manage" disabled={busy}
							onClick={() => void change(() => updateMap(map.id!, { archived: false }), `${title} is back in Your maps.`, false, 'skill-map-tools')}>
							Undo
						</Button>
					)}
				</div>
			</div>
		</div>
	);
}

/** Rename and Archive, behind one quiet key so the map stays the page's subject. Archiving deletes nothing. */
function MapTools({ title, busy, onRename, onArchive }: { title: string; busy: boolean; onRename: (name: string) => void; onArchive: () => void }) {
	const [open, setOpen] = useState(false);
	const [renaming, setRenaming] = useState(false);
	const renameButton = useRef<HTMLButtonElement>(null);
	const refocus = useRef(false);
	useEffect(() => {
		if (!renaming && refocus.current) renameButton.current?.focus();
		refocus.current = false;
	}, [renaming]);
	const stopRenaming = () => { refocus.current = true; setRenaming(false); };
	const rename = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const name = new FormData(event.currentTarget).get('title');
		onRename(typeof name === 'string' ? name : '');
		stopRenaming();
	};
	return (
		<div className="skill-map-tools">
			<Button type="button" variant="ghost" className="maps-manage" id="skill-map-tools" aria-expanded={open} aria-controls="skill-map-tool-row"
				onClick={() => { setOpen((value) => !value); setRenaming(false); }}>
				Manage map
			</Button>
			{open && (
				<div id="skill-map-tool-row" className="skill-map-tool-row">
					{renaming ? (
						// Escape leaves the name as it was, and keeps the page open.
						<form className="maps-edit" onSubmit={rename} onKeyDown={(event) => { if (event.key === 'Escape') stopRenaming(); }}>
							<label htmlFor="skill-map-name" className="sr-only">Name</label>
							<div className="maps-edit-row">
								<input id="skill-map-name" name="title" className="maps-name" defaultValue={title} maxLength={mapNameLimit} autoComplete="off" autoFocus />
								<Button type="submit" variant="secondary" className="maps-action" disabled={busy}>Save</Button>
							</div>
						</form>
					) : (
						<>
							<Button ref={renameButton} type="button" variant="ghost" className="maps-manage" onClick={() => setRenaming(true)}>Rename</Button>
							<Button type="button" variant="ghost" className="maps-manage" disabled={busy} onClick={() => { setOpen(false); onArchive(); }}>Archive</Button>
						</>
					)}
				</div>
			)}
		</div>
	);
}

/** The map laid out to fit its width (map cards build, 2026-12-14). Rooms take their row's places (placeRooms), each
 * row as tall as its tallest name, and names wrap to two lines at most, so no name reaches into another room. The
 * doors are drawn from where the rooms landed, measured after layout and again whenever a name or the width changes. */
function MapGraph({ map, selected, onSelect }: { map: MapView; selected?: string; onSelect: (id: string) => void }) {
	const places = placeRooms(map);
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const due = new Set(dueRooms(map, Date.now()).map((room) => room.id));
	const graph = useRef<HTMLDivElement>(null);
	const [drawn, setDrawn] = useState<Drawn>();
	useLayoutEffect(() => {
		const box = graph.current;
		if (!box) return;
		const draw = () => setDrawn((before) => {
			const next = drawDoors(box, map);
			return before?.key === next.key ? before : next;
		});
		draw();
		const observer = new ResizeObserver(draw);
		observer.observe(box);
		box.querySelectorAll('.skill-map-label').forEach((label) => observer.observe(label));
		return () => observer.disconnect();
	}, [map]);
	// The map used to open scrolled down to "You are here" (UX dogfood item 8). The drawing leads the page now
	// (2026-12-14), so the page opens at its top.
	return (
		<div ref={graph} className="skill-map-graph">
			{drawn && (
				<svg aria-hidden="true" width={drawn.width} height={drawn.height} viewBox={`0 0 ${drawn.width} ${drawn.height}`}>
					{drawn.doors.map(({ key, kind, d }) => <path key={key} className={`skill-map-door ${kind}`} d={d} />)}
				</svg>
			)}
			<ol aria-label="Rooms, goal first">
				{places.map((place) => {
					const room = byId.get(place.id)!;
					const style = { gridRow: place.row + 1, '--x': place.x, '--n': place.count, '--gutter': place.count === 3 ? '16px' : '8px' } as CSSProperties;
					return (
						<li key={room.id} className="skill-map-room" data-id={room.id} data-row={place.row} data-place={place.side} data-dense={place.count >= 4 || undefined} data-room={room.state}
							data-here={room.here || undefined} data-checked={(room.visited && room.state !== 'cleared') || undefined}
							data-goal={room.goal || undefined} data-due={due.has(room.id) || undefined} style={style}>
							{room.title === undefined
								? <span className="skill-map-node" role="img" aria-label="Unexplored room" />
								: (
									<button type="button" className="skill-map-node-button" aria-pressed={room.id === selected}
										aria-label={roomLabel(room, due.has(room.id))} onClick={() => onSelect(room.id)}>
										<span className="skill-map-node" aria-hidden="true">{room.helped && <span className="skill-map-help" />}</span>
										<span className="skill-map-label" aria-hidden="true">
											<span className="skill-map-name">{room.title}</span>
											{' ' /* keeps "Title You are here" two words for voice control; the column ignores it */}
											{due.has(room.id)
												? <span className="skill-map-here skill-map-due">Ready to check</span>
												: room.here ? <span className="skill-map-here">You are here</span>
												: room.goal && <span className="skill-map-here">Goal</span>}
										</span>
									</button>
								)}
						</li>
					);
				})}
			</ol>
		</div>
	);
}

type Drawn = { key: string; width: number; height: number; doors: { key: string; kind: string; d: string }[] };

/** The doors, from where the rooms landed: each stone's centre, how far each row's names reach below its stones, and
 * what each room covers across the width (routeDoor). */
function drawDoors(box: HTMLElement, map: MapView): Drawn {
	const origin = box.getBoundingClientRect();
	const at = new Map<string, { row: number; x: number }>();
	const rows: { y: number; below: number; spans: [number, number][] }[] = [];
	for (const li of box.querySelectorAll<HTMLElement>('.skill-map-room')) {
		const stone = li.querySelector('.skill-map-node')!.getBoundingClientRect();
		const name = li.querySelector('.skill-map-label')?.getBoundingClientRect() ?? stone;
		const row = Number(li.dataset.row);
		const line = rows[row] ??= { y: (stone.top + stone.bottom) / 2 - origin.top, below: 0, spans: [] };
		line.below = Math.max(line.below, Math.max(stone.bottom, name.bottom) - origin.top - line.y);
		line.spans.push([Math.min(stone.left, name.left) - origin.left, Math.max(stone.right, name.right) - origin.left]);
		at.set(li.dataset.id!, { row, x: (stone.left + stone.right) / 2 - origin.left });
	}
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const doors = drawOrder(map.doors.map((door) => ({ door, kind: doorKind(byId.get(door.from)!, byId.get(door.to)!) }))).map(({ door, kind }) => {
		const ends = [at.get(door.from)!, at.get(door.to)!].sort((a, b) => a.row - b.row);
		return { key: `${door.from}>${door.to}`, kind, d: routeDoor(rows, origin.width, ends[0]!, ends[1]!) };
	});
	return { key: `${origin.width} ${origin.height} ${doors.map((door) => door.d).join(' ')}`, width: origin.width, height: origin.height, doors };
}

/** The trail is ink, a door the learner can walk through now is teal, and the way into fog is faint. */
function doorKind(from: Room, to: Room): string {
	if (to.state === 'fogged') return 'is-fog';
	if (from.visited && to.visited) return 'is-trail';
	if (from.state === 'cleared' && to.state === 'open') return 'is-open';
	return '';
}

/** Faint doors first, so where curves share a stretch the trail and the open doors draw on top. */
function drawOrder<T extends { kind: string }>(doors: T[]): T[] {
	const rank = (kind: string) => (kind === 'is-trail' || kind === 'is-open' ? 1 : 0);
	return [...doors].sort((a, b) => rank(a.kind) - rank(b.kind));
}

/** The room the learner is in is never also "suggested later": the tutor is already there. */
/** Starts with the words the node shows, in the same order, so a voice user can say what they see. */
export function roomLabel(room: Room, due = false): string {
	const state = room.here && room.state === 'later' ? undefined : room.door && room.state === 'open' ? 'open for practice' : stateLabel[room.state].toLowerCase();
	return [room.title, due ? 'ready to check' : undefined, room.here ? 'you are here' : undefined, room.goal ? 'goal' : undefined, state, room.door && `Door: ${doorWords[room.door]}`,
		room.marks === undefined ? undefined : evidenceSentence(room.marks, room.helpWasReading).toLowerCase().replace(/\.$/u, ''), room.helped && !room.helpWasReading ? 'had help' : undefined]
		.filter(Boolean).join(', ');
}

export function RoomDetails({ map, room, onPractice, onWords, journal }: { map: MapView; room: Room; onPractice?: SkillMapProps['onPractice'];
	onWords?: SkillMapProps['onWords']; journal?: JournalView }) {
	const due = dueRooms(map, Date.now()).includes(room);
	const needs = map.doors.filter((door) => door.to === room.id)
		.map((door) => map.rooms.find((each) => each.id === door.from)!)
		.filter((each) => each.state !== 'cleared');
	const after = !room.here && (room.state === 'later' || room.state === 'fogged') && (room.goal || needs.length > 0);
	const marks = room.marks ?? [];
	const canPractice = practiceable(map, room, onPractice);
	const said = journal && roomWords(journal, room.id);
	const words = Boolean(onWords) && marks.length > 0 && said?.kind !== 'due'
		&& (said?.kind !== 'shown' || said.more || room.state === 'cleared');
	// The goal's final check starts once every other room is cleared: until then "Comes after" says so.
	const toClear = room.goal && room.state !== 'open' ? undefined : room.toClear;
	return (
		<section className="skill-map-details" aria-live="polite" data-room={room.state} data-here={room.here || undefined}
			data-goal={room.goal || undefined}>
			{/* The room's state shows once: on its pinned key when it has one (RoomKey), else here over its name. With the
			  * learner's own room picked the page said "You are here" three times (final dogfood of the map cards, 2026-12-15). */}
			{!canPractice && <p className="skill-map-kicker" data-due={due || undefined}>{due ? 'Ready to check' : room.here ? 'You are here' : stateLabel[room.state]}</p>}
			<h3>{room.title}</h3>
			<p>{room.canDo}</p>
			{/* Facts in labelled rows, one line each: what you did, when to come back, what comes first. */}
			<dl className="skill-map-facts">
				<div>
					<dt>Answers</dt>
					<dd id="skill-map-answers">
						{marks.length > 0 && (
							<span className="skill-map-marks" aria-hidden="true">
								{marks.map((mark, index) => <span key={index} data-mark={mark} style={{ animationDelay: `${index * 60}ms` }} />)}
							</span>
						)}
						<span>{marks.length ? evidenceCounts(marks, room.helpWasReading) : room.door === 'elsewhere' ? 'No answers here yet' : 'None yet'}
							{room.lastTried && marks.length > 0 && <span className="skill-map-quiet"> · last {usedLabel(room.lastTried)}</span>}</span>
					</dd>
				</div>
				{toClear && (
					<div>
						<dt>To clear</dt>
						<dd id="skill-map-to-clear">
							{'steps' in toClear && (
								<ul className="skill-map-steps">
									{toClear.steps.map(({ step, done }) => (
										<li key={step} data-done={done || undefined}>
											<span className="skill-map-step-mark" aria-hidden="true" />
											{clearStepWords[step]}<span className="sr-only">{done ? ', done' : ', not yet'}</span>
										</li>
									))}
								</ul>
							)}
							<span className="skill-map-quiet">{toClearLine(toClear)}</span>
						</dd>
					</div>
				)}
				{room.nextCheckAt && (
					<div>
						<dt>Next check</dt>
						<dd id="skill-map-next-check" data-due={due || undefined}>{due ? 'Now, without help' : `${nextLabel(room.nextCheckAt)}, without help`}</dd>
					</div>
				)}
				{room.helped && (
					<div>
						<dt>Help</dt>
						<dd className="skill-map-helped"><span className="skill-map-help" aria-hidden="true" />{room.helpWasReading ? 'After the reading' : 'You had help here'}</dd>
					</div>
				)}
				{after && (
					<div>
						<dt>Comes after</dt>
						<dd>{room.goal ? 'Every other room' : roomNames(needs)}</dd>
					</div>
				)}
			</dl>
			{said && <RoomWordsShown said={said} />}
			{(canPractice || words) && (
				<div className="skill-map-practice">
					{/* "Here": the map's foot has Your words for every room, and two links of one name went to two pages. */}
					{words && <button type="button" className="skill-map-all" id="skill-map-words" onClick={() => onWords?.(room.id)}>
						{room.state === 'cleared' ? 'Your words and share' : 'Your words here'}</button>}
					{/* Names the key it speaks of, which is pinned at the foot of the screen, away from these words. */}
					{canPractice && <p className="skill-map-quiet">{due ? 'Check this room' : 'Practice this room'} opens a new conversation. It counts on this map.</p>}
				</div>
			)}
		</section>
	);
}

/** A room the learner can open from the map: any room not yet cleared, and a cleared room once its check is due. */
function practiceable(map: MapView, room: Room, onPractice?: SkillMapProps['onPractice']): boolean {
	return Boolean(onPractice) && (room.state !== 'cleared' || dueRooms(map, Date.now()).includes(room));
}

/** The picked room's key, pinned at the foot of the screen: the room's name and state, so the key says which room it
 * opens, then the key. A room that cannot open shows no key. Keyed by the room, so a new pick starts idle. */
function RoomKey({ map, room, onPractice }: { map: MapView; room: Room; onPractice?: SkillMapProps['onPractice'] }) {
	const [practice, setPractice] = useState<'idle' | 'opening' | 'failed'>('idle');
	const chat = practiceable(map, room, onPractice);
	const door = room.door && map.library && map.id ? {
		state: doorWords[room.door],
		href: `/room-lab?${new URLSearchParams({ map: map.library, room: room.id })}#${new URLSearchParams({ from: map.id })}`,
	} : undefined;
	if (!chat && !door) return null;
	const due = dueRooms(map, Date.now()).includes(room);
	return (
		<div className="skill-map-bar" data-room={room.state} data-here={room.here || undefined} data-goal={room.goal || undefined}>
			<p className="skill-map-bar-room" aria-live="polite">
				<span className="skill-map-bar-name">{room.title}</span>
				<span className="skill-map-bar-dot"> · </span>
				{door ? <span>Door: {door.state}</span>
					: <span className="skill-map-bar-state" data-due={due || undefined}>{due ? 'Ready to check' : room.here ? 'You are here' : stateLabel[room.state]}</span>}
			</p>
			<div className="skill-map-actions">
				{door && (
					<a className="maps-primary" href={door.href}>
						{room.door === 'missed' ? 'Door opens tomorrow' : room.door === 'through' ? 'Through the door'
							: room.door === 'elsewhere' ? 'View pass' : 'Step up to the door'}
					</a>
				)}
				{chat && <Button id="skill-map-practice" variant={door ? 'secondary' : 'default'} className={door ? 'maps-action' : 'maps-primary'} type="button" disabled={practice === 'opening'} onClick={() => {
					setPractice('opening');
					void onPractice?.(map, room).then((started) => { if (!started) setPractice('failed'); });
				}}>
					{practice === 'opening' ? 'Opening…' : due ? 'Check this room' : 'Practice this room'}
				</Button>}
			</div>
			{practice === 'failed' && <p className="skill-map-quiet" role="status">The room could not open. Check your connection and try again.</p>}
		</div>
	);
}

/** The learner's own words in the room, in place: their writing is the text, the label stays small. */
function RoomWordsShown({ said }: { said: NonNullable<ReturnType<typeof roomWords>> }) {
	if (said.kind === 'due') return <p className="skill-map-quiet" id="skill-map-words-due">Try this room from memory first. Your words here show again after.</p>;
	return (
		<div className="skill-map-said" id="skill-map-said" role="group" aria-label="Your words in this room">
			{said.shown.map(({ label, words, at }) => (
				<figure key={label}>
					<figcaption>{label === 'Latest' ? 'Your latest words' : label}{at && <> · <time dateTime={at}>{usedLabel(at)}</time></>}</figcaption>
					<blockquote>{words}</blockquote>
				</figure>
			))}
		</div>
	);
}

function roomNames(rooms: Room[]): string {
	return names(rooms.map((room) => room.title ?? 'an unexplored room'));
}

/** "today at 4:00 PM" or "Thu, Dec 4". */
function nextLabel(at: string, now = new Date()): string {
	const next = new Date(at);
	return next.toDateString() === now.toDateString()
		? `today at ${next.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
		: next.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

const legendMark: Record<LegendKey, ReactNode> = {
	here: <li key="here" data-room="open" data-here><span className="skill-map-node" />Here</li>,
	due: <li key="due" data-room="open" data-due><span className="skill-map-node" />Ready to check</li>,
	open: <li key="open" data-room="open"><span className="skill-map-node" />Open door</li>,
	cleared: <li key="cleared" data-room="cleared"><span className="skill-map-node" />Cleared</li>,
	later: <li key="later" data-room="later"><span className="skill-map-node" />Suggested later</li>,
	fogged: <li key="fogged" data-room="fogged"><span className="skill-map-node" />Unexplored</li>,
	help: <li key="help"><span className="skill-map-help" />Had help</li>,
	trail: <li key="trail"><span className="skill-map-trail" />Your trail</li>,
};

/** A key for the marks this map draws, and no others. */
function Legend({ map }: { map: MapView }) {
	const due = new Set(dueRooms(map, Date.now()).map((room) => room.id));
	return (
		<ul className="skill-map-legend" aria-hidden="true">
			{legendKeys(map, due).map((key) => map.library && key === 'open'
				? <li key={key} data-room="open"><span className="skill-map-node" />Open for practice</li> : legendMark[key])}
		</ul>
	);
}
