import { useContext } from 'react';
import { Button } from '@/components/ui/button';
import { checkHint, checkTimeWords, practiceSoon, practiceWarning } from '../learning/skill-map-view.ts';
import { RoomCheck } from './turn-view.tsx';
import { goalLine } from '../learning/placement-view.ts';
import type { ConversationOpening as Opening } from '../server/room-start.ts';

/** What a room begun from the library shows before the learner says anything. Code wrote all of it
 * (room-start.ts): the room, what they will be able to do, their own placement answer, a short lesson
 * when they missed the room or, the first time they study it, its assigned reading, and one question.
 * Nothing here speaks in the learner's name.
 * `opening` is undefined for the moment the question is still on its way: the room shows at once. */
export function RoomOpening({ room, opening, said, skipped, earlier = false, settled = false, failed = false, onRetry }: {
	room: { roomTitle: string; canDo?: string }; opening?: Opening; said?: string; skipped?: boolean; earlier?: boolean;
	/** The server has no opening for this room (a drafted map): its name and goal are all there is, nothing loads. */
	settled?: boolean;
	/** The server did not answer: the question cannot show, so say so and offer to ask again. */
	failed?: boolean; onRetry?: () => void;
}) {
	// Back before this room's own check opens ("Practice now"): say it is practice, and when the check is (prod dogfood, 2026-12-18).
	// The stored visit mode decides (visit-mode.ts); the map's room check only gives the time. An opening stored before
	// visits had a mode falls back to the map's check being ahead.
	const roomCheck = useContext(RoomCheck);
	const practiceAt = roomCheck?.title === room.roomTitle && Date.parse(roomCheck.at) > Date.now() ? roomCheck.at : undefined;
	const practice = opening?.mode ? opening.mode === 'practice' : practiceAt !== undefined;
	const soon = practiceAt && practiceSoon(practiceAt, Date.now()) ? ` ${practiceWarning}` : '';
	const checkLine = practiceAt ? `Your check from memory still opens ${checkTimeWords(practiceAt, Date.now())}, on Home.${soon}` : 'This won\'t move your check.';
	// The judge marks any answer under a lesson or reading as help (skill-map-judge.ts). Shown before the learner has read, so it never says they did.
	if (opening?.move === 'again') return earlier
		? <li className="history-step room-opening room-opening-earlier again-earlier"><p className="room-opening-question">{opening.question}</p></li>
		: <section><h2 className="again-question" id="room-opening-question">{opening.question}</h2></section>;
	const helpLine = `Your answer is marked this way because the ${opening?.move !== 'due' && opening?.reading ? 'reading' : 'lesson'} comes first.`;
	// A due room asks the question Home showed (due-check.ts). One stored before that asks the learner to start it.
	const body = opening?.move === 'due' ? <>
		<p className="room-opening-room">{room.roomTitle}</p>
		{opening.question ? <>
			<p className="room-opening-question" id={earlier ? undefined : 'room-opening-question'}>{opening.question}</p>
			{!earlier && <p className="room-opening-hint">{checkHint(opening.helpedUntil, Date.now())}</p>}
		</> : <p className="room-opening-question">{earlier ? 'Check from memory' : 'Send a message to start your check from memory.'}</p>}
	</> : <>
		<header className="room-opening-head">
			<p className="room-opening-room">{room.roomTitle}</p>
			{room.canDo && !opening?.page && <p className="room-opening-goal">{goalLine(room.canDo)}</p>}
		</header>
		{practice ? null : said ? <figure className="room-opening-said">
			<figcaption>You wrote</figcaption>
			<p>“{said}”</p>
		</figure> : skipped && <p className="room-opening-said">You said you did not know this yet.</p>}
		{opening?.lesson && <p className="room-opening-lesson">{opening.lesson}</p>}
		{opening?.reading && <figure className="room-opening-reading">
			<figcaption>Read first, about {opening.reading.minutes} minutes</figcaption>
			<p className="room-opening-reading-title">
				<a href={opening.reading.url} target="_blank" rel="noopener noreferrer">{opening.reading.title}</a>
			</p>
			<p className="room-opening-reading-where">{opening.reading.author}. {opening.reading.section}.</p>
			<p className="room-opening-reading-how">Read it once, alone. Then close it and answer from memory.</p>
		</figure>}
		{opening && <p className="room-opening-question" id={earlier ? undefined : 'room-opening-question'}>{opening.question}</p>}
		{/* The map marks an answer under the lesson or reading as help (room-start.ts). The room says so before the
			answer: the learner was told only on the map, afterwards (phone dogfood, 2026-12-17). */}
		{/* "With help" only when a lesson or reading shows: a bare question can count as unaided (audit thread). */}
		{!earlier && opening && practice ? (opening.lesson || opening.reading
			? <p className="room-opening-hint"><span className="room-opening-help">Practice, with help.</span> {helpLine} {checkLine}</p>
			: <p className="room-opening-hint">Practice. {checkLine}</p>
		) : !earlier && (opening?.lesson || opening?.reading) && (
			<p className="room-opening-hint"><span className="room-opening-help">With help.</span> {helpLine} Later, try without it.</p>
		)}
		{!opening && failed && !earlier && <p className="room-opening-failed" role="alert">
			The question did not load. <Button variant="ghost" className="discovery-quiet" type="button" onClick={onRetry}>Try again</Button>
		</p>}
	</>;
	return earlier
		? <li className="history-step room-opening room-opening-earlier">{body}</li>
		: <section className="room-opening" aria-label={`Room: ${room.roomTitle}`} aria-busy={!opening && !settled}>{body}</section>;
}
