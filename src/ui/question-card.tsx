import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import type { MapView } from '../learning/skill-map-view.ts';
import { placementMarkWords, type PlacementMark } from '../learning/placement-view.ts';
import { mapUseLimit } from '../learning/map-use.ts';
import { MapGraph, RoomDetails, RoomSheet } from './skill-map.tsx';
import { useCardTurn } from './paper-sheet.ts';
import { flowName } from './flow-transition.ts';

/** A question's page is its card, picked up from Home's deck (discovery.tsx): the same paper, the question where
 * the deck card printed it, and under it the map's own drawing (skill-map.tsx). A stone lifts its room's sheet, as on
 * the map page. The card's back holds what the map follows and where the learner will use it.
 *
 * The one authored moment is the pick-up and the put-back. Picked, the card is carried from the deck to its place
 * (flow-transition.ts), then opens: its foot runs down the page and the rooms draw in from the first one up to the
 * goal. Put back, it shuts to a deck card again before it is carried home. With Reduce Motion the card is open at once
 * and the screens only crossfade. */

/** The deck card that was picked up: its size, and when it has landed in its place. */
export type Carry = { width: number; height: number; landed: Promise<void> };
type Answer = { said: string; mark: PlacementMark | 'pending' };
type Room = MapView['rooms'][number];

export const counts = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const glide = 'cubic-bezier(0.77, 0, 0.175, 1)';
const settle = 'cubic-bezier(0.23, 1, 0.32, 1)';
/** A deck card's height for each pixel of its width, as last picked up: what the card shuts to before it goes back. */
let deckShape = 0.8;

/** The library's map as the map page draws one: nothing cleared, the room to begin in marked as where the learner is,
 * and a ring on each room a placement answer landed in. */
function previewMap(entry: LibraryEntry, answers: readonly Answer[], start: number): MapView {
	return { goal: entry.goal, field: entry.field, hook: entry.hook, targetLevel: 4, clearedCount: 0, otherBranches: [], doors: entry.doors,
		rooms: entry.rooms.map((room, index) => ({ ...room, state: 'later', here: index === start, visited: Boolean(answers[index]), helped: false })) };
}

/** The rooms draw in from the first row up, each door growing from the room below it. */
function drawIn(card: HTMLElement) {
	const rooms = [...card.querySelectorAll<HTMLElement>('.skill-map-room')];
	const foot = Math.max(0, ...rooms.map((room) => Number(room.dataset.row)));
	for (const room of rooms) {
		const delay = (foot - Number(room.dataset.row)) * 60;
		room.animate({ opacity: [0, 1] }, { duration: 200, delay, easing: settle, fill: 'backwards' });
		room.querySelector('.skill-map-node')?.animate({ scale: [0.4, 1] }, { duration: 280, delay, easing: settle, fill: 'backwards' });
	}
	const height = card.querySelector<HTMLElement>('.skill-map-graph')?.offsetHeight || 1;
	for (const door of card.querySelectorAll<SVGPathElement>('.skill-map-door')) {
		// A door's path runs from its upper room down, so it is drawn from its far end, after the room it leaves.
		const length = door.getTotalLength();
		const low = door.getPointAtLength(length).y / height;
		door.animate({ strokeDasharray: [`${length} ${length}`, `${length} ${length}`], strokeDashoffset: [-length, 0] },
			{ duration: 300, delay: 80 + (1 - low) * foot * 60, easing: 'ease-out', fill: 'backwards' });
	}
}

