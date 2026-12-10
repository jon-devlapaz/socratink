import { useEffect, useRef, useState, type FormEvent, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { InkKey } from './ink-key.tsx';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { curatedHomeId } from '../learning/placement-view.ts';
import { mapNameLimit, mapProgress, myMapsParts, readyToCheck, roomCount, type MapListing, type MapShape, type StartRoom } from '../learning/skill-map-view.ts';
import { saveCuratedMap } from './client/discovery.ts';
import { fetchMapList, readLibrary, updateMap } from './client/skill-map.ts';
import { usedLabel } from './history.tsx';
import { layoutMap } from './skill-map-layout.ts';

type MapsState = { kind: 'loading' | 'error' } | { kind: 'loaded'; maps: MapListing[] };
/** The shelf, one map up close, or one library map before it is added. */
type Screen = { kind: 'shelf' } | { kind: 'map'; id: string } | { kind: 'library'; id: string };
type Heading = RefObject<HTMLHeadingElement | null>;

type YourMapsProps = { open: boolean; userId: string; onClose: () => void; onCloseFocus: () => void; onSelect: (id: string) => void;
	/** Starts a new conversation at the first room of a map with no answers yet. Resolves false when it could not. */
	onStart: (mapId: string, room: StartRoom) => Promise<boolean> };

/** "Your maps": the rooms ready to check across every map first, then a shelf of maps, each drawn as its
 * own constellation, and the library's maps to add. A cover opens the map up close, where it can be
 * renamed or archived (archiving deletes nothing). Adding a library map gives the learner their own copy. */
export function YourMapsDialog({ open, userId, onClose, onCloseFocus, onSelect, onStart }: YourMapsProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="maps-dialog" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}
				// Escape in the name field cancels the rename (the form handles it) instead of closing the page.
				onEscapeKeyDown={(event) => { if (document.activeElement?.id === 'maps-name') event.preventDefault(); }}>
				<MapsPage userId={userId} onClose={onClose} onSelect={onSelect} onStart={onStart} />
			</DialogContent>
		</Dialog>
	);
}

function MapsPage({ userId, onClose, onSelect, onStart }: Pick<YourMapsProps, 'userId' | 'onClose' | 'onSelect' | 'onStart'>) {
	const [state, setState] = useState<MapsState>({ kind: 'loading' });
	const [library, setLibrary] = useState<LibraryEntry[]>([]);
	const [attempt, setAttempt] = useState(0);
	const [screen, setScreen] = useState<Screen>({ kind: 'shelf' });
	const [busy, setBusy] = useState(false);
	const [news, setNews] = useState('');
	/** Archiving is one tap, so the news line offers to take it back. */
	const [undo, setUndo] = useState<MapListing>();
	const retry = useRef<HTMLButtonElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
	const moved = useRef(false);
	useEffect(() => {
		let current = true;
		void fetchMapList().then(
			(maps) => { if (current) setState({ kind: 'loaded', maps }); },
			() => { if (current) setState({ kind: 'error' }); },
		);
		return () => { current = false; };
	}, [attempt]);
	useEffect(() => {
		let current = true;
		void readLibrary().then((found) => { if (current) setLibrary(found); });
		return () => { current = false; };
	}, []);
	useEffect(() => {
		if (state.kind === 'error') retry.current?.focus();
	}, [state]);
	// Each screen starts at its top, with focus on its heading.
	useEffect(() => {
		if (!moved.current) return;
		heading.current?.closest('#maps-page')?.scrollTo({ top: 0 });
		heading.current?.focus({ preventScroll: true });
	}, [screen]);
	const go = (next: Screen) => { moved.current = true; setNews(''); setUndo(undefined); setScreen(next); };

	/** One change at a time; the list is read again after it, so the page shows what the server kept. */
	const change = async (work: () => Promise<void>, done: string, then?: Screen, undoable?: MapListing) => {
		if (busy) return false;
		setBusy(true);
		try {
			await work();
			setState({ kind: 'loaded', maps: await fetchMapList() });
			if (then) go(then);
			setNews(done);
			setUndo(undoable);
			return true;
		} catch {
			setNews('That did not save. Check your connection and try again.');
			return false;
		} finally {
			setBusy(false);
		}
	};

	const maps = state.kind === 'loaded' ? state.maps : [];
	const parts = myMapsParts(maps, library);
	const shown = screen.kind === 'map' ? maps.find((map) => map.id === screen.id) : undefined;
	const entry = screen.kind === 'library' ? library.find((each) => each.id === screen.id) : undefined;
	return (
		<div className="history-page">
			<div className="history-head">
				<DialogTitle>Your maps</DialogTitle>
				<Button id="maps-close" type="button" variant="secondary" onClick={onClose}>Back to conversation</Button>
			</div>
			<div className="maps-news-row">
				<p id="maps-news" className="maps-news" role="status">{news}</p>
				{undo && (
					<Button type="button" variant="ghost" className="maps-manage" disabled={busy}
						onClick={() => void change(() => updateMap(undo.id, { archived: false }), `${undo.title} is back on your shelf.`)}>
						Undo
					</Button>
				)}
			</div>
			{state.kind === 'loading' && <p id="maps-status" role="status">Loading…</p>}
			{state.kind === 'error' && (
				<>
					<p id="maps-status" role="status">Your maps could not load. Check your connection and try again.</p>
					<Button ref={retry} id="maps-retry" type="button" variant="secondary"
						onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>
						Try again
					</Button>
				</>
			)}
			{state.kind === 'loaded' && (
				<div id="maps-page" key={screen.kind === 'shelf' ? 'shelf' : `${screen.kind}:${screen.id}`} data-moved={moved.current || undefined}>
					{shown ? (
						<MapCloseUp key={shown.id} map={shown} maps={shown.archived ? [shown] : parts.active} heading={heading} busy={busy}
							onBack={() => go({ kind: 'shelf' })} onGo={(id) => go({ kind: 'map', id })} onOpen={onSelect}
							onStart={async (room) => {
								if (await onStart(shown.id, room)) return;
								setNews('That room could not open. Check your connection and try again.');
								throw new Error('room did not open');
							}}
							onRename={(title) => void change(() => updateMap(shown.id, { title }), 'Name saved.')}
							onArchive={() => void change(() => updateMap(shown.id, { archived: true }),
								`${shown.title} moved to Archived. Your answers are kept.`, { kind: 'shelf' }, shown)} />
					) : entry ? (
						<LibraryPreview entry={entry} heading={heading} onBack={() => go({ kind: 'shelf' })}
							onAdd={async () => {
								const saved = await change(() => saveCuratedMap(curatedHomeId(userId, entry.id)), `${entry.topic} is on your shelf.`,
									{ kind: 'map', id: curatedHomeId(userId, entry.id) });
								if (!saved) throw new Error('map not added');
							}} />
					) : (
						<Shelf parts={parts} library={library.length > 0} heading={heading} busy={busy} onOpen={onSelect}
							onMap={(id) => go({ kind: 'map', id })} onEntry={(id) => go({ kind: 'library', id })}
							onRestore={(map) => void change(() => updateMap(map.id, { archived: false }), `${map.title} is back on your shelf.`)} />
					)}
				</div>
			)}
		</div>
	);
}

