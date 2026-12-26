import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { InkKey } from './ink-key.tsx';
import { useStillWanted } from './still-wanted.ts';
import { MapCover } from './your-maps.tsx';
import { checkQuestion, checkTimeWords, mapProgress, practiceLine, nextCheckWords, readyToCheck, readySince, type DueRoom, type MapListing, type OpenGoal } from '../learning/skill-map-view.ts';
import { pageRoomId } from '../learning/skill-map.ts';
import { conversationSwitchGuidance } from './client/conversation.ts';

/** A room ready to check, with the map it belongs to (readyToCheck). */
export type DeskRoom = DueRoom & { mapId: string; mapTitle: string };

/** Home for a learner who already has maps: a desk (Home desk, Jon 2026-12-13). The room that has waited longest
 * for its check is one card on top, asked as a question, with one key to start the check. Two more waiting rooms
 * sit beside it and start their checks the same way. Nothing due: the map last worked on that has a room open
 * takes the top card, with one key into that room. A goal from the learner's page left before its map was made takes it
 * instead when it is newer than the last stored answer on that map, else it is one row under the card. Other maps follow as covers; the lead map is not shown twice.
 * The library stays below as "Start something new" (discovery.tsx). The heading names the next step, not the
 * backlog: the count shows once, on "See all" (UX review, 2026-12-13). */
