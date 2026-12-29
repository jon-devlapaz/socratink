import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { checkIsTomorrow, checkTimeWords, dueRooms, evidenceCounts, evidenceSentence, firstRule, firstToday, loneRoom, mapNameLimit, mapSummary, mapTitle, names, placementMarks, practiceLine, startRoom, stepWords, toClearLine, type MapView } from '../learning/skill-map-view.ts';
import { roomWords, type JournalView } from '../learning/journal-view.ts';
import { fetchJournal, fetchSkillMap, updateMap } from './client/skill-map.ts';
import { placeRooms, routeDoor } from './skill-map-layout.ts';
import { useStillWanted } from './still-wanted.ts';
import { usedLabel } from './history.tsx';
import { MapSwitcher } from './map-switcher.tsx';
import { allRoomsLabel, doorWords, RoomsFace } from './skill-map-rooms.tsx';
import { useCardTurn, usePaperSheet } from './paper-sheet.ts';

type Room = MapView['rooms'][number];
type MapState = { kind: 'loading' | 'error' | 'none' } | { kind: 'loaded'; map: MapView };

const stateLabel = { cleared: 'Cleared', open: 'Open door', later: 'Suggested later', fogged: 'Unexplored' } as const;

type SkillMapProps = { open: boolean; conversationId: string; offeredRoomId?: string; returnRoomId?: string; onClose: () => void; onCloseFocus: () => void;
	/** The map as last read for this conversation (the rail's), so the page opens drawn and reads it again behind. */
	known?: MapView;
	/** Opened as itself, from Your maps, Home or the switcher, not as this conversation's map: the learner is where its card says. */
	whole?: boolean;
	/** The map was renamed, archived or brought back: Home reads its maps again. */
	onChanged: () => Promise<void>;
	/** Opens the list of every map; set only while skill maps are on. */
	onMaps?: () => void;
	/** Opens another of the learner's maps on this page, from the title's switcher. */
	onSwitch?: (id: string) => void;
	/** Takes the learner to Home's shelf, the one way into the library; set only while the library is on. */
	onLibrary?: () => void;
	/** Starts a new conversation at this room. Resolves false when it could not. */
	onPractice?: (map: MapView, room: Room, wanted: () => boolean) => Promise<boolean>;
	/** Opens the learner's own words (the journal, #395): one room's, or every room's with no id. Set only while the journal is on. */
	onWords?: (roomId?: string) => void };

export function SkillMapDialog({ open, conversationId, offeredRoomId, returnRoomId, known, whole, onClose, onCloseFocus, onMaps, onChanged, onSwitch, onLibrary, onPractice, onWords }: SkillMapProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="skill-map-dialog" aria-describedby="skill-map-summary" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}
				// Escape in the name field cancels the rename (the form handles it), and Escape with the map switcher or
				// the map's tools open closes that (each handles it), instead of closing the page.
				onEscapeKeyDown={(event) => {
					// An open room's sheet settles back onto its stone first (RoomSheet).
					if (document.activeElement?.id === 'skill-map-name' || document.getElementById('skill-map-switcher') || document.getElementById('skill-map-tool-row')
						|| document.querySelector('.skill-map-sheet:not([data-leaving])')) event.preventDefault();
				}}>
				{/* Keyed by the map, so a map opened from the switcher starts fresh: its own room, no news from the last. */}
				<SkillMapPage key={`${conversationId}${whole ? ':whole' : ''}`} conversationId={conversationId} offeredRoomId={offeredRoomId} returnRoomId={returnRoomId} known={known} whole={whole}
					onClose={onClose} onMaps={onMaps} onChanged={onChanged} onSwitch={onSwitch}
					onLibrary={onLibrary} onPractice={onPractice} onWords={onWords} />
			</DialogContent>
		</Dialog>
	);
}