type Parts = ReturnType<typeof myMapsParts<LibraryEntry>>;

function Shelf({ parts, library, heading, busy, onOpen, onMap, onEntry, onRestore }: { parts: Parts; library: boolean; heading: Heading;
	busy: boolean; onOpen: (id: string) => void; onMap: (id: string) => void; onEntry: (id: string) => void; onRestore: (map: MapListing) => void }) {
	const ready = readyToCheck(parts.active);
	const first = ready[0];
	const firstMap = first && parts.active.find((map) => map.id === first.mapId);
	const empty = parts.active.length === 0;
	return (
		<>
			<h3 ref={heading} tabIndex={-1} className="maps-sr-only">Shelf</h3>
			<DialogDescription id={empty ? 'maps-empty' : undefined} className="history-note">
				{!empty ? 'Rooms ready to check come first. Choose a map to look closer.'
					: parts.archived.length ? 'Every map is archived. Restore one below to use it again.'
						: library ? 'No maps yet. Add one from the library, or ask the tutor about any topic.' : 'Your maps appear here after the tutor draws one.'}
			</DialogDescription>
			{first && firstMap && (
				<section className="maps-section" aria-labelledby="maps-ready-title">
					<h3 id="maps-ready-title" className="maps-kicker" data-due>Ready to check · {ready.length}</h3>
					<div id="maps-ready" className="maps-ready">
						<MapCover shape={firstMap.shape} className="maps-ready-cover" />
						<div className="maps-ready-text">
							<p className="maps-ready-room">{first.title}</p>
							<p className="maps-quiet">{first.mapTitle} · without help</p>
							{ready[1] && <p className="maps-quiet">Next: {ready[1].title}</p>}
						</div>
						<Button type="button" className="maps-primary" aria-label={`Check ${first.title}`} onClick={() => onOpen(first.mapId)}>Check</Button>
					</div>
				</section>
			)}
			{!empty && (
				<section className="maps-section" aria-labelledby="maps-shelf-title">
					<h3 id="maps-shelf-title" className="maps-kicker">On your shelf</h3>
					<ol id="maps-list" aria-label="Your maps">
						{parts.active.map((map) => (
							<li key={map.id} data-map={map.id}>
								<button type="button" className="maps-book" onClick={() => onMap(map.id)}>
									<MapCover shape={map.shape} />
									<span className="maps-title">{map.title}</span>
									<span className="maps-progress">{mapProgress(map)}</span>
								</button>
							</li>
						))}
					</ol>
				</section>
			)}
			{parts.addable.length > 0 && (
				<section className="maps-section" aria-labelledby="maps-library-title">
					<h3 id="maps-library-title" className="maps-kicker">From the library</h3>
					<ul id="maps-library" aria-label="Library maps">
						{parts.addable.map((entry) => (
							<li key={entry.id} data-library={entry.id}>
								<button type="button" className="maps-question" onClick={() => onEntry(entry.id)}>
									<span className="maps-question-hook">{entry.hook}</span>
									<span className="maps-quiet">{entry.topic} · {entry.course}</span>
								</button>
							</li>
						))}
					</ul>
				</section>
			)}
			{/* The way into the gauntlet (Jon 2026-12-08). Only the topic outside the dogfood maps: the agent loop
			 * topic adds practice to a map room, so it stays URL-only until 2026-12-22 (experiments/2026-12-08-voice-gauntlet.md). */}
			<section className="maps-section" aria-labelledby="maps-gauntlet-title">
				<h3 id="maps-gauntlet-title" className="maps-kicker">Gauntlet</h3>
				<a id="maps-gauntlet" className="maps-question" href="/gauntlet?topic=opportunity-cost">
					<span className="maps-question-hook">Explain one idea to five listeners.</span>
					<span className="maps-quiet">Opportunity cost · speak or type</span>
				</a>
			</section>
			{parts.archived.length > 0 && (
				<section className="maps-section" aria-labelledby="maps-archived-title">
					<h3 id="maps-archived-title" className="maps-kicker">Archived</h3>
					<ul id="maps-archived" aria-label="Archived maps">
						{parts.archived.map((map) => (
							<li key={map.id} data-map={map.id} className="maps-archived-row">
								<span className="maps-title">{map.title}</span>
								<Button type="button" variant="secondary" className="maps-action" disabled={busy}
									aria-label={`Restore ${map.title}`} onClick={() => onRestore(map)}>
									Restore
								</Button>
							</li>
						))}
					</ul>
				</section>
			)}
		</>
	);
}