export function QuestionCard({ entry, answers, start, heading, back, use, onUse, carry, closer }: {
	entry: LibraryEntry; answers: readonly Answer[];
	/** The room the learner will begin in. */
	start: number;
	heading: RefObject<HTMLHeadingElement | null>;
	/** The way back to All questions, set on the card's band: it puts the card back on the deck. */
	back: ReactNode;
	use: string; onUse: (value: string) => void;
	/** Set when the learner picked this card off the deck just now. */
	carry?: Carry;
	/** Shuts the card before it is carried back to the deck; resolves when it is shut. */
	closer: { current: (() => Promise<void>) | undefined };
}) {
	const map = previewMap(entry, answers, start);
	const [face, setFace] = useState<'map' | 'back'>('map');
	const [roomId, setRoomId] = useState<string>();
	const room = map.rooms.find((each) => each.id === roomId);
	const deck = useRef<HTMLDivElement>(null);
	const card = useRef<HTMLDivElement>(null);
	/** The map face's height, kept by the back so the card is one size on both. */
	const [tall, setTall] = useState<number>();
	const turned = useRef(false);
	const putSheet = useRef<(() => void) | undefined>(undefined);

	// Picked up: the card lands shut, the size of the deck card it was, then opens.
	useLayoutEffect(() => {
		const element = card.current;
		const around = deck.current;
		if (!carry || !element || !around || reduced()) return;
		deckShape = carry.height / carry.width;
		const open = element.offsetHeight;
		const shut = Math.min(open, element.offsetWidth * deckShape);
		around.style.minHeight = `${open}px`;
		element.style.height = `${shut}px`;
		element.dataset.shut = '';
		around.dataset.carrying = '';
		let live = true;
		void carry.landed.then(() => {
			if (!live || !element.isConnected) return;
			delete element.dataset.shut;
			drawIn(element);
			const grow = element.animate({ height: [`${shut}px`, `${open}px`] }, { duration: 280, easing: settle });
			element.style.height = '';
			void grow.finished.then(() => { around.style.minHeight = ''; delete around.dataset.carrying; }, () => undefined);
		});
		return () => { live = false; };
		// Once, as the card arrives.
	}, []);

	useEffect(() => {
		closer.current = () => new Promise<void>((resolve) => {
			const element = card.current;
			const around = deck.current;
			if (!element || !around || reduced() || !('startViewTransition' in document)) { resolve(); return; }
			const open = element.offsetHeight;
			const shut = Math.min(open, element.offsetWidth * deckShape);
			around.style.minHeight = `${around.offsetHeight}px`;
			element.style.minHeight = '0';
			around.dataset.carrying = '';
			// What the card holds under its question leaves first, then its foot comes up to a deck card's.
			for (const part of around.querySelectorAll<HTMLElement>('.question-card > :not(.skill-map-band, h1), .skill-map-sheet')) {
				part.animate({ opacity: [1, 0] }, { duration: 120, easing: 'ease-out', fill: 'forwards' });
			}
			const fold = element.animate({ height: [`${open}px`, `${shut}px`] }, { duration: 200, easing: glide, fill: 'forwards' });
			void fold.finished.then(() => resolve(), () => resolve());
		});
		return () => { closer.current = undefined; };
	}, [closer]);

	/** A sideways drag turns the card under the finger, as the map's card turns (paper-sheet.ts). */
	const live = useRef({ can: false, flip: () => undefined as void, swipe: () => undefined as void });
	const flip = () => {
		if (face === 'map') setTall(card.current?.offsetHeight);
		setFace(face === 'map' ? 'back' : 'map');
	};
	const turn = () => {
		turned.current = true;
		flip();
		if (!reduced()) card.current?.animate([{ opacity: 0.35, transform: 'perspective(1400px) rotateY(-70deg)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: settle });
	};
	live.current = { can: !room, flip, swipe: turn };
	const fingerTurn = useCardTurn(card, live);
	useLayoutEffect(() => fingerTurn.reapply(), [face, fingerTurn]);
	// The turn key keeps its place on both faces, and focus with it. A room's sheet takes focus on its name.
	useEffect(() => {
		if (turned.current) document.getElementById('question-card-turn')?.focus({ preventScroll: true });
		turned.current = false;
	}, [face]);
	useEffect(() => {
		if (roomId) deck.current?.querySelector<HTMLElement>('.skill-map-sheet h3')?.focus({ preventScroll: true });
	}, [roomId]);

	const label = (each: Room) => {
		const index = map.rooms.indexOf(each);
		const mark = answers[index]?.mark;
		return [each.title, each.here ? 'start here' : undefined, each.goal ? 'goal' : undefined,
			mark === undefined ? undefined : mark === 'pending' ? 'checking your answer' : placementMarkWords[mark]].filter(Boolean).join(', ');
	};
	const index = room ? map.rooms.indexOf(room) : -1;
	const answer = answers[index];
	return (
		<div ref={deck} className="skill-map-deck question-deck" onPointerDown={fingerTurn.handlers.down} onPointerMove={fingerTurn.handlers.move}
			onPointerUp={fingerTurn.handlers.up} onPointerCancel={fingerTurn.handlers.up}
			onClickCapture={(event) => { if (fingerTurn.swallow(event)) { event.preventDefault(); event.stopPropagation(); } }}>
			<div ref={card} className="skill-map-card question-card" data-face={face} inert={room ? true : undefined}
				style={face === 'back' && tall ? { minHeight: tall } : undefined}>
				<p className="skill-map-band">
					{back}
					<button type="button" id="question-card-turn" className="skill-map-size" aria-pressed={face === 'back'} onClick={turn}>Turn over</button>
				</p>
				<h1 id="discovery-title" ref={heading} tabIndex={-1} style={flowName(`question-${entry.id}`)}>{entry.hook}</h1>
				{face === 'map'
					? <MapGraph map={map} selected={room?.id} onSelect={setRoomId} here="Start here" label={label} />
					: (
						<div className="question-card-back">
							<p className="question-card-goal">{counts[entry.rooms.length] ?? entry.rooms.length} rooms. By the end you can {lowerFirst(entry.goal)}.</p>
							<p className="question-card-source"><span className="skill-map-kicker">Follows</span> {entry.source}</p>
							<div className="discovery-use">
								<p className="discovery-use-label">
									<label htmlFor="discovery-use">Where will you use this?</label>{' '}
									<span id="discovery-use-note">Optional. Socratink sets its examples there.</span>
								</p>
								<input id="discovery-use" name="use" type="text" autoComplete="off" placeholder="Your job, a class, a project"
									maxLength={mapUseLimit} aria-describedby="discovery-use-note" value={use} onChange={(event) => onUse(event.target.value)} />
							</div>
						</div>
					)}
			</div>
			{room && (
				<RoomSheet key={room.id} putRef={putSheet} back="Map"
					stone={() => card.current?.querySelector(`[data-id="${CSS.escape(room.id)}"] .skill-map-node`)}
					onAway={() => {
						setRoomId(undefined);
						requestAnimationFrame(() => card.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(room.id)}"] button`)?.focus({ preventScroll: true }));
					}}
					band={<span className="skill-map-kicker" data-start={room.here || undefined}>{room.here ? 'Start here' : room.goal ? 'Goal' : `Room ${index + 1} of ${map.rooms.length}`}</span>}>
					<RoomDetails map={map} room={room} />
					{answer && (
						<div className="skill-map-said" role="group" aria-label="Your answer in this room">
							<figure>
								<figcaption>Your answer{answer.mark !== 'pending' && ` · ${placementMarkWords[answer.mark]}`}</figcaption>
								<blockquote>“{answer.said || 'I don’t know yet'}”</blockquote>
							</figure>
						</div>
					)}
				</RoomSheet>
			)}
		</div>
	);
}
