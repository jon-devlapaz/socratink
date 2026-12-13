import { Button } from '@/components/ui/button';
import { InkKey } from './ink-key.tsx';
import { MapCover } from './your-maps.tsx';
import { checkQuestion, deskHeading, mapProgress, readyToCheck, readySince, type DueRoom, type MapListing } from '../learning/skill-map-view.ts';

/** A room ready to check, with the map it belongs to (readyToCheck). */
export type DeskRoom = DueRoom & { mapId: string; mapTitle: string };

/** Home for a learner who already has maps: a desk (Home desk, Jon 2026-12-13). The room that has waited longest
 * for its check is one card on top, asked as a question, with one key to start the check. Two more waiting rooms
 * sit beside it, then the learner's maps as covers. Nothing due: the map last worked on takes the top card.
 * The library stays below as "Start something new" (discovery.tsx). Counts are reminders, never scores. */
export function HomeDesk({ maps, now, onCheck, onOpen, onAllMaps }: {
	/** The learner's maps in use, archived maps already left out. Never empty. */
	maps: readonly MapListing[];
	now: number;
	/** Starts a check from memory on the room in a new conversation. False when it could not start. */
	onCheck: (room: DeskRoom) => Promise<boolean>;
	/** Opens the map page, on `roomId` when given. */
	onOpen: (mapId: string, roomId?: string) => void;
	/** Opens Your maps, with every room ready to check and every map. */
	onAllMaps: () => void;
}) {
	const ready = readyToCheck(maps);
	const first = ready[0];
	const waiting = ready.slice(1, 3);
	const recent = [...maps].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
	const firstMap = first ? maps.find((map) => map.id === first.mapId) : undefined;
	const latest = recent[0]!;
	return (
		<div className="home-desk">
			<h1 className="home-desk-title">{first ? deskHeading(ready.length) : 'Pick up where you left off.'}</h1>
			<div className="home-desk-top">
				{first ? (
					<article className="home-desk-card" aria-labelledby="home-desk-room">
						<div className="home-desk-card-text">
							<p className="home-desk-eyebrow">{first.mapTitle} · {readySince(first.at, now)}</p>
							<h2 className="home-desk-room" id="home-desk-room">{first.title}</h2>
							{first.canDo && <p className="home-desk-question">{checkQuestion(first.canDo)}</p>}
						</div>
						{firstMap && <MapCover shape={firstMap.shape} className="home-desk-cover" />}
						<div className="home-desk-action">
							<InkKey pendingLabel="Opening" successLabel="Open"
								onAction={async () => { if (!await onCheck(first)) throw new Error('not opened'); }}>
								Check {first.title}
							</InkKey>
							<p className="home-desk-hint">Answer from memory, without help.</p>
						</div>
					</article>
				) : (
					<article className="home-desk-card" aria-labelledby="home-desk-room">
						<div className="home-desk-card-text">
							<p className="home-desk-eyebrow">{mapProgress(latest)}</p>
							<h2 className="home-desk-room" id="home-desk-room">{latest.title}</h2>
							<p className="home-desk-question">{latest.start ? `Begin with ${latest.start.title}.` : 'Nothing is due yet.'}</p>
						</div>
						<MapCover shape={latest.shape} className="home-desk-cover" />
						<div className="home-desk-action">
							<Button variant="secondary" className="home-desk-open" type="button" onClick={() => onOpen(latest.id, latest.start?.id)}>
								Open the map
							</Button>
						</div>
					</article>
				)}
				{waiting.length > 0 && (
					<section className="home-desk-waiting" aria-labelledby="home-desk-waiting">
						<h2 className="home-desk-label" id="home-desk-waiting">Also waiting</h2>
						<ul>
							{waiting.map((room) => (
								<li key={`${room.mapId}:${room.id}`}>
									<button type="button" className="home-desk-row" onClick={() => onOpen(room.mapId, room.id)}>
										<span className="home-desk-row-title">{room.title}</span>
										<span className="home-desk-row-map">{room.mapTitle}</span>
									</button>
								</li>
							))}
						</ul>
						{ready.length > 3 && (
							<Button variant="ghost" className="discovery-quiet" type="button" onClick={onAllMaps}>See all {ready.length}</Button>
						)}
					</section>
				)}
			</div>
			<section className="home-desk-maps" aria-labelledby="home-desk-maps">
				<h2 className="home-desk-label" id="home-desk-maps">Your maps</h2>
				<ul>
					{recent.slice(0, 3).map((map) => (
						<li key={map.id}>
							<button type="button" className="home-desk-map" onClick={() => onOpen(map.id)}>
								<MapCover shape={map.shape} className="home-desk-map-cover" />
								<span className="home-desk-map-text">
									<span className="home-desk-map-title">{map.title}</span>
									<span className="home-desk-map-progress">{mapProgress(map)}</span>
									{map.due.length > 0 && <span className="home-desk-map-due">{map.due.length} ready</span>}
								</span>
							</button>
						</li>
					))}
				</ul>
				<Button variant="ghost" className="discovery-quiet" type="button" onClick={onAllMaps}>All maps</Button>
			</section>
		</div>
	);
}
