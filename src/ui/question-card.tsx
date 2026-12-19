import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { mapUseLimit } from '../learning/map-use.ts';
import { roomCount, type MapView } from '../learning/skill-map-view.ts';
import { flowName } from './flow-transition.ts';
import { useCardTurn } from './paper-sheet.ts';
import { MapGraph, RoomDetails, RoomSheet } from './skill-map.tsx';

/** A library question as the paper map card (Jon, 2026-12-19, of the page it replaces: a form). The question is the
 * card's title and its map is drawn under it as the map page draws it: a stone lifts its room's sheet, and the card
 * turns over, under a finger or from its key, to what it follows and where the learner will use it. Nothing here is
 * begun yet, so the first room says "Start here" and no room is cleared. The page's own way back rides in the header's
 * row, beside the wordmark's ink dot, so the card starts at the top of a phone. */

type Room = MapView['rooms'][number];
type QuestionCardProps = {
	entry: LibraryEntry;
	/** What the learner said in placement so far, by room, in map order ('' for "I don't know yet"). */
	said: readonly string[];
	/** The room a start opens on. */
	start: number;
	use: string;
	onUse: (value: string) => void;
	heading: RefObject<HTMLHeadingElement | null>;
	/** The way back to All questions. */
	back: ReactNode;
	/** The page's keys, under the card. */
	children: ReactNode;
};

const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');

export function QuestionCard({ entry, said, start, use, onUse, heading, back, children }: QuestionCardProps) {
	// One map per change of what it draws, so the drawing measures its doors once, not on every render.
	const answered = said.length;
	const map = useMemo((): MapView => ({
		goal: entry.goal, targetLevel: 4, clearedCount: 0, otherBranches: [], doors: entry.doors,
		rooms: entry.rooms.map((room, index) => ({ ...room, state: 'later', here: index === start, visited: index < answered, helped: false })),
	}), [entry, answered, start]);
	const [face, setFace] = useState<'map' | 'back'>('map');
	const [picked, setPicked] = useState<string>();
	const room = map.rooms.find((each) => each.id === picked);
	const card = useRef<HTMLDivElement>(null);
	/** The card keeps its size when it turns: the back is as tall as the drawing's side was. */
	const [height, setHeight] = useState<number>();
	const flip = () => {
		if (card.current && !card.current.dataset.back) setHeight(card.current.offsetHeight);
		setFace((now) => now === 'map' ? 'back' : 'map');
	};
	const live = useRef({ can: true, flip, swipe: flip });
	live.current = { can: !room, flip, swipe: flip };
	// The card turns inside its own outline: the header is just above it.
	const turn = useCardTurn(card, live, 0.13);
	/** Focus follows a room: onto its name as its sheet lifts, and back onto its stone once the sheet is put away. */
	const putSheet = useRef<(() => void) | undefined>(undefined);
	const last = useRef<string>(undefined);
	useEffect(() => {
		if (picked) card.current?.parentElement?.querySelector<HTMLElement>('.skill-map-details h3')?.focus({ preventScroll: true });
		else if (last.current) card.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(last.current)}"] button`)?.focus({ preventScroll: true });
		last.current = picked;
	}, [picked]);
	const label = (each: Room) => [each.title, each.here ? 'start here' : undefined, each.goal ? 'goal' : undefined].filter(Boolean).join(', ');
	const answer = room ? said[map.rooms.indexOf(room)] : undefined;
	return (
		<section className="discovery discovery-preview" aria-labelledby="discovery-title">
			<HeaderSlot>{back}</HeaderSlot>
			<div className="skill-map-deck question-deck"
				// A drag that starts in the writing field moves its caret, not the card.
				onPointerDown={(event) => { if (!(event.target as Element).closest('input')) turn.handlers.down(event); }}
				onPointerMove={turn.handlers.move} onPointerUp={turn.handlers.up} onPointerCancel={turn.handlers.up}
				onClickCapture={(event) => { if (turn.swallow(event)) { event.preventDefault(); event.stopPropagation(); } }}>
				<div ref={card} className="skill-map-card question-card" data-back={face === 'back' || undefined} inert={Boolean(room) || undefined}
					style={face === 'back' && height ? { minHeight: height } : undefined}>
					<p className="skill-map-band">
						<span className="skill-map-field">{entry.field} · {roomCount(entry.rooms.length)}</span>
						<button type="button" id="question-card-turn" className="skill-map-size" onClick={() => turn.turn(face === 'map' ? -1 : 1)}>
							{face === 'map' ? 'About' : 'Map'}
						</button>
					</p>
					<h1 id="discovery-title" ref={heading} tabIndex={-1} style={flowName(`question-${entry.id}`)}>{entry.hook}</h1>
					{face === 'map' ? <MapGraph map={map} selected={picked} onSelect={setPicked} here="Start here" label={label} /> : (
						<div className="question-card-back">
							<p className="question-card-goal">By the end you can {lowerFirst(entry.goal)}.</p>
							<div className="discovery-use">
								<p className="discovery-use-label">
									<label htmlFor="discovery-use">Where will you use this?</label>{' '}
									<span id="discovery-use-note">Optional. Socratink sets its examples there.</span>
								</p>
								<input id="discovery-use" name="use" type="text" autoComplete="off" placeholder="Your job, a class, a project"
									maxLength={mapUseLimit} aria-describedby="discovery-use-note" value={use} onChange={(event) => onUse(event.target.value)} />
							</div>
							<p className="discovery-source">Follows {entry.source}</p>
						</div>
					)}
				</div>
				{room && (
					<RoomSheet key={room.id} putRef={putSheet} stone={() => card.current?.querySelector(`[data-id="${CSS.escape(room.id)}"] .skill-map-node`)}
						onAway={() => setPicked(undefined)} back="Map"
						band={<span className="skill-map-kicker">{room.here ? 'Start here' : room.goal ? 'Goal' : `Room ${map.rooms.indexOf(room) + 1} of ${map.rooms.length}`}</span>}>
						<RoomDetails map={map} room={room} />
						{answer !== undefined && (
							<div className="skill-map-said" role="group" aria-label="Your answer in this room">
								<figure><figcaption>Your answer</figcaption><blockquote>{answer || 'I don’t know yet'}</blockquote></figure>
							</div>
						)}
					</RoomSheet>
				)}
			</div>
			{children}
		</section>
	);
}

/** Puts the way back in the header's row, beside the wordmark's ink dot, where the wordmark's name is on other pages
 * (question-card.css hides the name here), in the row's own keyboard order. With no header it stays in the page. */
function HeaderSlot({ children }: { children: ReactNode }) {
	const [slot, setSlot] = useState<HTMLElement | null>();
	useLayoutEffect(() => {
		const brand = document.querySelector('.app-header-row > .brand-lockup');
		if (!brand) { setSlot(null); return; }
		const host = document.createElement('div');
		host.className = 'question-card-back-slot';
		brand.after(host);
		document.body.classList.add('question-card-on');
		setSlot(host);
		return () => { host.remove(); document.body.classList.remove('question-card-on'); };
	}, []);
	return slot ? createPortal(children, slot) : slot === null ? children : null;
}