function MapCloseUp({ map, maps, heading, busy, onBack, onGo, onOpen, onStart, onRename, onArchive }: { map: MapListing; maps: MapListing[];
	heading: Heading; busy: boolean; onBack: () => void; onGo: (id: string) => void; onOpen: (id: string) => void;
	onStart: (room: StartRoom) => Promise<void>; onRename: (title: string) => void; onArchive: () => void }) {
	const [renaming, setRenaming] = useState(false);
	const renameButton = useRef<HTMLButtonElement>(null);
	const refocus = useRef(false);
	useEffect(() => {
		if (!renaming && refocus.current) renameButton.current?.focus();
		refocus.current = false;
	}, [renaming]);
	const stopRenaming = () => { refocus.current = true; setRenaming(false); };
	const index = Math.max(0, maps.findIndex((each) => each.id === map.id));
	const step = (by: number) => maps[(index + by + maps.length) % maps.length]!.id;
	const due = map.due[0];
	// A map with no answers yet begins at its first room, the way "Begin with" does on Home (My maps dogfood, 2026-12-08).
	const start = due ? undefined : map.start;
	const rename = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		const title = new FormData(event.currentTarget).get('title');
		onRename(typeof title === 'string' ? title : '');
		stopRenaming();
	};
	return (
		<div className="maps-closeup">
			<div className="maps-closeup-bar">
				<Button type="button" variant="ghost" className="maps-manage" onClick={onBack}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg>All maps
				</Button>
				{maps.length > 1 && (
					<span className="maps-pager">
						<Button type="button" variant="ghost" className="maps-manage maps-icon" aria-label="Previous map" onClick={() => onGo(step(-1))}>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg>
						</Button>
						<span className="maps-quiet">{index + 1} of {maps.length}</span>
						<Button type="button" variant="ghost" className="maps-manage maps-icon" aria-label="Next map" onClick={() => onGo(step(1))}>
							<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 6 15.5 12l-6 6" /></svg>
						</Button>
					</span>
				)}
			</div>
			<MapCover shape={map.shape} className="maps-closeup-cover" />
			<h3 ref={heading} tabIndex={-1} id="maps-closeup-title" className="maps-closeup-title">{map.title}</h3>
			<p className="maps-closeup-line">
				{mapProgress(map)}.{' '}
				{due ? <span data-due>{due.title} is ready to check, without help.</span>
					: start ? 'Not started yet.' : `Last active ${usedLabel(map.lastActiveAt)}.`}
			</p>
			<div className="maps-closeup-actions">
				{start ? (
					<InkKey className="maps-primary" pendingLabel="Opening" successLabel="Open" onAction={() => onStart(start)}>
						{`Start with ${start.title}`}
					</InkKey>
				) : <Button type="button" className="maps-primary" onClick={() => onOpen(map.id)}>{due ? `Check ${due.title}` : 'Open map'}</Button>}
				{(due || start) && <Button type="button" variant="secondary" className="maps-action" onClick={() => onOpen(map.id)}>Open map</Button>}
			</div>
			{renaming ? (
				// Escape leaves the name as it was, and keeps the page open.
				<form className="maps-edit" onSubmit={rename}
					onKeyDown={(event) => { if (event.key === 'Escape') stopRenaming(); }}>
					<label htmlFor="maps-name">Name</label>
					<div className="maps-edit-row">
						<input id="maps-name" name="title" className="maps-name" defaultValue={map.title} maxLength={mapNameLimit} autoComplete="off" autoFocus />
						<Button type="submit" variant="secondary" className="maps-action" disabled={busy}>Save</Button>
					</div>
				</form>
			) : (
				<div className="maps-closeup-tools">
					<Button ref={renameButton} type="button" variant="ghost" className="maps-manage" onClick={() => setRenaming(true)}>Rename</Button>
					<Button type="button" variant="ghost" className="maps-manage" disabled={busy} onClick={onArchive}>Archive</Button>
				</div>
			)}
		</div>
	);
}

