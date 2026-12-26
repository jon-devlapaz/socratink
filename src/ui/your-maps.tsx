import { useEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { mapProgress, myMapsParts, readyToCheck, type MapListing, type MapShape } from '../learning/skill-map-view.ts';
import { conversationSwitchGuidance } from './client/conversation.ts';
import { fetchMapList, readLibrary, updateMap } from './client/skill-map.ts';
import { layoutMap } from './skill-map-layout.ts';

type MapsState = { kind: 'loading' | 'error' } | { kind: 'loaded'; maps: MapListing[] };
type Heading = RefObject<HTMLHeadingElement | null>;

type YourMapsProps = { open: boolean; onClose: () => void; onCloseFocus: () => void; onSelect: (id: string, offeredRoomId?: string) => void;
	/** Opens Home on a library map's question card, the one way into the library. False when it could not. */
	onLibrary: (topicId: string) => boolean };

/** "Your maps": the rooms ready to check across every map first, then a shelf of maps, each drawn as its
 * own constellation, and the library's maps to add. A cover opens the map page, where the map can be
 * renamed or archived (archiving deletes nothing); there is no second, smaller map page in between
 * (map consolidation, 2026-12-11). A library map opens on Home's question card, where the learner finds
 * where they stand and begins, which gives them their own copy: one way into the library (PR 6). */
export function YourMapsDialog({ open, onClose, onCloseFocus, onSelect, onLibrary }: YourMapsProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="maps-dialog" aria-describedby="maps-summary maps-empty maps-status" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}>
				<MapsPage onClose={onClose} onSelect={onSelect} onLibrary={onLibrary} />
			</DialogContent>
		</Dialog>
	);
}

function MapsPage({ onClose, onSelect, onLibrary }: Pick<YourMapsProps, 'onClose' | 'onSelect' | 'onLibrary'>) {
	const [state, setState] = useState<MapsState>({ kind: 'loading' });
	const [library, setLibrary] = useState<LibraryEntry[]>([]);
	const [attempt, setAttempt] = useState(0);
	const [busy, setBusy] = useState(false);
	const [news, setNews] = useState('');
	const retry = useRef<HTMLButtonElement>(null);
	const heading = useRef<HTMLHeadingElement>(null);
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

	/** One change at a time; the list is read again after it, so the page shows what the server kept. */
	const change = async (work: () => Promise<void>, done: string) => {
		if (busy) return;
		setBusy(true);
		try {
			await work();
			setState({ kind: 'loaded', maps: await fetchMapList() });
			setNews(done);
		} catch {
			setNews('That did not save. Check your connection and try again.');
		} finally {
			setBusy(false);
		}
	};

	const maps = state.kind === 'loaded' ? state.maps : [];
	const parts = myMapsParts(maps, library);
	return (
		<div className="history-page">
			<div className="sheet-head">
				<DialogTitle>Your maps</DialogTitle>
				<Button id="maps-close" type="button" variant="secondary" onClick={onClose}>Done</Button>
			</div>
			<div className="maps-news-row">
				<p id="maps-news" className="maps-news" role="status">{news}</p>
			</div>
			{state.kind === 'loading' && <p id="maps-status" role="status">Loading your maps…</p>}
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
				<div id="maps-page">
					<Shelf parts={parts} library={library.length > 0} fields={new Map(library.map((entry) => [entry.id, entry.field]))} heading={heading} busy={busy} onOpen={onSelect}
						onEntry={(id) => { if (!onLibrary(id)) setNews(conversationSwitchGuidance); }}
						onRestore={(map) => void change(() => updateMap(map.id, { archived: false }), `${map.title} is back in Your maps.`)} />
				</div>
			)}
		</div>
	);
}

type Parts = ReturnType<typeof myMapsParts<LibraryEntry>>;

