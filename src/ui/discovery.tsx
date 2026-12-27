import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type FormEvent, type ReactNode } from 'react';
import { pageGoals } from './client/page-goals.ts';
import { tray } from './client/tray.ts';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { InkKey } from './ink-key.tsx';
import { bookId, LibraryShelf } from './library-shelf.tsx';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { curatedHomeId, placementHeadline, placementMarkWords, suggestedStart, type PlacementMark } from '../learning/placement-view.ts';
import { appConfig } from '../config/app.config.ts';
import { mapUseLimit } from '../learning/map-use.ts';
import { readBrowserStorage, removeBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';
import { useBackSteps } from './client/back-steps.ts';
import { saveCuratedMap, sendPlacement } from './client/discovery.ts';
import { clearPlacementDraft, readPlacementDraft, writePlacementDraft } from './client/placement-draft.ts';
import { flowName, flowTo } from './flow-transition.ts';
import { useStillWanted } from './still-wanted.ts';

/** Home with the library: say what you would like to understand, or take a book from the shelf. A book opens its
 * map, where the learner can find where they stand, then begin. Code asks the placement questions and the server
 * grades them (placement-route.ts); the tutor joins when the learner begins a room. Shown only while the
 * conversation is empty (discovery.css). */

type Room = LibraryEntry['rooms'][number];
type Screen = 'home' | 'preview' | 'place' | 'result';
/** `said` is empty when the learner pressed "I don't know yet". */
type Answer = { said: string; mark: PlacementMark | 'pending' };

type DiscoveryProps = {
	library: LibraryEntry[];
	/** Library maps the learner already has: Your maps holds them, so the shelf leaves them out. */
	owned?: ReadonlySet<string>;
	userId: string;
	onOpenMap?: (id: string) => void;
	/** Opens a conversation on the room. False when it could not open, so the page can say so. */
	/** `said` is the learner's own placement answer for that room: '' when they said they did not know yet.
	 * `use` is where they said they will use the map, when they said. */
	/** Opens the room, unless `wanted` says the learner has gone another way meanwhile. */
	onBegin: (entry: LibraryEntry, room: Room, said: string | undefined, use: string | undefined, wanted: () => boolean) => Promise<boolean>;
	/** The next step of a learner who has work (home-next.tsx): one line under the writing box. */
	next?: ReactNode;
	/** The way to Your maps, on the shelf's head, for a learner who has maps. */
	maps?: { ready: number; onOpen: (link: HTMLElement) => void };
	/** Another page (History, Your maps, Settings) is open over Home. */
	away?: boolean;
};

/** Long enough to watch the room clear and the words land (fog 420ms), short enough not to wait. */
const holdMs = 800;
/** Room for any honest answer, and far below what the server takes (chat-message.ts). */
const maxAnswer = 1_000;
const homePlaceholder = 'I’m trying to understand why prices rise…';
/** With the learner's page in the tray: not a summary of it, the part they are stuck on. */
const pagePlaceholder = 'What doesn’t make sense yet?';
/** Told on each change of Home's screen. */
export const homeScreenEvent = 'socratink:home-screen';
const counts = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** Authored icons in the composer's 1.5 stroke (conversation-layout.tsx), not text glyphs. */
const backIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const sendIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19V5.5M6.5 11 12 5.5 17.5 11" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** Each screen of a map is one step in from Home. */
const stepsTo = (screen: Screen) => screen === 'home' ? 0 : screen === 'preview' ? 1 : 2;
const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');

export function Discovery({ library, owned, userId, onBegin, onOpenMap, next, maps, away }: DiscoveryProps) {
	// A card another page sent the learner to opens on its map, once (Your maps, the map title's switcher).
	const [sent] = useState(() => library.find((topic) => topic.id === readBrowserStorage(appConfig.homeCardOpenStorageKey).value));
	const [screen, setScreen] = useState<Screen>(sent ? 'preview' : 'home');
	const [entry, setEntry] = useState(() => sent ?? library[0]!);
	// A map another page sent the learner to opens on its kept writing, if this tab has some (placement-draft.ts).
	const [kept] = useState(() => sent && readPlacementDraft(userId, sent.id, sent.questions));
	const [answers, setAnswers] = useState<Answer[]>(() => (kept?.answers ?? []) as Answer[]);
	/** The map the answers, the draft and the use line belong to. It changes only when another map is opened. */
	const owner = useRef(sent?.id ?? '');
	const [draft, setDraft] = useState(() => kept?.draft ?? '');
	/** Where the learner will use this map: one optional line on the preview, kept with the map (map-use.ts). It is asked
	 * before any teaching, so the tutor sets its examples there from the first turn (PEDAGOGY.md rule 7). */
	const [use, setUse] = useState(() => kept?.use ?? '');
	/** The answer just sent is landing on its room; the next question waits for it. */
	const [lifting, setLifting] = useState(false);
	const [picked, setPicked] = useState<number>();
	const [begin, setBegin] = useState<'idle' | 'starting' | 'map' | 'failed'>('idle');
	const [news, setNews] = useState('');
	useEffect(() => { removeBrowserStorage(appConfig.homeCardOpenStorageKey); }, []);
	useEffect(() => {
		// A sent answer shown through the hold is not a draft.
		const map = library.find((topic) => topic.id === owner.current);
		if (map) writePlacementDraft(userId, { mapId: map.id, answers: answers.map((answer, index) => ({ ...map.questions[index]!, ...answer })),
			draft: lifting ? '' : draft, use }, map.questions[answers.length]);
	}, [userId, library, answers, draft, use, lifting]);
	const heading = useRef<HTMLHeadingElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	/** Grades for a map the learner left for another are dropped. */
	const run = useRef(0);
	const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
	/** Every move to another screen or page, and leaving Home, calls off a room or map that is still opening. */
	const { stillWanted, callOff } = useStillWanted(away);
	useEffect(() => { if (away) setBegin('idle'); }, [away]);
	const openRoom = async (room: Room, said?: string) => {
		const wanted = stillWanted();
		setBegin('starting');
		const opened = await onBegin(entry, room, said, use.trim() || undefined, wanted);
		if (opened) clearPlacementDraft(userId);
		else if (wanted()) setBegin('failed');
		return opened;
	};
	// A map opened from another page takes focus on its heading, as a move between screens does.
	const moved = useRef(Boolean(sent));
	/** The screen being shown or on its way in: a screen change waits a frame for the glide (flow-transition.ts),
	 * so a Back pressed in that frame steps back from where the learner is going, not from where they were. */
	const target = useRef(screen);
	/** Back's history entries follow the target at once, so Back works from the moment a screen is chosen. */
	const [steps, setSteps] = useState(() => stepsTo(screen));

	useEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		const before = input?.placeholder;
		if (input) {
			input.dataset.homePlaceholder = homePlaceholder;
			if (document.body.classList.contains('conversation-empty')) input.placeholder = homePlaceholder;
		}
		document.body.classList.add('discovery-on');
		return () => {
			clearTimeout(hold.current);
			document.body.classList.remove('discovery-on', 'discovery-deep', 'discovery-begin');
			if (input) {
				const shown = input.dataset.homePlaceholder;
				delete input.dataset.homePlaceholder;
				if (input.placeholder === shown && before) input.placeholder = before;
			}
		};
	}, []);
	const goal = useSyncExternalStore(pageGoals.subscribe, pageGoals.current);
	/** Safari does not make the field tall enough for faint words that run over several lines, so a goal is measured as written words are. */
	useLayoutEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!input || !goal) return;
		// The same goal by hand (hand-goal.tsx) can take more lines than it does in type.
		const hand = document.querySelector<HTMLElement>('.hand-goal');
		const fit = () => {
			input.style.minHeight = '';
			if (input.value) return;
			const twin = input.cloneNode() as HTMLTextAreaElement;
			twin.value = goal;
			// Goals can't be scrolled to, so the field's own limit doesn't hold for them.
			twin.style.maxHeight = 'none';
			input.after(twin);
			const { paddingTop, paddingBottom } = getComputedStyle(input);
			const height = Math.max(twin.getBoundingClientRect().height, (hand?.offsetHeight ?? 0) + parseFloat(paddingTop) + parseFloat(paddingBottom));
			twin.remove();
			if (height > input.getBoundingClientRect().height) input.style.minHeight = `${height}px`;
		};
		fit();
		input.addEventListener('input', fit);
		window.addEventListener('resize', fit);
		// The row of controls is inset by the text size, so it changes width when the text grows, even though the window does not.
		const controls = document.querySelector('.composer-footer');
		let frame = 0;
		const larger = new ResizeObserver(() => {
			cancelAnimationFrame(frame);
			frame = requestAnimationFrame(fit);
		});
		if (controls) larger.observe(controls);
		if (hand) larger.observe(hand);
		return () => {
			larger.disconnect();
			cancelAnimationFrame(frame);
			input.style.minHeight = '';
			input.removeEventListener('input', fit);
			window.removeEventListener('resize', fit);
		};
	}, [goal, screen]);
	const hasPage = useSyncExternalStore(tray.subscribe, () => Boolean(tray.read().thing || tray.read().reading));
	useEffect(() => {
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!input) return;
		const words = goal ?? (hasPage ? pagePlaceholder : homePlaceholder);
		input.dataset.homePlaceholder = words;
		if (!document.body.classList.contains('conversation-empty')) return;
		input.placeholder = words;
	}, [hasPage, goal]);
	// Each screen starts at its top with focus on its heading; placement puts the caret in the answer.
	useEffect(() => {
		document.body.classList.toggle('discovery-deep', screen !== 'home');
		document.body.classList.toggle('discovery-begin', screen === 'home');
		window.dispatchEvent(new Event(homeScreenEvent));
		if (!moved.current) return;
		heading.current?.closest('.conversation-layout')?.scrollTo({ top: 0 });
		// Back from a map lands on its book, brought into view: on a short screen the shelf is below the fold.
		if (screen === 'home') {
			const book = document.getElementById(bookId(entry.id));
			book?.scrollIntoView({ block: 'center', inline: 'nearest' });
			book?.focus({ preventScroll: true });
		}
		else if (screen === 'place') field.current?.focus({ preventScroll: true });
		else {
			// A map sent from another page mounts before the page shows Home (chat-surface sets conversation-empty),
			// and a hidden heading takes no focus, so wait for it to show, unless the learner has moved focus by then.
			const until = performance.now() + 3_000;
			let frame = 0;
			const focusShown = (first: boolean) => {
				const target = heading.current;
				if (!target || (!first && document.activeElement && document.activeElement !== document.body)) return;
				if (target.checkVisibility({ visibilityProperty: true })) target.focus({ preventScroll: true });
				else if (performance.now() < until) frame = requestAnimationFrame(() => focusShown(false));
			};
			focusShown(true);
			return () => cancelAnimationFrame(frame);
		}
	}, [screen, entry]);

	/** Moving between the screens of one map keeps the learner's answers: Back costs nothing. Only opening
	 * another map starts it clean. */
	const go = (next: Screen, topic = entry, room?: number) => {
		clearTimeout(hold.current);
		callOff();
		moved.current = true;
		if (next !== 'home' && topic.id !== owner.current) {
			owner.current = topic.id;
			run.current += 1;
			// Writing this tab kept for the map comes back (the logo or a reload left it); any other map opens clean.
			const kept = readPlacementDraft(userId, topic.id, topic.questions);
			setAnswers((kept?.answers ?? []) as Answer[]);
			setDraft(kept?.draft ?? '');
			setUse(kept?.use ?? '');
		}
		const from = target.current;
		target.current = next;
		setSteps(stepsTo(next));
		const apply = () => {
			// A sent answer shown through the hold is not a draft: it must not wait in the field for the next question.
			if (lifting) setDraft('');
			setEntry(topic);
			setLifting(false);
			setPicked(room);
			setBegin('idle');
			setNews('');
			setScreen(next);
		};
		// Another screen of the same flow glides there (only crossfades with Reduce Motion).
		if (next !== from) flowTo(apply);
		else apply();
	};

	// Browser Back does what the screen's own Back does, and leaves Socratink only from Home.
	const stepBack = () => {
		if (target.current !== 'home') go(target.current === 'preview' ? 'home' : 'preview');
	};
	useBackSteps(steps, stepBack);

	const record = (said?: string) => {
		if (lifting || answers.length >= entry.questions.length) return;
		const index = answers.length;
		const token = run.current;
		const room = entry.rooms[index]!;
		setAnswers((all) => [...all, { said: said ?? '', mark: 'pending' }]);
		// A typed answer stays in the field through the hold, read-only, so the learner sees what is being read.
		if (!said) setDraft('');
		setLifting(true);
		setNews('Checking your answer.');
		void sendPlacement(curatedHomeId(userId, entry.id), room.id, said).then((mark) => {
			if (run.current !== token) return;
			setAnswers((all) => all.map((answer, each) => each === index ? { ...answer, mark } : answer));
			setNews(`${room.title}: ${placementMarkWords[mark]}.`);
		});
		hold.current = setTimeout(() => {
			if (index + 1 >= entry.questions.length) {
				// The trail regroups under the result's heading: each room glides to its new row.
				target.current = 'result';
				flowTo(() => { setDraft(''); setLifting(false); setScreen('result'); });
				return;
			}
			setDraft('');
			setLifting(false);
			// Answers stack up under the trail, so on a short screen the next writing field can fall below the fold.
			requestAnimationFrame(() => { const page = field.current?.closest('.conversation-layout'); page?.scrollTo({ top: page.scrollHeight }); });
		}, holdMs);
	};
	/** "Start at the beginning" opens the first room at once: two presses from the card to the first question.
	 * Placement stays the main way in, before any teaching (placement.ts grades every answer as unaided). */
	const startHere = async () => {
		if (begin === 'starting' || begin === 'map') return;
		await openRoom(entry.rooms[0]!, answers[0]?.said);
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const said = draft.trim();
		if (said) record(said);
		field.current?.focus({ preventScroll: true });
	};

	const back = (
		<Button variant="ghost" className="discovery-quiet discovery-back" type="button"
			onClick={stepBack}>
			{backIcon}Back
		</Button>
	);

	if (screen === 'home') return <Begin library={library} owned={owned} next={next} maps={maps} onOpen={(topic) => go('preview', topic)} />;

	if (screen === 'preview') {
		const placed = answers.length >= entry.questions.length;
		return (
			<section className="discovery discovery-preview" aria-labelledby="discovery-title">
				{back}
				<h1 id="discovery-title" ref={heading} tabIndex={-1} style={flowName(`question-${entry.id}`)}>{entry.hook}</h1>
				<p className="discovery-lede">{counts[entry.rooms.length] ?? entry.rooms.length} rooms. By the end you can {lowerFirst(entry.goal)}.</p>
				{/* Goal on top, so "Start here" is on the foot room, and opens it as "Start at the beginning" does: on a phone that key
				  * is below the screen (phone dogfood, 2026-12-22). */}
				<Trail entry={entry} answers={answers} start={0} starting={begin === 'starting'} onStart={() => { void startHere(); }} />
				<p className="discovery-source">Follows {entry.source}</p>
				<div className="discovery-use">
					<p className="discovery-use-label">
						<label htmlFor="discovery-use">Where will you use this?</label>{' '}
						<span id="discovery-use-note">Optional. Socratink sets its examples there.</span>
					</p>
					<input id="discovery-use" name="use" type="text" autoComplete="off" placeholder="Your job, a class, a project"
						maxLength={mapUseLimit} aria-describedby="discovery-use-note" value={use} onChange={(event) => setUse(event.target.value)} />
				</div>
				<div className="discovery-actions">
					<Button className="discovery-primary" type="button" onClick={() => go(placed ? 'result' : 'place')}>
						{placed ? 'See where I stand' : answers.length ? 'Carry on' : 'Find where I stand'}
					</Button>
					<p className="discovery-note">
						{answers.length ? `Your ${answers.length === 1 ? 'answer is' : 'answers are'} kept.` : `${counts[entry.questions.length]} short questions. A guess is a fine answer.`}
					</p>
					<Button variant="ghost" className="discovery-quiet" type="button" aria-busy={begin === 'starting' || undefined}
						aria-disabled={begin === 'starting' || undefined} onClick={() => { void startHere(); }}>
						{begin === 'starting' ? 'Opening…' : 'Start at the beginning'}
					</Button>
					{onOpenMap && (
						<Button variant="ghost" className="discovery-quiet" type="button" disabled={begin === 'map' || begin === 'starting'}
							onClick={async () => {
								const home = curatedHomeId(userId, entry.id);
								const wanted = stillWanted();
								setBegin('map');
								try { await saveCuratedMap(home); } catch { if (wanted()) setBegin('failed'); return; }
								if (!wanted()) return;
								setBegin('idle');
								onOpenMap(home);
							}}>
							{begin === 'map' ? 'Opening…' : 'Open the map'}
						</Button>
					)}
					{begin === 'failed' && <p className="discovery-error" role="alert" ref={showWhole}>That did not start. Check your connection and try again.</p>}
				</div>
			</section>
		);
	}

	if (screen === 'place') {
		const step = Math.min(lifting ? answers.length - 1 : answers.length, entry.questions.length - 1);
		const last = lifting ? answers[answers.length - 1] : undefined;
		const landed = last && last.mark !== 'pending' ? { mark: last.mark } : undefined;
		return (
			<section className="discovery discovery-place" aria-labelledby="discovery-title">
				{back}
				<h1 id="discovery-title" ref={heading} tabIndex={-1} className="discovery-context" style={flowName(`question-${entry.id}`)}>{entry.hook}</h1>
				<p className="sr-only" role="status">{news}</p>
				{/* The question is asked on an index card, the one the learner picked, and the answer is written on its lines.
				 * The card's head marks each question as its grade lands; no room is named, so nothing hints at an answer. */}
				<form className="discovery-ask discovery-sheet" onSubmit={submit}>
					<div className="discovery-sheet-head" aria-hidden="true">
						<span className="discovery-sheet-marks">
							{entry.questions.map((question, index) => (
								<span key={`${question.prompt}-${answers[index]?.mark ?? 'open'}`} className="discovery-mark" data-mark={answers[index]?.mark} data-here={index === step || undefined} />
							))}
						</span>
						<span className="discovery-ideas">{step + 1} of {entry.questions.length}</span>
					</div>
					<p key={step} className="discovery-question" id="discovery-question" data-checking={lifting || undefined}>{entry.questions[step]!.prompt}</p>
					<div className="discovery-answer" data-checking={lifting || undefined}>
						<label className="sr-only" htmlFor="discovery-answer">Your answer</label>
						<textarea ref={field} id="discovery-answer" name="answer" rows={2} autoComplete="off" placeholder="Your best guess"
							maxLength={maxAnswer} readOnly={lifting}
							aria-describedby="discovery-question" value={draft} onChange={(event) => setDraft(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
							}} />
						<div className="discovery-answer-actions">
							{/* While the answer is read, its key gives way to one quiet line; the status above says it to a screen reader. */}
							{lifting
								? <p className="discovery-checking" aria-hidden="true" data-landed={landed ? landed.mark : undefined}>
									{/* Once the grade lands, the card says it in words, and names the room now that it is answered. */}
									{landed ? `${entry.rooms[answers.length - 1]!.title}: ${placementMarkWords[landed.mark]}.` : 'Checking your answer'}
								</p>
								: (
									<Button variant="ghost" className="discovery-quiet" type="button"
										onClick={() => { record(); field.current?.focus({ preventScroll: true }); }}>
										I don’t know yet
									</Button>
								)}
							<div className="composer-send">
								<Button size="icon" type="submit" aria-label="Send answer" disabled={lifting || !draft.trim()}
									data-empty={draft.trim() ? undefined : ''}>
									{sendIcon}
								</Button>
							</div>
						</div>
					</div>
				</form>
			</section>
		);
	}

	const reading = answers.some((answer) => answer.mark === 'pending');
	const marks = answers.map((answer) => answer.mark as PlacementMark);
	const start = picked ?? suggestedStart(reading ? [] : marks, entry.rooms.length);
	const room = entry.rooms[start]!;
	return (
		<section className="discovery discovery-result" aria-labelledby="discovery-title">
			{back}
			{/* The heading stays one element as grades land, so keyboard focus stays on it; only its words change. */}
			<h1 id="discovery-title" ref={heading} tabIndex={-1} aria-live="polite">
				<span key={String(reading)}>
					{reading ? 'Reading your answers…' : placementHeadline(entry.rooms.map((each) => each.title.replaceAll(' ', '\u00a0')), marks)}
				</span>
			</h1>
			{!reading && <p className="discovery-lede">Start at {room.title}, or pick another room.</p>}
			{/* The key comes before the rooms: under them it fell below a laptop's fold (simulated learner, 2026-12-26). */}
			{!reading && (
				<div className="discovery-actions">
					<InkKey key={`${away}:${start}`} pendingLabel="Opening…" successLabel="Opened"
						onAction={async () => {
							if (!await openRoom(room, answers[entry.rooms.indexOf(room)]?.said)) throw new Error('not opened');
						}}>
						{`Start with ${room.title}`}
					</InkKey>
					{begin === 'failed' && <p className="discovery-error" role="alert">That did not start. Check your connection and try again.</p>}
				</div>
			)}
			<Trail entry={entry} answers={answers} start={reading ? undefined : start} onPick={reading ? undefined : (index) => { callOff(); setPicked(index); setBegin('idle'); }} />
		</section>
	);
}