function LibraryPreview({ entry, heading, onBack, onAdd }: { entry: LibraryEntry; heading: Heading;
	onBack: () => void; onAdd: () => Promise<void> }) {
	const shown = 3;
	const goal = entry.rooms.find((room) => room.goal);
	const rest = entry.rooms.filter((room) => !room.goal);
	return (
		<div className="maps-closeup maps-preview">
			<div className="maps-closeup-bar">
				<Button type="button" variant="ghost" className="maps-manage" onClick={onBack}>
					<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" /></svg>All maps
				</Button>
			</div>
			<p className="maps-kicker">{entry.course} · {roomCount(entry.rooms.length)}</p>
			<h3 ref={heading} tabIndex={-1} className="maps-closeup-title">{entry.topic}</h3>
			<p className="maps-question-hook maps-preview-hook">{entry.hook}</p>
			<ol className="maps-rooms" aria-label="Rooms">
				{rest.slice(0, shown).map((room) => <li key={room.id}><span className="maps-dot" aria-hidden="true" />{room.title}</li>)}
				{rest.length > shown && <li className="maps-quiet"><span className="maps-dot" data-fog aria-hidden="true" />{rest.length - shown} more {rest.length - shown === 1 ? 'room' : 'rooms'}</li>}
				{goal && <li data-goal><span className="maps-dot" data-goal aria-hidden="true" />{goal.title}<span className="maps-goal">Goal</span></li>}
			</ol>
			<p className="maps-quiet">You get your own copy. Your answers stay yours if the library changes.</p>
			<InkKey className="maps-primary maps-add" pendingLabel="Adding" successLabel="Added" onAction={onAdd}>Add to my maps</InkKey>
		</div>
	);
}

/** A map's cover: its own rooms and doors in the map page's layout, so no two maps look alike. Cleared rooms
 * are ink, a room ready to check wears the teal ring, an open door is a ring, and fog is dashed. */
function MapCover({ shape, className }: { shape: MapShape; className?: string }) {
	const layout = layoutMap(shape);
	const at = new Map(layout.rooms.map((room) => [room.id, room]));
	const pad = 18;
	const y = (row: number) => layout.rows === 1 ? 60 : pad + (row * (120 - 2 * pad)) / (layout.rows - 1);
	const x = (value: number) => 12 + value * 0.76;
	return (
		<svg className={`maps-cover ${className ?? ''}`} viewBox="0 0 100 120" aria-hidden="true">
			{shape.doors.map((door) => {
				const from = at.get(door.from);
				const to = at.get(door.to);
				return from && to && <line key={`${door.from}>${door.to}`} x1={x(from.x)} y1={y(from.row)} x2={x(to.x)} y2={y(to.row)} />;
			})}
			{shape.rooms.map((room) => {
				const place = at.get(room.id)!;
				return <circle key={room.id} cx={x(place.x)} cy={y(place.row)} r={room.goal ? 6.5 : 5}
					data-room={room.state} data-due={room.due || undefined} data-goal={room.goal || undefined} />;
			})}
		</svg>
	);
}
