import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useStillWanted } from './still-wanted.ts';
import { checkHint, checkTimeWords, nextCheckWords, practiceSoon, practiceWarning, readyToCheck, type DueRoom, type MapListing, type OpenGoal } from '../learning/skill-map-view.ts';
import type { WaitingQuestion } from '../learning/ask-again.ts';
import { pageRoomId } from '../learning/skill-map.ts';
import { cantTell } from './client/ask-again.ts';
import { conversationSwitchGuidance } from './client/conversation.ts';

/** A room ready to check, with the map it belongs to (readyToCheck). */
export type HomeRoom = DueRoom & { mapId: string; mapTitle: string };

type Line = 'room' | 'goal' | 'again';

/** Home for a learner who already has work: their next step as one quiet line under the writing box (Jon, 2026-12-27:
 * "Our North Star ui is the first encounter", so nothing stands over it). The line is the room that has waited longest for
 * its check; with none due, a goal from the learner's page left before its map was made, else the room to work in on the map
 * last worked on. A goal keeps a line of its own under a check that is due, since nothing else leads back to it for a guest.
 * Everything more is on Your maps, one tap away on the shelf's head (discovery.tsx). */
export function HomeNext({ maps, open, waiting, onAgain, onDrop, onOpenGoal, now, onCheck, onContinue, away }: {
	/** The learner's maps in use, archived maps already left out. Empty only with `open`. */
	maps: readonly MapListing[];
	/** The page goal left unfinished before its map was made, and the way back to its chat: false when it did not open. */
	open?: OpenGoal;
	onOpenGoal: (id: string) => boolean;
	/** A question of the learner's own that is back today, and the way to its card: false when it did not open. */
	waiting?: WaitingQuestion | 'dropped';
	onAgain: (question: WaitingQuestion) => boolean;
	/** Lets that question go, so it is never asked. Throws when no answer came. */
	onDrop: (question: WaitingQuestion) => Promise<void>;
	now: number;
	/** Starts a check from memory on the room in a new conversation, while it is still `wanted`. False when it did not start. */
	onCheck: (room: HomeRoom, wanted: () => boolean) => Promise<boolean>;
	/** Starts work on the map's next room in a new conversation, while it is still `wanted`. False when it did not start. */
	onContinue: (map: MapListing, wanted: () => boolean) => Promise<boolean>;
	/** Another page is open over Home, or words were just sent from it: a room still opening is called off, and its line is ready again. */
	away?: boolean;
}) {
	const [opening, setOpening] = useState<Line>();
	const [failed, setFailed] = useState<string>();
	const { stillWanted } = useStillWanted(away);
	const [dropping, setDropping] = useState(false);
	const dropped = useRef<HTMLParagraphElement>(null);
	const pressedDrop = useRef(false);
	// The key pressed is gone, so focus goes to the words that say what it did.
	useEffect(() => { if (waiting === 'dropped' && pressedDrop.current) { pressedDrop.current = false; dropped.current?.focus(); } }, [waiting]);
	const drop = async (question: WaitingQuestion) => {
		if (dropping) return;
		setDropping(true);
		setFailed(undefined);
		pressedDrop.current = true;
		await onDrop(question).catch(() => setFailed(cantTell));
		setDropping(false);
	};
	useEffect(() => { if (away) setOpening(undefined); }, [away]);
	const due = readyToCheck(maps)[0];
	const recent = [...maps].sort((a, b) => b.lastActiveAt.localeCompare(a.lastActiveAt));
	// The latest map with a room open, so the line has somewhere to go when any map does.
	const latest = due || open ? undefined : recent.find((map) => map.next) ?? recent[0];
	const next = latest?.next;
	// Before the room's own check opens, the work is practice, and the line says when the check is (onboarding, 2026-12-18).
	const checkAt = latest?.start ? undefined : next?.checkAt;
	// With no answer yet: the learner's own room is one they opened, and a page room is drawn only once its question is asked.
	const fresh = latest?.start && !next?.here && next?.id !== pageRoomId;
	const press = async (line: Line, start: (wanted: () => boolean) => Promise<boolean> | boolean, told: string) => {
		// A second tap on the same line is the same press. On the other line, the latest press wins and calls off the first.
		if (opening === line) return;
		const wanted = stillWanted();
		setOpening(line);
		setFailed(undefined);
		const opened = await Promise.resolve(start(wanted)).catch(() => false);
		if (!opened && wanted()) {
			setOpening(undefined);
			setFailed(told);
		}
	};
	const line = (id: Line, words: ReactNode, start: (wanted: () => boolean) => Promise<boolean> | boolean, told: string, ready?: boolean) => (
		<button type="button" className="home-next-line" data-due={ready || undefined} data-goal={id === 'goal' || undefined} aria-busy={opening === id || undefined}
			onClick={() => void press(id, start, told)}>
			<span className={opening === id ? 'sr-only' : 'home-next-words'}>{words}</span>
			<span role="status">{opening === id && 'Opening…'}</span>{'\u00a0'}
			<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h13.5M13 6.5l5.5 5.5-5.5 5.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
		</button>
	);
	const roomFailed = 'That did not open. Check your connection and try again.';
	const inMap = (title: string) => <span className="sr-only"> in {title}</span>;
	const helped = due && Date.parse(due.helpedUntil ?? '') > now;
	return (
		<section className="home-next" aria-label="Your next step">
			{due && line('room', <>Ready to check: {due.title}{inMap(due.mapTitle)}</>, (wanted) => onCheck(due, wanted), roomFailed, true)}
			{helped && <p className="home-next-note">{checkHint(due.helpedUntil, now)}</p>}
			{waiting === 'dropped' ? <p className="home-next-note" ref={dropped} role="status" tabIndex={-1}>You won’t be asked this again. It’s still in its chat.</p>
				: waiting && <>
					{line('again', <>From memory: {waiting.question}</>, () => onAgain(waiting), conversationSwitchGuidance)}
					<button type="button" className="ask-again-key home-next-drop" aria-busy={dropping || undefined} aria-label={`Don’t ask me this: “${waiting.question}”`} onClick={() => void drop(waiting)}>Don’t ask me this</button>
				</>}
			{latest && next && line('room', <>{fresh ? 'Start' : checkAt ? 'Practice' : 'Continue'} {next.title}{inMap(latest.title)}</>, (wanted) => onContinue(latest, wanted), roomFailed)}
			{checkAt && <p className="home-next-note">{next?.earned && `${next.earned} `}Check from memory {checkTimeWords(checkAt, now)}.{practiceSoon(checkAt, now) && ` ${practiceWarning}`}</p>}
			{latest && !next && <p className="home-next-note">{latest.nextCheckAt ? nextCheckWords(latest.nextCheckAt, now) : 'Every room on your last map is cleared.'}</p>}
			{open && line('goal', <>Continue: {open.goal}</>, () => onOpenGoal(open.id), conversationSwitchGuidance)}
			{failed && <p className="home-next-error" role="alert">{failed}</p>}
		</section>
	);
}