function Shelf({ parts, library, fields, heading, busy, onOpen, onEntry, onRestore }: { parts: Parts; library: boolean;
	/** Each library map's broad field, by library id, for the band of a card copied from it. */
	fields: Map<string, string>; heading: Heading;
	busy: boolean; onOpen: YourMapsProps['onSelect']; onEntry: (id: string) => void; onRestore: (map: MapListing) => void }) {
	const ready = readyToCheck(parts.active);
	const first = ready[0];
	const firstMap = first && parts.active.find((map) => map.id === first.mapId);
	const empty = parts.active.length === 0;
	return (
		<>
			<h3 ref={heading} tabIndex={-1} className="maps-sr-only">In use</h3>
			<DialogDescription id={empty ? 'maps-empty' : 'maps-summary'} className="history-note">
				{!empty ? 'Choose a map to open it.'
					: parts.archived.length ? 'Every map is archived. Restore one below to use it again.'
						: library ? 'No maps yet. Add one from the library, or ask Socratink about any topic.' : 'Your maps appear here after Socratink draws one.'}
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
						<Button type="button" className="maps-primary" aria-label={`Check ${first.title}`} onClick={() => onOpen(first.mapId, first.id)}>Check</Button>
					</div>
				</section>
			)}
			{!empty && (
				<section className="maps-section" aria-labelledby="maps-shelf-title">
					{/* Alone on the page the shelf needs no name: the page's title is it. */}
					<h3 id="maps-shelf-title" className={first || parts.addable.length || parts.archived.length ? 'maps-kicker' : 'maps-sr-only'}>In use</h3>
					{/* Each map is the card its page opens on (map cards build, 2026-12-15): its cover and where the learner
					 * stands on it, over a band with its name and field. The band leads in reading order, so a screen reader
					 * names the map first; it sits at the card's foot. */}
					<ol id="maps-list" aria-label="Your maps">
						{parts.active.map((map) => {
							const field = map.library && fields.get(map.library);
							return (
								<li key={map.id} data-map={map.id}>
									<button type="button" className="maps-book" onClick={() => onOpen(map.id)}>
										<span className="maps-band">
											<span className="maps-title">{map.title}</span>
											{field && <span className="maps-field">{field}</span>}
										</span>
										<span className="maps-face">
											<MapCover shape={map.shape} />
											<span className="maps-where">
												{map.next && (
													<>
														<span className="maps-place" data-here={map.next.here}>{map.next.here ? 'You are here' : map.start ? 'Start here' : 'Next room'}</span>
														<span className="maps-room" data-here={map.next.here}>{map.next.title}</span>
													</>
												)}
												<span className="maps-progress">{mapProgress(map)}</span>
											</span>
										</span>
									</button>
								</li>
							);
						})}
					</ol>
				</section>
			)}
			{parts.addable.length > 0 && (
				<section className="maps-section" aria-labelledby="maps-library-title">
					<h3 id="maps-library-title" className="maps-kicker">From the library</h3>
					{/* A library map shows its question side: the Home card's question on ruled lines, over the same band.
					 * The question is how the learner knows it here, so it leads in reading order too. */}
					<ul id="maps-library" aria-label="Library maps">
						{parts.addable.map((entry) => (
							<li key={entry.id} data-library={entry.id}>
								<button type="button" className="maps-question" onClick={() => onEntry(entry.id)}>
									<span className="maps-question-hook">{entry.hook}</span>
									<span className="maps-band">
										<span className="maps-title">{entry.topic}</span>
										<span className="maps-field">{entry.field}</span>
									</span>
								</button>
							</li>
						))}
					</ul>
				</section>
			)}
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

/** A map's cover: its own rooms and doors in the map page's layout, so no two maps look alike. Cleared rooms
 * are moss, the goal is ringed in oxblood, a room ready to check wears the teal ring, an open door is a ring, and fog
 * is dashed. */
export function MapCover({ shape, className }: { shape: MapShape; className?: string }) {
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
