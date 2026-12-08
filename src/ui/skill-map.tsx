import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { dueRooms, evidenceCounts, evidenceSentence, mapSummary, mapTitle, names, startRoom, type MapView } from '../learning/skill-map-view.ts';
import { isGold, listeners } from '../learning/gauntlet.ts';
import { fetchSkillMap } from './client/skill-map.ts';
import { gauntletKey, loadCarry } from './gauntlet-carry.ts';
import { usedLabel } from './history.tsx';
import { layoutMap } from './skill-map-layout.ts';

type Room = MapView['rooms'][number];
type MapState = { kind: 'loading' | 'error' | 'none' } | { kind: 'loaded'; map: MapView };
/** A named room's gauntlet (Amendment 3): `href` only once the room's 1-day check is done; listeners beaten in this browser, and gold. */
type Gauntlet = { href?: string; beaten: number; gold: boolean };

/** Read on each render, so a run in another tab shows when the map opens again. */
function roomGauntlet(map: MapView, room: Room, userId?: string): Gauntlet | undefined {
	if (!userId || !map.home || room.title === undefined) return undefined;
	const carry = loadCarry(gauntletKey(`${map.home}:${room.id}`, userId));
	const href = room.laterDay && `/gauntlet?${new URLSearchParams({ map: map.home, room: room.id, title: room.title })}`;
	return { ...(href && { href }), beaten: listeners.filter((_, index) => typeof carry[index] === 'number').length, gold: isGold(carry) };
}

const stateLabel = { cleared: 'Cleared', open: 'Open door', later: 'Suggested later', fogged: 'Unexplored' } as const;
const rowHeight = 112;

type SkillMapProps = { open: boolean; conversationId: string; userId?: string; onClose: () => void; onCloseFocus: () => void;
	/** Opens the list of every map; set only while skill maps are on. */
	onMaps?: () => void;
	/** Starts a new conversation at this room. Resolves false when it could not. */
	onPractice?: (map: MapView, room: Room) => Promise<boolean>;
	/** Opens the learner's own words in this room (the journal, #395). */
	onWords?: (roomId: string) => void };

export function SkillMapDialog({ open, conversationId, userId, onClose, onCloseFocus, onMaps, onPractice, onWords }: SkillMapProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="skill-map-dialog" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}>
				<SkillMapPage conversationId={conversationId} userId={userId} onClose={onClose} onMaps={onMaps} onPractice={onPractice} onWords={onWords} />
			</DialogContent>
		</Dialog>
	);
}

function SkillMapPage({ conversationId, userId, onClose, onMaps, onPractice, onWords }: Pick<SkillMapProps, 'conversationId' | 'userId' | 'onClose' | 'onMaps' | 'onPractice' | 'onWords'>) {
	const [state, setState] = useState<MapState>({ kind: 'loading' });
	const [attempt, setAttempt] = useState(0);
	const [selected, setSelected] = useState<string>();
	useEffect(() => {
		let current = true;
		void fetchSkillMap(conversationId).then(
			(map) => { if (current) setState(map && map !== 'off' ? { kind: 'loaded', map } : { kind: 'none' }); },
			() => { if (current) setState({ kind: 'error' }); },
		);
		return () => { current = false; };
	}, [conversationId, attempt]);
	const map = state.kind === 'loaded' ? state.map : undefined;
	const chosen = map?.rooms.find((room) => room.id === (selected ?? startRoom(map, Date.now())));
	return (
		<div className="skill-map-page">
			<div className="skill-map-head">
				<DialogTitle>{map ? mapTitle(map) : 'Your map'}</DialogTitle>
				<Button id="skill-map-close" type="button" variant="secondary" onClick={onClose}>Back to conversation</Button>
			</div>
			<DialogDescription className="skill-map-note" id="skill-map-summary">
				{map ? mapSummary(map, Date.now()) : state.kind === 'none'
					? 'Your map appears after the tutor learns where you stand.'
					: state.kind === 'error' ? 'The map could not load. Check your connection and try again.' : 'Loading…'}
			</DialogDescription>
			{map && <p className="skill-map-note">{map.course
				? `Rooms from ${map.course}. They open as you answer.`
				: 'The tutor\'s plan, drawn from your first answers. It changes as you learn.'}</p>}
			{onMaps && <button type="button" className="skill-map-all" id="skill-map-all" onClick={onMaps}>All your maps</button>}
			{state.kind === 'error' && (
				<Button type="button" variant="secondary" className="skill-map-retry"
					onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>
					Try again
				</Button>
			)}
			{map && (
				<>
					<MapGraph map={map} userId={userId} selected={chosen?.id} onSelect={setSelected} />
					<Legend gold={map.rooms.some((room) => roomGauntlet(map, room, userId)?.gold)} />
					{chosen && <RoomDetails key={chosen.id} map={map} room={chosen} gauntlet={roomGauntlet(map, chosen, userId)} onPractice={onPractice} onWords={onWords} />}
				</>
			)}
		</div>
	);
}