export function HomeDesk({ maps, open, onOpenGoal, registered, now, onCheck, onContinue, onOpen, onAllMaps, away }: {
	/** The learner's maps in use, archived maps already left out. Empty only with `open`. */
	maps: readonly MapListing[];
	/** The page goal left unfinished before its map was made, and the way back to its chat: false when it did not open. */
	open?: OpenGoal;
	onOpenGoal?: (id: string) => boolean;
	registered?: boolean;
	now: number;
	/** Starts a check from memory on the room in a new conversation, while it is still `wanted`. False when it did not start. */
	onCheck: (room: DeskRoom, wanted: () => boolean) => Promise<boolean>;
	/** Starts work on the map's next room in a new conversation, while it is still `wanted`. False when it did not start. */
	onContinue: (map: MapListing, wanted: () => boolean) => Promise<boolean>;
	/** Opens the map page. */
	onOpen: (mapId: string) => void;
	/** Opens Your maps, with every room ready to check and every map. */
	onAllMaps: () => void;
	/** Another page is open over Home: a check or room still opening is called off, and its key is ready again. */
	away?: boolean;
}) {
	const [opening, setOpening] = useState<string>();
	const [failed, setFailed] = useState(false);
	const [goalFailed, setGoalFailed] = useState(false);
	const { stillWanted } = useStillWanted(away);
	/** Counts the rows pressed: each one calls off the lead card's key, which then comes back ready. */
	const [rowsPressed, setRowsPressed] = useState(0);
	useEffect(() => { if (away) setOpening(undefined); }, [away]);
	const ready = readyToCheck(maps);
	const first = ready[0];
	const waiting = ready.slice(1, 3);
	const recent = [...maps].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
	// Nothing due: the latest map with a room open, so the top card always has somewhere to go when any map does.
	const latest = recent.find((map) => map.next) ?? recent[0];
	// A map's time is that of its last stored answer (or of its making): practice, or a room opened and left, does not move it.
	// So this is "newer than the last stored answer on that map", not "the last thing the learner did".
	const goal = !first && open && (!latest || open.at > latest.lastActiveAt) ? open : undefined;
	const lead = first ? maps.find((map) => map.id === first.mapId) : goal ? undefined : latest;
	// Back before the room's check opens: the key is practice, and the card says when the check is (onboarding, 2026-12-18).
	const checkAt = !first && !goal && !latest?.start ? latest?.next?.checkAt : undefined;
	// With no answer yet: the learner's own room is one they opened, and a page room is drawn only once its question is asked.
	const begun = latest?.next?.here || latest?.next?.id === pageRoomId;
	const openLead = lead && <Button variant="secondary" className="home-desk-open" type="button" onClick={() => onOpen(lead.id)}>Open the map</Button>;
	const others = recent.filter((map) => map !== lead);
	const openLeadRoom = async (open: (wanted: () => boolean) => Promise<boolean>) => {
		setOpening(undefined);
		setFailed(false);
		if (!await open(stillWanted())) throw new Error('not opened');
	};
	const checkRow = async (room: DeskRoom) => {
		setOpening(`${room.mapId}:${room.id}`);
		setRowsPressed((before) => before + 1);
		setFailed(false);
		const wanted = stillWanted();
		if (!await onCheck(room, wanted).catch(() => false) && wanted()) { setOpening(undefined); setFailed(true); }
	};
	const openGoalRow = (id: string) => {
		// A check still opening is called off, so it cannot take the learner out of the chat they chose.
		stillWanted();
		setOpening(undefined);
		setRowsPressed((before) => before + 1);
		setGoalFailed(!onOpenGoal?.(id));
	};
	return (
		<div className="home-desk">
			<h1 className="home-desk-title">{first ? 'Ready to check' : checkAt ? 'Practice before your check' : goal || latest?.next ? 'Pick up where you left off' : 'Nothing to check right now'}</h1>
			<div className="home-desk-top">
				{first ? (
					<article className="home-desk-card" aria-labelledby="home-desk-room">
						<div className="home-desk-card-text">
							<p className="home-desk-eyebrow">{first.mapTitle} · {readySince(first.at, now)}</p>
							<h2 className="home-desk-room" id="home-desk-room">{first.title}</h2>
							{(first.question || first.canDo) && <p className="home-desk-question">{first.question ?? checkQuestion(first.canDo!)}</p>}
						</div>
						{lead && <MapCover shape={lead.shape} className="home-desk-cover" />}
						<div className="home-desk-action">
							<InkKey key={`${away}:${rowsPressed}`} pendingLabel="Opening…" successLabel="Opened"
								onAction={() => openLeadRoom((wanted) => onCheck(first, wanted))}>
								Start the check
							</InkKey>
							{registered && lead?.library && openLead}
							<p className="home-desk-hint">Answer from memory, without help.</p>
						</div>
					</article>
				) : goal ? (
					<article className="home-desk-card" aria-labelledby="home-desk-room">
						<div className="home-desk-card-text">
							<p className="home-desk-eyebrow">From your page</p>
							<h2 className="home-desk-room" id="home-desk-room">{goal.goal}</h2>
						</div>
						<div className="home-desk-action">
							<InkKey key={`${away}:${rowsPressed}`} pendingLabel="Opening…" successLabel="Opened"
								onAction={() => openLeadRoom(async () => onOpenGoal?.(goal.id) ?? false)}>
								Continue
							</InkKey>
						</div>
					</article>
				) : latest && (
					<article className="home-desk-card" aria-labelledby="home-desk-room">
						<div className="home-desk-card-text">
							<p className="home-desk-eyebrow">{latest.title} · {mapProgress(latest)}</p>
							<h2 className="home-desk-room" id="home-desk-room">{latest.next?.title ?? latest.title}</h2>
							<p className="home-desk-question">
								{latest.next ? latest.next.question ?? checkQuestion(latest.next.canDo)
									: latest.nextCheckAt ? nextCheckWords(latest.nextCheckAt, now) : 'Every room on this map is cleared.'}
							</p>
							{checkAt && <p className="home-desk-check">{latest.next?.earned && `${latest.next.earned} `}Check from memory {checkTimeWords(checkAt, now)}.</p>}
						</div>
						<MapCover shape={latest.shape} className="home-desk-cover" />
						<div className="home-desk-action">
							{latest.next && (
								<InkKey key={`${away}:${rowsPressed}`} pendingLabel="Opening…" successLabel="Opened"
									onAction={() => openLeadRoom((wanted) => onContinue(latest, wanted))}>
									{latest.start && !begun ? 'Start the room' : checkAt ? 'Practice now' : 'Continue'}
								</InkKey>
							)}
							{checkAt && <p className="home-desk-hint">{practiceLine(checkAt, now)}</p>}
							{/* Before a check, the map holds the rooms whose answers still count; a guest on a phone has no menu to it (Fable audit, 2026-12-19). */}
							{(!latest.next || checkAt || (registered && latest.library)) && openLead}
						</div>
					</article>
				)}
				{waiting.length > 0 && (
					<section className="home-desk-waiting" aria-labelledby="home-desk-waiting">
						<h2 className="home-desk-label" id="home-desk-waiting">Also ready to check</h2>
						<ul>
							{waiting.map((room) => {
								const key = `${room.mapId}:${room.id}`;
								return (
									<li key={key}>
										<button type="button" className="home-desk-row" disabled={opening !== undefined}
											aria-busy={opening === key || undefined} onClick={() => void checkRow(room)}>
											<span className="home-desk-row-title">{room.title}</span>
											<span className="home-desk-row-map">{opening === key ? 'Opening the check…' : `${room.mapTitle} · ${readySince(room.at, now)}`}</span>
										</button>
									</li>
								);
							})}
						</ul>
						{failed && <p className="home-desk-error" role="alert">That did not open. Check your connection and try again.</p>}
						{ready.length > 3 && (
							<Button variant="ghost" className="discovery-quiet" type="button" onClick={onAllMaps}>See all {ready.length}</Button>
						)}
					</section>
				)}
				{open && !goal && (
					<section className="home-desk-waiting home-desk-goal" aria-labelledby="home-desk-goal">
						<h2 className="home-desk-label" id="home-desk-goal">Not finished yet</h2>
						<ul>
							<li>
								<button type="button" className="home-desk-row" onClick={() => openGoalRow(open.id)}>
									<span className="home-desk-row-title">{open.goal}</span>
									<span className="home-desk-row-map">From your page</span>
								</button>
							</li>
						</ul>
						{goalFailed && <p className="home-desk-error" role="alert">{conversationSwitchGuidance}</p>}
					</section>
				)}
			</div>
			{others.length > 0 && (
				<section className="home-desk-maps" aria-labelledby="home-desk-maps">
					<h2 className="home-desk-label" id="home-desk-maps">{goal ? 'Maps you started' : 'Your other maps'}</h2>
					<ul>
						{others.slice(0, 3).map((map) => (
							<li key={map.id}>
								<button type="button" className="home-desk-map" onClick={() => onOpen(map.id)}>
									<MapCover shape={map.shape} className="home-desk-map-cover" />
									<span className="home-desk-map-text">
										<span className="home-desk-map-title">{map.title}</span>
										<span className="home-desk-map-progress">{mapProgress(map)}</span>
										{map.due.length > 0 && <span className="home-desk-map-due">Ready to check</span>}
									</span>
								</button>
							</li>
						))}
					</ul>
					<Button variant="ghost" className="discovery-quiet" type="button" onClick={onAllMaps}>Your maps</Button>
				</section>
			)}
		</div>
	);
}