function SkillMapPage({ conversationId, offeredRoomId, returnRoomId, known, whole, onClose, onMaps, onChanged, onSwitch, onLibrary, onPractice, onWords }: Omit<SkillMapProps, 'open' | 'onCloseFocus'>) {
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
			await onChanged();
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
	/** Puts an open room's sheet back on its stone; Done does that first, as Escape does (QA of PR 599, 2026-12-18). */
	const putSheet = useRef<(() => void) | undefined>(undefined);
	const done = () => {
		const put = putSheet.current;
		if (put && !document.querySelector('.skill-map-sheet[data-leaving]')) put();
		else onClose();
	};
	const close = <Button id="skill-map-close" type="button" variant="secondary" onClick={done}>Done</Button>;
	/** The map's own tools (Your words, Rename, Archive) behind one quiet key in the head, so the page below holds the
	 * map and one room alone (map page redesign, Jon 2026-12-17: "so much chrome and noise"). */
	const [tools, setTools] = useState(false);
	// Escape closes the open tools and keeps the page (phone dogfood, 2026-12-17: it closed the whole page). In the
	// name field it cancels the rename alone.
	useEffect(() => {
		if (!tools) return;
		const close = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || document.activeElement?.id === 'skill-map-name') return;
			setTools(false);
			document.getElementById('skill-map-tools')?.focus();
		};
		document.addEventListener('keydown', close);
		return () => document.removeEventListener('keydown', close);
	}, [tools]);
	const toolsKey = (
		<button type="button" id="skill-map-tools" className="skill-map-more" aria-label="Manage map" aria-expanded={tools}
			aria-controls="skill-map-tool-row" onClick={() => setTools((value) => !value)}>
			<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.6" /><circle cx="12" cy="12" r="1.6" /><circle cx="19" cy="12" r="1.6" /></svg>
		</button>
	);
	/** The card has three faces (map page redesign, Jon 2026-12-17, direction A "Turn the card"): the drawing, one room's
	 * back, and All rooms in words. A tapped room turns the card to its back, with focus on the room's name so a screen
	 * reader says which room it is; the band's switch turns it back to the face it came from, with focus on the room it
	 * opened. Between the drawing and the list the switch keeps its place, and focus with it, so a second tap goes back. */
	// A room the learner came back from, or was offered, opens on its back; the drawing is one tap away.
	const offered = Boolean(offeredRoomId) && map?.id === conversationId && chosen?.id === offeredRoomId;
	const [turnedTo, setFace] = useState<'map' | 'room' | 'rooms'>();
	const face = turnedTo ?? (returned || offered ? 'room' : 'map');
	const [from, setFrom] = useState<'map' | 'rooms'>('map');
	const [turned, setTurned] = useState(false);
	/** The card swings only between the drawing and All rooms. Opening a room lifts its sheet and leaves the card still,
	 * as the prototype Jon tasted (QA of PR 599, 2026-12-18: the card swung in behind the sheet). */
	const [swing, setSwing] = useState(false);
	/** Set when the card turns back from a room's back: focus goes to that room on the face it came from. */
	const toPick = useRef(false);
	const card = useRef<HTMLDivElement>(null);
	useEffect(() => {
		if (!turned) return;
		const target = face === 'room' ? card.current?.parentElement?.querySelector<HTMLElement>('.skill-map-details h3')
			: toPick.current ? card.current?.querySelector<HTMLElement>('button[aria-pressed="true"]') : undefined;
		toPick.current = false;
		(target ?? document.getElementById('skill-map-face'))?.focus({ preventScroll: true });
		card.current?.scrollIntoView({ block: 'nearest' });
	}, [face, turned]);
	/** How far the card's swing had come when it was turned again, in ms: the next face goes on from there. Each face
	 * began its swing from the start, so a second tap inside the 260ms made the card blink from nearly flat back to
	 * edge-on (interrupt-ui, 2026-12-17). */
	const swung = useRef(0);
	useLayoutEffect(() => {
		const from = swung.current;
		swung.current = 0;
		if (from > 0) for (const swing of card.current?.getAnimations() ?? []) swing.currentTime = from;
	}, [face]);
	const turnTo = (next: typeof face) => {
		toPick.current = face === 'room';
		const swing = card.current?.getAnimations().find((each) => each.playState !== 'finished');
		swung.current = swing ? Number(swing.currentTime ?? 0) : 0;
		setTurned(true);
		if (next !== 'room' && face !== 'room') setSwing(true);
		setFace(next);
	};
	const pick = (id: string) => {
		setSelected(id);
		if (face !== 'room') setFrom(face);
		turnTo('room');
	};
	/** The face the band's switch turns to: a room's back goes back where it came from; the drawing and the list swap. */
	const switchTo = face === 'room' ? from : face === 'map' ? 'rooms' : 'map';
	/** The face drawn on the card. A room's back is a sheet lifted over it (paper map card, 2026-12-18), so the card under
	 * it stays as the learner left it. */
	const base = face === 'room' ? from : face;
	/** A sideways drag on the card turns it between the drawing and All rooms under the finger (paper-sheet.ts). The tap
	 * that ends a drag is not also a pick. */
	const live = useRef({ can: false, flip: () => undefined as void, swipe: () => undefined as void });
	live.current = { can: face !== 'room', flip: () => { setTurned(false); setSwing(false); setFace(base === 'map' ? 'rooms' : 'map'); }, swipe: () => turnTo(switchTo) };
	const fingerTurn = useCardTurn(card, live);
	useLayoutEffect(() => fingerTurn.reapply(), [base, fingerTurn]);
	const due = map ? dueRooms(map, Date.now()) : [];
	return (
		<div className="skill-map-page">
			<div className="sheet-head">
				{onMaps && onSwitch ? (
					<MapSwitcher title={title} openId={map?.id} onMaps={onMaps} onLibrary={onLibrary}
						onSwitch={(id) => { onSwitch(id); requestAnimationFrame(() => document.getElementById('skill-map-switch')?.focus()); }}>
						{toolsKey}{close}
					</MapSwitcher>
				) : (
					<>
						<DialogTitle>{title}</DialogTitle>
						{toolsKey}{close}
					</>
				)}
			</div>
			{tools && (
				<MapTools title={title} busy={busy} canEdit={Boolean(map?.id)}
					onRename={(name) => void change(() => updateMap(map!.id!, { title: name }), 'Name saved.')}
					onArchive={() => { setTools(false); void change(() => updateMap(map!.id!, { archived: true }), `${title} moved to Archived. Your answers are kept.`, true, 'skill-map-undo'); }}>
					{onMaps && !onSwitch && <button type="button" className="skill-map-all" id="skill-map-all" onClick={onMaps}>Your maps</button>}
					{onWords && journal && (journal.rooms.length > 0 || journal.other.length > 0) && (
						<button type="button" className="skill-map-all" id="skill-map-journal" onClick={() => onWords()}>Your words</button>
					)}
				</MapTools>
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
			{/* The map's card: the card the learner picked on Home, its head over an ink rule. The drawing needs no legend:
			  * each mark it uses is named in words under its room, and a room's back says the rest. Keyed by its face, so a
			  * turn deals the new face in. */}
			{map && (
				<>
					<div className="skill-map-deck" onPointerDown={fingerTurn.handlers.down} onPointerMove={fingerTurn.handlers.move}
						onPointerUp={fingerTurn.handlers.up} onPointerCancel={fingerTurn.handlers.up}
						onClickCapture={(event) => { if (fingerTurn.swallow(event)) { event.preventDefault(); event.stopPropagation(); } }}>
						<div ref={card} key={base} className="skill-map-card" data-face={base} data-turned={swing || undefined} inert={face === 'room' || undefined}>
							<p className="skill-map-band">
								{map.field && <span className="skill-map-field">{map.field}</span>}
								<button type="button" id={face === 'room' ? undefined : 'skill-map-face'} className="skill-map-size" onClick={() => turnTo(switchTo)}>
									{base === 'map' ? allRoomsLabel(map.rooms.length) : 'Map'}
								</button>
							</p>
							{base === 'map' && (
								<>
									{map.hook && <p className="skill-map-question">{map.hook}</p>}
									<MapGraph map={map} selected={chosen?.id} onSelect={pick} />
								</>
							)}
							{base === 'rooms' && <RoomsFace map={map} selected={chosen?.id} onSelect={pick} label={roomLabel} />}
						</div>
						{face === 'room' && chosen && (
							<RoomSheet key={chosen.id} putRef={putSheet} stone={() => card.current?.querySelector(`[data-id="${CSS.escape(chosen.id)}"] .skill-map-node`)}
								onAway={() => turnTo(from)} band={<RoomState room={chosen} due={due.includes(chosen)} />}
								back={from === 'map' ? 'Map' : allRoomsLabel(map.rooms.length)}>
								<RoomDetails map={map} room={chosen} onWords={onWords} journal={journal} />
							</RoomSheet>
						)}
					</div>
					{/* Said to a screen reader with the page; on screen the drawing and its words already say it. */}
					<DialogDescription className="sr-only" id="skill-map-summary">{mapSummary(map, Date.now())}</DialogDescription>
				</>
			)}
			{/* The picked room's key stays pinned at the foot of the screen, so the next step is one tap away. */}
			{map && chosen && <RoomKey key={chosen.id} map={map} room={chosen} named={face !== 'room' && !loneRoom(map)} onPractice={onPractice} />}
		</div>
	);
}

/** A room's back as paper lifted off its stone, over the card (paper-sheet.ts). Its switch keeps the card switch's place
 * and settles the sheet back onto the stone before the card is the learner's again. Escape does the same, after the
 * map's tools or list of maps. */
function RoomSheet({ stone, onAway, band, back, putRef, children }: { stone: () => Element | null | undefined; onAway: () => void; band: ReactNode; back: string;
	putRef: { current: (() => void) | undefined }; children: ReactNode }) {
	const sheet = useRef<HTMLDivElement>(null);
	const put = usePaperSheet(sheet, stone, onAway);
	useEffect(() => {
		putRef.current = put;
		return () => { putRef.current = undefined; };
	}, [put, putRef]);
	useEffect(() => {
		const escape = (event: KeyboardEvent) => {
			if (event.key === 'Escape' && !document.getElementById('skill-map-tool-row') && !document.getElementById('skill-map-switcher')) put();
		};
		document.addEventListener('keydown', escape);
		return () => document.removeEventListener('keydown', escape);
	}, [put]);
	return (
		<div ref={sheet} className="skill-map-card skill-map-sheet" data-face="room">
			<p className="skill-map-band">
				{band}
				<button type="button" id="skill-map-face" className="skill-map-size" onClick={put}>{back}</button>
			</p>
			{children}
		</div>
	);
}

/** A room's state, said once: on the band of its back, or beside its name on the pinned key. */
function RoomState({ room, due, className = 'skill-map-kicker' }: { room: Room; due: boolean; className?: string }) {
	return <span className={className} data-due={due || undefined}>{due ? 'Ready to check' : room.here ? 'You are here' : stateLabel[room.state]}</span>;
}

/** The map's tools, opened from the head's quiet key: links to the learner's words and maps, then Rename and Archive.
 * Archiving deletes nothing. */
function MapTools({ title, busy, canEdit, onRename, onArchive, children }: { title: string; busy: boolean; canEdit: boolean;
	onRename: (name: string) => void; onArchive: () => void; children?: ReactNode }) {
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
		<div id="skill-map-tool-row" className="skill-map-tool-row">
			{renaming ? (
				// Escape leaves the name as it was, and keeps the page open.
				<form className="maps-edit" onSubmit={rename} onKeyDown={(event) => { if (event.key === 'Escape') { event.stopPropagation(); stopRenaming(); } }}>
					<label htmlFor="skill-map-name" className="sr-only">Name</label>
					<div className="maps-edit-row">
						<input id="skill-map-name" name="title" className="maps-name" defaultValue={title} maxLength={mapNameLimit} autoComplete="off" autoFocus />
						<Button type="submit" variant="secondary" className="maps-action" disabled={busy}>Save</Button>
					</div>
				</form>
			) : (
				<>
					{children}
					{canEdit && <Button ref={renameButton} type="button" variant="ghost" className="maps-manage" onClick={() => setRenaming(true)}>Rename</Button>}
					{canEdit && <Button type="button" variant="ghost" className="maps-manage" disabled={busy} onClick={onArchive}>Archive</Button>}
				</>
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
		<div ref={graph} className="skill-map-graph" data-lone={loneRoom(map) ? true : undefined}>
			{drawn && (
				<svg aria-hidden="true" width={drawn.width} height={drawn.height} viewBox={`0 0 ${drawn.width} ${drawn.height}`}>
					{drawn.doors.map(({ key, kind, d }) => <path key={key} className={`skill-map-door ${kind}`} d={d} />)}
				</svg>
			)}
			<ol aria-label="Rooms, goal first">
				{places.map((place) => {
					const room = byId.get(place.id)!;
					const style = { gridRow: place.row + 1, '--x': place.x, '--n': place.count, '--door-gap': place.count === 3 ? '16px' : '8px' } as CSSProperties;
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

/** Reads the page as it lies at rest. The card swings in when it turns (skill-map-rooms.css), and a place measured on
 * screen during the swing is the swung one: the doors were drawn 115 wide for a 332 wide map, off their stones, and
 * stayed so, as nothing measures again when the swing ends (phone dogfood, 2026-12-17). Each animation on the way up
 * from the drawing is held at its end for the read, then put back where it was, before the page paints. */
function atRest<T>(box: Element, read: () => T): T {
	const held: [Animation, number][] = [];
	for (let node: Element | null = box; node; node = node.parentElement) {
		for (const animation of node.getAnimations()) {
			const end = animation.effect?.getComputedTiming().endTime;
			if (animation.playState !== 'running' || typeof end !== 'number' || !Number.isFinite(end)) continue;
			held.push([animation, Number(animation.currentTime ?? 0)]);
			animation.currentTime = end;
		}
	}
	try {
		return read();
	} finally {
		for (const [animation, time] of held) animation.currentTime = time;
	}
}

/** The doors, from where the rooms landed: each stone's centre, how far each row's names reach below its stones, and
 * what each room covers across the width (routeDoor). */
function drawDoors(box: HTMLElement, map: MapView): Drawn {
	return atRest(box, () => measureDoors(box, map));
}

function measureDoors(box: HTMLElement, map: MapView): Drawn {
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

/** A room's back (map page redesign, 2026-12-17): its name, what it asks on ruled lines, what is left to clear it, then
 * one quiet line each for answers, help, the next check, what comes first and the door, only where there is one. The
 * room's state is on the band above it and its key at the foot of the screen, so neither is said here. */
export function RoomDetails({ map, room, onWords, journal }: { map: MapView; room: Room; onWords?: SkillMapProps['onWords']; journal?: JournalView }) {
	const due = dueRooms(map, Date.now()).includes(room);
	const needs = unclearedNeeds(map, room);
	const after = comesAfter(map, room);
	const marks = room.marks ?? [];
	const said = journal && roomWords(journal, room.id);
	// The learner's own words show on the back; the link leads to more of them, or to sharing a cleared room. Before a
	// due check the learner tries from memory, so their old words wait until after it.
	const words = Boolean(onWords) && marks.length > 0 && said?.kind !== 'due'
		&& (said?.kind !== 'shown' || said.more || room.state === 'cleared');
	// Until the goal room opens or the learner answers there, "Comes after" says what comes first.
	const toClear = room.goal && room.state !== 'open' ? undefined : room.toClear;
	// "Answers with help do not count" is the rule under every list; the help line says it where it matters.
	const clearLine = toClear && !after && toClearLine(toClear); // "Comes after" already says which rooms come first
	// A page room's first answer never counts, whoever helped, so until one does the card says that rule. On day one its
	// line says what comes next, as the rail does, and the rule moves to the list.
	const firstStands = marks.includes('first') && !marks.includes('own') && !room.helped;
	const dayOne = firstStands && marks.length === 1 && checkIsTomorrow(room, Date.now());
	return (
		<section className="skill-map-details" aria-live="polite" data-room={room.state} data-here={room.here || undefined}
			data-goal={room.goal || undefined}>
			<h3 tabIndex={-1}>{room.title}</h3>
			{/* A page room is named by its goal, so a one-room map says it once unless the name is cut. */}
			{!(loneRoom(map) && room.canDo === room.title) && <p className="skill-map-can">{room.canDo}</p>}
			{toClear && (
				<div id="skill-map-to-clear" className="skill-map-clear">
					<p className="skill-map-clear-label" id="skill-map-clear-label">To clear this room</p>
					<ul className="skill-map-steps" aria-labelledby="skill-map-clear-label">
						{toClear.steps.map(({ step, done }) => (
							<li key={step} data-done={done || undefined}>
								<span className="skill-map-step-mark" aria-hidden="true" />
								{stepWords(step, room.fromPage)}<span className="sr-only">{done ? ', done' : ', not yet'}</span>
							</li>
						))}
					</ul>
					{dayOne ? <p className="skill-map-quiet">{firstRule}</p>
						: clearLine && clearLine !== 'Answers with help do not count.' && <p className="skill-map-quiet">{clearLine}</p>}
				</div>
			)}
			<div className="skill-map-lines">
				{(marks.length > 0 || room.door === 'elsewhere') && <p>Answers: <span id="skill-map-answers">{marks.length ? evidenceCounts(marks, room.helpWasReading) : 'None here yet'}</span></p>}
				{marks.some((mark) => placementMarks.has(mark)) && <p className="skill-map-quiet" id="skill-map-placement">Your first answers show where to start. They don't count.</p>}
				{marks.includes('picked') && <p className="skill-map-quiet" id="skill-map-picked">A right pick counts only with a sound reason.</p>}
				{room.helped && (
					<p className="skill-map-helped"><span className="skill-map-help" aria-hidden="true" />
						{room.helpWasReading ? 'After the reading. Answers with help do not count.' : 'You had help here. Answers with help do not count.'}</p>
				)}
				{firstStands && <p className="skill-map-first">{dayOne ? firstToday : firstRule}</p>}
				{room.nextCheckAt && !due && <p>Next check: <span id="skill-map-next-check">{checkTimeWords(room.nextCheckAt, Date.now())}, without help</span></p>}
				{after && <p>Comes after {room.goal ? 'every other room' : roomNames(needs)}.</p>}
			</div>
			{said && <RoomWordsShown said={said} />}
			{(room.door || words) && (
				<div className="skill-map-back-foot">
					{/* A door missed today says when it opens again, quietly: a stamp there read like a verdict. */}
					{room.door === 'missed' ? <span className="skill-map-door-line">Door: opens again tomorrow.</span>
						: room.door && <span className="skill-map-stamp" data-door={room.door}>Door · {doorWords[room.door]}</span>}
					{words && <button type="button" className="skill-map-all" id="skill-map-words" onClick={() => onWords?.(room.id)}>
						{room.state === 'cleared' ? 'Your words and share' : 'Your words here'}</button>}
				</div>
			)}
		</section>
	);
}

/** The rooms that lead into this one and are not cleared yet. */
function unclearedNeeds(map: MapView, room: Room): Room[] {
	return map.doors.filter((door) => door.to === room.id)
		.map((door) => map.rooms.find((each) => each.id === door.from)!)
		.filter((each) => each.state !== 'cleared');
}

/** A room that comes after rooms not yet cleared: its back says "Comes after", and it opens from a pencil, not the
 * filled key, so the page never says "not yet" and "go" at once (map page dogfood, 2026-12-17). */
function comesAfter(map: MapView, room: Room): boolean {
	return !room.here && (room.state === 'later' || room.state === 'fogged') && (Boolean(room.goal) || unclearedNeeds(map, room).length > 0);
}

/** A room the learner can open from the map: any room not yet cleared, and a cleared room once its check is due. */
function practiceable(map: MapView, room: Room, onPractice?: SkillMapProps['onPractice']): boolean {
	return Boolean(onPractice) && (room.state !== 'cleared' || dueRooms(map, Date.now()).includes(room));
}

/** The picked room's key, pinned at the foot of the screen. One filled key, the true next step: the door while it is
 * open to try, else the room's conversation; on a due room, the due check. A door missed today or already passed is said on the room's back, not
 * offered as a key (audit thread, 2026-12-17: "Door opens tomorrow" was filled and led to the tutor). Over the drawing
 * the key names its room, unless it is the map's only one; on the room's back the card does. Keyed by the room, so a new pick starts idle. */
export function RoomKey({ map, room, named, onPractice }: { map: MapView; room: Room; named: boolean; onPractice?: SkillMapProps['onPractice'] }) {
	const [practice, setPractice] = useState<'idle' | 'opening' | 'failed'>('idle');
	const { stillWanted } = useStillWanted();
	const chat = practiceable(map, room, onPractice);
	// A pass on another map is not a next step, so viewing it is a pencil under the room's conversation.
	const door = room.door && room.door !== 'missed' && room.door !== 'through' && map.library && map.id
		? { href: `/room-lab?${new URLSearchParams({ map: map.library, room: room.id })}#${new URLSearchParams({ from: map.id })}`, filled: room.door !== 'elsewhere' } : undefined;
	if (!chat && !door) return null;
	const due = dueRooms(map, Date.now()).includes(room);
	// A door pass alone never clears a room (audit thread, 2026-12-17), so on a due room the due check is the filled
	// key and the door a pencil under it.
	if (door && due && chat) door.filled = false;
	const chatFilled = !door?.filled && !comesAfter(map, room);
	// Before the room's own check opens, practice is not the check: the key says so, and the check's time stands by it
	// (onboarding, 2026-12-18: a helped answer here moved the check a day on).
	const checkAt = !due && room.nextCheckAt && Date.parse(room.nextCheckAt) > Date.now() ? room.nextCheckAt : undefined;
	return (
		<div className="skill-map-bar" data-room={room.state} data-here={room.here || undefined} data-goal={room.goal || undefined}>
			{named && (
				<p className="skill-map-bar-room" aria-live="polite">
					<span className="skill-map-bar-name">{room.title}</span>
					<span className="skill-map-bar-dot"> · </span>
					{room.door ? <span>Door: {doorWords[room.door]}</span> : <RoomState room={room} due={due} className="skill-map-bar-state" />}
				</p>
			)}
			<div className="skill-map-actions">
				{door?.filled && <a className="maps-primary" href={door.href}>Step up to the door</a>}
				{chat && <Button id="skill-map-practice" variant={chatFilled ? 'default' : 'ghost'} className={chatFilled ? 'maps-primary' : 'maps-manage'} type="button" disabled={practice === 'opening'} onClick={() => {
					setPractice('opening');
					void onPractice?.(map, room, stillWanted()).then((started) => { if (!started) setPractice('failed'); });
				}}>
					{practice === 'opening' ? 'Opening…' : due ? 'Check this room' : checkAt ? 'Practice now' : 'Study this room'}
				</Button>}
				{door && !door.filled && <a className="maps-manage" href={door.href}>{room.door === 'elsewhere' ? 'View pass' : 'Step up to the door'}</a>}
			</div>
			{chat && checkAt && <p className="skill-map-quiet" id="skill-map-check-time">
				Check from memory {checkTimeWords(checkAt, Date.now())}. {practiceLine(checkAt, Date.now())}</p>}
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