function MapGraph({ map, userId, selected, onSelect }: { map: MapView; userId?: string; selected?: string; onSelect: (id: string) => void }) {
	const layout = layoutMap(map);
	const at = new Map(layout.rooms.map((room) => [room.id, room]));
	const byId = new Map(map.rooms.map((room) => [room.id, room]));
	const y = (row: number) => row * rowHeight + 28;
	const height = layout.rows * rowHeight;
	const graph = useRef<HTMLDivElement>(null);
	const due = new Set(dueRooms(map, Date.now()).map((room) => room.id));
	// The map opens at its goal, so on a short screen "You are here" sat below the fold (UX dogfood item 8).
	// Bring the room it opens on into view once, without motion: opening the map is the learner's own action.
	useEffect(() => {
		const here = graph.current?.querySelector<HTMLElement>('[data-due]') ?? graph.current?.querySelector<HTMLElement>('[data-here]');
		const box = here?.getBoundingClientRect();
		if (here && box && (box.top < 0 || box.bottom > window.innerHeight)) here.scrollIntoView?.({ block: 'center' });
	}, []);
	return (
		<div className="skill-map-graph" ref={graph} style={{ height }}>
			<svg aria-hidden="true" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
				{map.doors.map((door) => {
					const from = at.get(door.from)!;
					const to = at.get(door.to)!;
					return <line key={`${door.from}>${door.to}`} className={`skill-map-door ${doorKind(byId.get(door.from)!, byId.get(door.to)!)}`}
						x1={from.x} y1={y(from.row)} x2={to.x} y2={y(to.row)} vectorEffect="non-scaling-stroke" />;
				})}
			</svg>
			<ol aria-label="Rooms, goal first">
				{layout.rooms.map((place) => {
					const room = byId.get(place.id)!;
					// Names in a row share its width, so neighbours never overlap.
					const inRow = layout.rooms.filter((each) => each.row === place.row).length;
					const style = { left: `${place.x}%`, top: y(place.row), maxWidth: `${100 / (inRow + 1)}%` };
					const gold = roomGauntlet(map, room, userId)?.gold;
					return (
						<li key={room.id} className="skill-map-room" data-room={room.state} data-here={room.here || undefined}
							data-checked={(room.visited && room.state !== 'cleared') || undefined}
							data-goal={room.goal || undefined} data-due={due.has(room.id) || undefined} data-gold={gold || undefined} style={style}>
							{room.title === undefined
								? <span className="skill-map-node" role="img" aria-label="Unexplored room" />
								: (
									<button type="button" className="skill-map-node-button" aria-pressed={room.id === selected}
										aria-label={`${roomLabel(room, due.has(room.id))}${gold ? ', gold' : ''}`} onClick={() => onSelect(room.id)}>
										<span className="skill-map-node" aria-hidden="true">{room.helped && <span className="skill-map-help" />}</span>
										<span className="skill-map-label" aria-hidden="true">
											<span className="skill-map-name">{room.title}</span>
											{' ' /* keeps "Title You are here" two words for voice control; the column ignores it */}
											{due.has(room.id)
												? <span className="skill-map-here skill-map-due">Ready to check</span>
												: room.here && <span className="skill-map-here">You are here</span>}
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

/** The trail is ink, a door the learner can walk through now is teal, and the way into fog is faint. */
function doorKind(from: Room, to: Room): string {
	if (to.state === 'fogged') return 'is-fog';
	if (from.visited && to.visited) return 'is-trail';
	if (from.state === 'cleared' && to.state === 'open') return 'is-open';
	return '';
}

/** The room the learner is in is never also "suggested later": the tutor is already there. */
/** Starts with the words the node shows, in the same order, so a voice user can say what they see. */
export function roomLabel(room: Room, due = false): string {
	const state = room.here && room.state === 'later' ? undefined : stateLabel[room.state].toLowerCase();
	return [room.title, due ? 'ready to check' : undefined, room.here ? 'you are here' : undefined, room.goal ? 'goal' : undefined, state,
		room.marks === undefined ? undefined : evidenceSentence(room.marks).toLowerCase().replace(/\.$/u, ''), room.helped ? 'had help' : undefined]
		.filter(Boolean).join(', ');
}

export function RoomDetails({ map, room, gauntlet, onPractice, onWords }: { map: MapView; room: Room; gauntlet?: Gauntlet; onPractice?: SkillMapProps['onPractice'];
	onWords?: SkillMapProps['onWords'] }) {
	const [practice, setPractice] = useState<'idle' | 'opening' | 'failed'>('idle');
	const due = dueRooms(map, Date.now()).includes(room);
	const needs = map.doors.filter((door) => door.to === room.id)
		.map((door) => map.rooms.find((each) => each.id === door.from)!)
		.filter((each) => each.state !== 'cleared');
	const after = !room.here && (room.state === 'later' || room.state === 'fogged') && (room.goal || needs.length > 0);
	const marks = room.marks ?? [];
	const canPractice = Boolean(onPractice) && (room.state !== 'cleared' || due);
	const words = Boolean(onWords) && marks.length > 0;
	return (
		<section className="skill-map-details" aria-live="polite" data-room={room.state}>
			<p className="skill-map-kicker" data-due={due || undefined}>{due ? 'Ready to check' : room.here ? 'You are here' : stateLabel[room.state]}</p>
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
						<span>{marks.length ? evidenceCounts(marks) : 'None yet'}
							{room.lastTried && marks.length > 0 && <span className="skill-map-quiet"> · last {usedLabel(room.lastTried)}</span>}</span>
					</dd>
				</div>
				{room.nextCheckAt && (
					<div>
						<dt>Next check</dt>
						<dd id="skill-map-next-check" data-due={due || undefined}>{due ? 'Now, without help' : `${nextLabel(room.nextCheckAt)}, without help`}</dd>
					</div>
				)}
				{room.helped && (
					<div>
						<dt>Help</dt>
						<dd className="skill-map-helped"><span className="skill-map-help" aria-hidden="true" />You had help here</dd>
					</div>
				)}
				{gauntlet && (
					<div>
						<dt>Gauntlet</dt>
						<dd id="skill-map-gauntlet-state" data-gold={gauntlet.gold || undefined}>
							<span>{gauntlet.gold ? 'Gold in this browser' : gauntlet.beaten ? `${gauntlet.beaten} of 5 listeners`
								: gauntlet.href ? 'Not started' : 'Opens after this room’s check on a later day'}</span>
							{gauntlet.href && <a className="skill-map-all" id="skill-map-gauntlet" href={gauntlet.href}>Enter the gauntlet</a>}
						</dd>
					</div>
				)}
				{after && (
					<div>
						<dt>Comes after</dt>
						<dd>{room.goal ? 'Every other room' : roomNames(needs)}</dd>
					</div>
				)}
			</dl>
			{(canPractice || words) && (
				<div className="skill-map-practice">
					{canPractice && (
						<Button id="skill-map-practice" type="button" disabled={practice === 'opening'} onClick={() => {
							setPractice('opening');
							void onPractice?.(map, room).then((started) => { if (!started) setPractice('failed'); });
						}}>
							{practice === 'opening' ? 'Opening…' : due ? 'Check this room' : 'Practice this room'}
						</Button>
					)}
					{words && <button type="button" className="skill-map-all" id="skill-map-words" onClick={() => onWords?.(room.id)}>
						{room.state === 'cleared' ? 'Your words and share' : 'Your words'}</button>}
					{canPractice && <p className="skill-map-quiet">{practice === 'failed'
						? 'The room could not open. Check your connection and try again.'
						: 'New conversation. It counts on this map.'}</p>}
				</div>
			)}
		</section>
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

function Legend({ gold }: { gold: boolean }) {
	return (
		<ul className="skill-map-legend" aria-hidden="true">
			<li data-room="cleared"><span className="skill-map-node" />Cleared</li>
			<li data-room="open" data-here><span className="skill-map-node" />Here</li>
			<li data-room="open" data-due><span className="skill-map-node" />Ready to check</li>
			<li data-room="open"><span className="skill-map-node" />Open door</li>
			<li data-room="later"><span className="skill-map-node" />Suggested later</li>
			<li data-room="fogged"><span className="skill-map-node" />Unexplored</li>
			{gold && <li data-room="open" data-gold><span className="skill-map-node" />Gold</li>}
			<li><span className="skill-map-help" />Had help</li>
			<li><span className="skill-map-trail" />Your trail</li>
		</ul>
	);
}
