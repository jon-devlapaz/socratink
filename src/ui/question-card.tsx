import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { placementMarkWords, suggestedStart, type PlacementMark } from '../learning/placement-view.ts';
import type { MapView } from '../learning/skill-map-view.ts';
import { mapUseLimit } from '../learning/map-use.ts';
import { MapGraph, RoomDetails, RoomSheet } from './skill-map.tsx';

/** A question's page on Home, as the paper map card (question page as a card, 2026-12-19; Jon on the old page: a form).
 * One face and no back: the card holds the question and its rooms as stones, drawn as the map page draws them. All
 * else is a sheet of paper that lifts off what the learner tapped and settles back onto it (paper-sheet.ts): a stone
 * lifts its room, and one quiet control lifts what the map is for, what it follows and where the learner will use it.
 * The way on is pinned under the card (discovery.tsx passes it as children). */

/** `said` is empty when the learner pressed "I don't know yet". */
export type Answer = { said: string; mark: PlacementMark | 'pending' };
type Room = MapView['rooms'][number];
type Lifted = { about: true; id?: undefined } | { about?: undefined; id: string };

const counts = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** "Three" for 3, for a line that starts with a count. */
export const countWord = (count: number): string => counts[count] ?? String(count);
const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
const markWords = (answer: Answer) => answer.mark === 'pending' ? 'checking' : placementMarkWords[answer.mark];

/** The library map as the map page's drawing takes it, before the learner owns a copy. A room that builds on no other
 * is open; the room they would start in is where they stand; a room they answered in placement is on their trail. */
function cardMap(entry: LibraryEntry, answers: readonly Answer[], start: number): MapView {
	// A library read before doors were sent still draws its stones.
	const doors = entry.doors ?? [];
	return { goal: entry.goal, targetLevel: 4, clearedCount: 0, otherBranches: [], doors,
		rooms: entry.rooms.map((room, index) => ({ ...room, here: index === start, helped: false, visited: Boolean(answers[index]),
			state: doors.some((door) => door.to === room.id) ? 'later' as const : 'open' as const })) };
}

type QuestionCardProps = { entry: LibraryEntry; answers: readonly Answer[]; use: string; onUse: (use: string) => void;
	heading: RefObject<HTMLHeadingElement | null>; titleStyle?: CSSProperties;
	/** The way back to All questions, over the card, and the way on, pinned under it. */
	back: ReactNode; children: ReactNode };

export function QuestionCard({ entry, answers, use, onUse, heading, titleStyle, back, children }: QuestionCardProps) {
	const placed = answers.length >= entry.questions.length && answers.every((answer) => answer.mark !== 'pending');
	const start = placed ? suggestedStart(answers.map((answer) => answer.mark as PlacementMark), entry.rooms.length) : 0;
	const map = useMemo(() => cardMap(entry, answers, start), [entry, answers, start]);
	const [lifted, setLifted] = useState<Lifted>();
	const card = useRef<HTMLDivElement>(null);
	const about = useRef<HTMLButtonElement>(null);
	const deck = useRef<HTMLDivElement>(null);
	const put = useRef<(() => void) | undefined>(undefined);
	/** What the open sheet came off: focus goes back to it once the sheet has settled. */
	const from = useRef<HTMLElement | null>(null);
	const stoneOf = (id: string) => card.current?.querySelector<HTMLElement>(`[data-id="${CSS.escape(id)}"] .skill-map-node`);
	// A lifted sheet takes focus on its name, so a screen reader says what it is; settled, focus is back on its stone.
	useEffect(() => {
		if (lifted) deck.current?.querySelector<HTMLElement>('.skill-map-sheet h3')?.focus({ preventScroll: true });
		else from.current?.focus({ preventScroll: true });
		if (!lifted) from.current = null;
	}, [lifted]);
	const lift = (next: Lifted) => {
		from.current = next.about ? about.current : stoneOf(next.id)?.closest('button') ?? null;
		setLifted(next);
	};
	const index = lifted?.id === undefined ? -1 : map.rooms.findIndex((room) => room.id === lifted.id);
	const room = map.rooms[index];
	const answer = answers[index];
	const label = (each: Room) => {
		const said = answers[map.rooms.indexOf(each)];
		return [each.title, each.here ? 'start here' : undefined, each.goal ? 'goal' : undefined, said && `your answer ${markWords(said)}`].filter(Boolean).join(', ');
	};
	return (
		<section className="discovery discovery-preview question-page" aria-labelledby="discovery-title">
			{back}
			{/* A tap on the card under a lifted sheet puts the sheet back, as a hand would: the card takes no taps of its own then. */}
			<div ref={deck} className="skill-map-deck question-deck" onClick={(event) => { if (lifted && event.target === event.currentTarget) put.current?.(); }}>
				<div ref={card} className="skill-map-card question-card" data-face="map" inert={lifted ? true : undefined}>
					<p className="skill-map-band">
						<span className="skill-map-field">{entry.field}</span>
						<button ref={about} type="button" id="question-about" className="skill-map-size" aria-haspopup="dialog" onClick={() => lift({ about: true })}>About this question</button>
					</p>
					<h1 id="discovery-title" ref={heading} tabIndex={-1} className="question-title" style={titleStyle}>{entry.hook}</h1>
					<MapGraph map={map} selected={lifted?.id} onSelect={(id) => lift({ id })} label={label} hereWords="Start here" />
				</div>
				{room && (
					<RoomSheet key={room.id} putRef={put} stone={() => stoneOf(room.id)} onAway={() => setLifted(undefined)} back="Done"
						band={<span className="skill-map-kicker">{room.here ? 'Start here' : room.goal ? 'Goal' : `Room ${index + 1} of ${map.rooms.length}`}</span>}>
						<RoomDetails map={map} room={room} />
						{answer && (
							<div className="skill-map-said" role="group" aria-label="Your answer here">
								<figure>
									<figcaption>Your answer · {markWords(answer)}</figcaption>
									<blockquote>{answer.said || 'I don’t know yet'}</blockquote>
								</figure>
							</div>
						)}
					</RoomSheet>
				)}
				{lifted?.about && (
					<RoomSheet putRef={put} stone={() => about.current} onAway={() => setLifted(undefined)} back="Done"
						band={<span className="skill-map-kicker">{entry.field}</span>}>
						<section className="skill-map-details question-about" aria-labelledby="question-about-title">
							<h3 id="question-about-title" tabIndex={-1}>About this question</h3>
							<p className="skill-map-can">{countWord(entry.rooms.length)} rooms. By the end you can {lowerFirst(entry.goal)}.</p>
							<p className="discovery-source">Follows {entry.source}</p>
							{/* Enter in the field is "that is my answer": the sheet settles back and the words stay with the card. */}
							<form className="discovery-use" onSubmit={(event) => { event.preventDefault(); put.current?.(); }}>
								<p className="discovery-use-label">
									<label htmlFor="discovery-use">Where will you use this?</label>{' '}
									<span id="discovery-use-note">Optional. Socratink sets its examples there.</span>
								</p>
								<input id="discovery-use" name="use" type="text" autoComplete="off" enterKeyHint="done" placeholder="Your job, a class, a project"
									maxLength={mapUseLimit} aria-describedby="discovery-use-note" value={use} onChange={(event) => onUse(event.target.value)} />
							</form>
						</section>
					</RoomSheet>
				)}
			</div>
			{children}
		</section>
	);
}