/** What went wrong may be below the screen: the press that caused it was not. */
const showWhole = (words: HTMLElement | null) => words?.scrollIntoView({ block: 'nearest' });

type TrailProps = {
	entry: LibraryEntry; answers: readonly Answer[];
	/** Result: the room the learner will begin in, and how to pick another. */
	start?: number; onPick?: (index: number) => void;
	/** Preview: the start room's row opens it. */
	onStart?: () => void; starting?: boolean;
};

/** The map's rooms (the preview and the result; placement asks on a card and names no room), goal on top and the first room at the foot, as on the rail and the map page, so a
 * learner climbs the same way on every screen (map consolidation, 2026-12-11). One list for every screen,
 * so the map the learner previewed is the map that clears as they answer and the map they pick a room on. */
function Trail({ entry, answers, start, onPick, onStart, starting }: TrailProps) {
	const trail = (
		<ol className="discovery-trail" aria-label={`The ${entry.topic} map`}>
			{entry.rooms.map((room, index) => ({ room, index })).reverse().map(({ room, index }) => {
				const answer = answers[index];
				const content = (
					<>
						<span key={answer?.mark} className="discovery-mark" data-mark={answer?.mark} data-goal={room.goal || undefined} aria-hidden="true" />
						<span className="discovery-room-text">
							<span className="discovery-room-line">
								{room.goal && <span className="sr-only">Goal: </span>}
								<span className="discovery-room-title">{room.title}</span>
								{start === index && <span className="discovery-here">{starting ? 'Opening…' : 'Start here'}</span>}
							</span>
							{answer && <span className="discovery-said">“{answer.said || 'I don’t know yet'}”</span>}
							{answer?.mark === 'unchecked' && <span className="discovery-unchecked" aria-hidden="true">Not checked</span>}
							{answer && <span className="sr-only">{answer.mark === 'pending' ? 'Checking.' : `${placementMarkWords[answer.mark]}.`}</span>}
						</span>
					</>
				);
				return (
					<li key={room.id} style={flowName(`room-${index}`)}>
						{onPick && answers.length > 0 && index === answers.length - 1 && <p className="discovery-divider">You answered</p>}
						{onPick
							? (
								<label className="discovery-room discovery-pick">
									<input type="radio" name="discovery-start" className="discovery-radio" checked={start === index} onChange={() => onPick(index)} />
									{content}
								</label>
							)
							: onStart && start === index
								? <button type="button" className="discovery-room discovery-pick" aria-busy={starting || undefined} aria-disabled={starting || undefined} onClick={onStart}>{content}</button>
								: <div className="discovery-room" data-quiet={answer ? undefined : ''}>{content}</div>}
					</li>
				);
			})}
		</ol>
	);
	// One radio group: arrow keys move the choice, and a screen reader says how many rooms there are.
	return onPick ? <fieldset className="discovery-choose"><legend className="sr-only">Where to begin</legend>{trail}</fieldset> : trail;
}

/** Begin: Home's writing box and shelf. The heading stands over the composer, which is the real one in the dock
 * (begin.css brings it up under them); the whole library stands under it as a shelf of covers, each opening its map.
 * A learner who has work gets the same page: their next step is one line under the box, in place of the line that says
 * what Socratink does. The underline draws itself once on a device, and just stands there after: it is
 * marked when it has drawn, since Home can load hidden under a chat. */
function Begin({ library, owned, next, maps, onOpen }: { library: LibraryEntry[]; owned?: ReadonlySet<string>; next?: ReactNode;
	maps?: DiscoveryProps['maps']; onOpen: (topic: LibraryEntry) => void }) {
	// On the way back from a map the shelf's place is already on the page, so its books are there to take focus.
	const [slot, setSlot] = useState<HTMLElement | null>(() => document.getElementById('home-shelf'));
	useLayoutEffect(() => { setSlot(document.getElementById('home-shelf')); }, []);
	const [draws] = useState(() => !readBrowserStorage(appConfig.beginDrawnStorageKey).value);
	return (
		<section className="discovery discovery-begin" aria-labelledby="discovery-title">
			<h1 id="discovery-title" className="begin-title">
				What would you like to <span className="begin-ink" data-draws={draws || undefined}>understand?<svg viewBox="0 0 145 10" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M2 7Q51 1 143 5" onAnimationEnd={() => writeBrowserStorage(appConfig.beginDrawnStorageKey, '1')} /></svg></span>
			</h1>
			{!next && <p className="begin-line">Say it however it comes out. Socratink asks, you answer, and it teaches what you miss.</p>}
			{slot && createPortal(
				<>
					{next}
					<section className="begin-shelf" aria-labelledby="begin-shelf-title">
						<div className="begin-shelf-head">
							<h2 id="begin-shelf-title">From the library</h2>
							{maps && <Button variant="ghost" className="discovery-quiet begin-maps" type="button" onClick={(event) => maps.onOpen(event.currentTarget)}>
								Your maps{maps.ready > 1 && ` · ${maps.ready} ready`}
							</Button>}
						</div>
						<LibraryShelf library={library} owned={owned} onOpen={onOpen} />
					</section>
				</>,
				slot,
			)}
		</section>
	);
}
