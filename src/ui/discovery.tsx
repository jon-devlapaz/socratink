import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type FormEvent, type RefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { pageGoals } from './client/page-goals.ts';
import { tray } from './client/tray.ts';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { InkKey } from './ink-key.tsx';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { libraryPiles, pileCount } from '../learning/library-piles.ts';
import { roomCount } from '../learning/skill-map-view.ts';
import { curatedHomeId, placementHeadline, placementMarkWords, suggestedStart, type PlacementMark } from '../learning/placement-view.ts';
import { appConfig } from '../config/app.config.ts';
import { mapUseLimit } from '../learning/map-use.ts';
import { readBrowserStorage, removeBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';
import { useBackSteps } from './client/back-steps.ts';
import { saveCuratedMap, sendPlacement } from './client/discovery.ts';
import { clearPlacementDraft, readPlacementDraft, writePlacementDraft } from './client/placement-draft.ts';
import { flowName, flowTo } from './flow-transition.ts';

/** Home with the library: pick a question, see its map, find where you
 * stand, then begin. The library lays its questions out as paper flash cards side by side, and a
 * phone holds them as a deck: a first visitor sees what Socratink does (it asks) before reading
 * anything about it. Each card is the way in. Code asks the placement questions and the server grades them (placement-route.ts);
 * the tutor joins when the learner begins a room. The composer below the cards stays the way to name any
 * other topic. Shown only while the conversation is empty (discovery.css). */

type Room = LibraryEntry['rooms'][number];
type Screen = 'begin' | 'library' | 'preview' | 'place' | 'result';
/** `said` is empty when the learner pressed "I don't know yet". */
type Answer = { said: string; mark: PlacementMark | 'pending' };

type DiscoveryProps = {
	library: LibraryEntry[];
	userId: string;
	onOpenMap?: (id: string) => void;
	/** Opens a conversation on the room. False when it could not open, so the page can say so. */
	/** `said` is the learner's own placement answer for that room: '' when they said they did not know yet.
	 * `use` is where they said they will use the map, when they said. */
	/** Opens the room, unless `wanted` says the learner has gone another way meanwhile. */
	onBegin: (entry: LibraryEntry, room: Room, said: string | undefined, use: string | undefined, wanted: () => boolean) => Promise<boolean>;
	/** Home's desk for a learner who has maps (home-desk.tsx): it leads the library screen, and the cards
	 * below it become "Start something new". */
	desk?: ReactNode;
	/** Home opens on Begin (a writing box, with the library as a shelf under it) instead of the cards: a guest
	 * with no maps yet. Its "See all" opens the cards. */
	begin?: boolean;
	/** Another page (History, Your maps, Settings) is open over Home. */
	away?: boolean;
};

/** Long enough to watch the room clear and the words land (fog 420ms), short enough not to wait. */
const holdMs = 800;
/** Room for any honest answer, and far below what the server takes (chat-message.ts). */
const maxAnswer = 1_000;
const homePlaceholder = 'Photosynthesis, the French Revolution…';
const beginPlaceholder = 'I’m trying to understand why prices rise…';
/** With the learner's page in the tray: not a summary of it, the part they are stuck on. */
const pagePlaceholder = 'What doesn’t make sense yet?';
/** Told on each change of Home's screen (home-drawer.tsx shuts on it). */
export const homeScreenEvent = 'socratink:home-screen';
const counts = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** Authored icons in the composer's 1.5 stroke (conversation-layout.tsx), not text glyphs. */
const backIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const sendIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19V5.5M6.5 11 12 5.5 17.5 11" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>;
/** One drag on the question card: where it began, and the finger's last speed in px/ms. */
type Drag = { id: number; x: number; y: number; lastX: number; lastT: number; dx: number; speed: number; axis?: 'x' | 'y' };
/** Emil Kowalski's numbers for a small card: under 300ms, ease-out, a short travel, fast snap-back. */
const leavePx = 56;
const leaveMs = 200;
const enterPx = 40;
const enterMs = 260;
const snapMs = 180;
/** Below this width the cards stack into a deck, one in front (discovery.css). */
const deckQuery = '(max-width: 639.98px)';
const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
/** Moves the card on the compositor only: transform and opacity, by a transition that a finger can catch. */
function place(element: HTMLElement, x: number, opacity: number, ms: number) {
	// The press (discovery-cards.css) keeps its own short ease beside the move.
	element.style.transition = ms ? `transform ${ms}ms var(--ease-out), opacity ${ms}ms var(--ease-out), scale 120ms var(--ease-out)` : 'none';
	element.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
	element.style.opacity = opacity === 1 ? '' : String(opacity);
}
/** An open pile is one step in from the piles, and each screen of a map is one step more. From Begin the cards
 * are one step in, and a map opened from Begin's shelf is one step in from Begin. */
const stepsTo = (screen: Screen, pile: boolean, under = 0) => screen === 'begin' ? 0 : (screen === 'library' ? 0 : screen === 'preview' ? 1 : 2) + (pile ? 1 : 0) + under;
const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');

export function Discovery({ library, userId, onBegin, onOpenMap, desk, begin: beginHome, away }: DiscoveryProps) {
	// A card another page sent the learner to opens on its map, once (Your maps, the map title's switcher).
	const [sent] = useState(() => library.find((topic) => topic.id === readBrowserStorage(appConfig.homeCardOpenStorageKey).value));
	const [screen, setScreen] = useState<Screen>(sent ? 'preview' : beginHome ? 'begin' : 'library');
	/** A map opened from Begin's shelf steps back to Begin, not to the cards. */
	const fromShelf = useRef(false);
	/** How many steps the cards stand above Home's first screen: one under Begin, unless the map came from its shelf. */
	const under = () => beginHome && !fromShelf.current ? 1 : 0;
	// The phone deck opens on the card the learner last looked at; a card gone from the library falls back to the first.
	/** One pile of cards for each subject (library-piles.ts). With no pile open the cards on show are the piles' top
	 * cards; a pile that holds several maps opens into its own cards, and a pile of one is its map. */
	const piles = libraryPiles(library);
	const pileOf = (topic: LibraryEntry) => piles.find((pile) => pile.field === topic.field)!;
	const [open, setOpen] = useState<string>();
	/** The open pile as `go` and Back see it at once, before the next render. */
	const opened = useRef<string>(undefined);
	// The piles start shut, so the card last looked at stands for its pile: the pile's top card.
	const [entry, setEntry] = useState(() => sent ?? pileOf(library.find((topic) => topic.id === readBrowserStorage(appConfig.homeCardStorageKey).value) ?? library[0]!).maps[0]!);
	// A map another page sent the learner to opens on its kept writing, if this tab has some (placement-draft.ts).
	const [kept] = useState(() => sent && readPlacementDraft(userId, sent.id, sent.questions));
	const [answers, setAnswers] = useState<Answer[]>(() => (kept?.answers ?? []) as Answer[]);
	/** The map the answers, the draft and the use line belong to. It changes only when another map is opened, never
	 * while the learner browses the cards (Astra, PR 632). */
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
	useEffect(() => { writeBrowserStorage(appConfig.homeCardStorageKey, entry.id); }, [entry.id]);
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
	/** Every move to another screen or page, and leaving Home, calls off a room or map that is still opening: it must not
	 * take the learner there later, or clear what they have written since (Astra, PR 641). */
	const moves = useRef(0);
	useEffect(() => () => { moves.current += 1; }, []);
	/** Counts the pages opened over Home, so a start key that was called off comes back ready to press. */
	const [visits, setVisits] = useState(0);
	useEffect(() => {
		if (!away) return;
		moves.current += 1;
		setVisits((before) => before + 1);
		setBegin('idle');
	}, [away]);
	const stillWanted = () => {
		const from = moves.current;
		return () => moves.current === from;
	};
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
	/** The library's question card, moved by hand while a finger drags it (no React state per move). */
	const card = useRef<HTMLButtonElement>(null);
	const drag = useRef<Drag>(undefined);
	/** Set while one question leaves: which way the next one comes in from (1 = the right). */
	const entering = useRef<1 | -1>(undefined);
	const leaving = useRef<ReturnType<typeof setTimeout>>(undefined);
	const flipping = useRef(false);
	/** The screen being shown or on its way in: a screen change waits a frame for the glide (flow-transition.ts),
	 * so a Back pressed in that frame steps back from where the learner is going, not from where they were. */
	const target = useRef(screen);
	/** Back's history entries follow the target at once, so Back works from the moment a screen is chosen. */
	const [steps, setSteps] = useState(() => stepsTo(screen, false, under()));
	/** Back from a map to the cards: that card takes its question back from the heading. */
	const returning = useRef(false);
	/** A sideways drag on the phone deck is not a press on its card. */
	const dragged = useRef(false);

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
			clearTimeout(leaving.current);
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
		const fit = () => {
			input.style.minHeight = '';
			if (input.value) return;
			const twin = input.cloneNode() as HTMLTextAreaElement;
			twin.value = goal;
			// Goals can't be scrolled to, so the field's own limit doesn't hold for them.
			twin.style.maxHeight = 'none';
			input.after(twin);
			const height = twin.getBoundingClientRect().height;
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
		const words = goal ?? (hasPage ? pagePlaceholder : screen === 'begin' ? beginPlaceholder : homePlaceholder);
		input.dataset.homePlaceholder = words;
		if (!document.body.classList.contains('conversation-empty')) return;
		input.placeholder = words;
		// A goal soaks in like ink, quicker once the learner is turning through them. The field is empty then, so nothing they wrote moves.
		const goals = pageGoals.read();
		if (!goal || input.value || goals?.still) return;
		const ink = input.animate(reducedMotion() ? { opacity: [0, 1] } : { opacity: [0, 1], filter: ['blur(3px)', 'blur(0)'] },
			{ duration: goals?.turned ? 160 : 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
		const stop = () => ink.cancel();
		input.addEventListener('input', stop, { once: true });
		return () => { stop(); input.removeEventListener('input', stop); };
	}, [screen, hasPage, goal]);
	// Each screen starts at its top with focus on its heading; placement puts the caret in the answer.
	useEffect(() => {
		document.body.classList.toggle('discovery-deep', screen !== 'library' && screen !== 'begin');
		document.body.classList.toggle('discovery-begin', screen === 'begin');
		// A new screen starts with the composer drawer shut, so it never covers the screen Back or a key brings in.
		window.dispatchEvent(new Event(homeScreenEvent));
		if (!moved.current) return;
		heading.current?.closest('.conversation-layout')?.scrollTo({ top: 0 });
		// Flipping to another question keeps focus on the button pressed; coming back lands on Start.
		if (screen === 'library') { if (!flipping.current) (document.getElementById(`discovery-topic-${entry.id}`) ?? document.getElementById(`discovery-topic-${pileOf(entry).maps[0]!.id}`))?.focus({ preventScroll: true }); flipping.current = false; }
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
	}, [screen, entry, open]);

	// The next question comes in from the side the last one left toward, already moving, and settles.
	useLayoutEffect(() => {
		const from = entering.current;
		entering.current = undefined;
		const element = card.current;
		if (!from || !element) return;
		place(element, from * enterPx, 0, 0);
		element.getBoundingClientRect();
		place(element, 0, 1, enterMs);
	}, [entry]);

	/** Moving between the screens of one map keeps the learner's answers: Back costs nothing. Browsing the cards
	 * (`entry`, the deck's place) changes nothing; only opening another map starts it clean. */
	const go = (next: Screen, topic = entry, room?: number) => {
		clearTimeout(hold.current);
		moves.current += 1;
		moved.current = true;
		if (next !== 'library' && next !== 'begin' && topic.id !== owner.current) {
			owner.current = topic.id;
			run.current += 1;
			// Writing this tab kept for the map comes back (the logo or a reload left it); any other map opens clean.
			const kept = readPlacementDraft(userId, topic.id, topic.questions);
			setAnswers((kept?.answers ?? []) as Answer[]);
			setDraft(kept?.draft ?? '');
			setUse(kept?.use ?? '');
		}
		returning.current = target.current === 'preview' && next === 'library';
		const from = target.current;
		target.current = next;
		if (from === 'begin') fromShelf.current = next === 'preview';
		if (next === 'begin') fromShelf.current = false;
		// Back from a map lands among the cards of its pile, also for a map another page sent the learner to.
		// "See all" on Begin opens the cards with every pile shut.
		if (next === 'library' && from !== 'library') opened.current = from !== 'begin' && pileOf(topic).maps.length > 1 ? topic.field : undefined;
		if (next === 'begin') opened.current = undefined;
		const pile = opened.current;
		setSteps(stepsTo(next, pile !== undefined, under()));
		const apply = () => {
			setOpen(pile);
			// A sent answer shown through the hold is not a draft: it must not wait in the field for the next question.
			if (lifting) setDraft('');
			setEntry(topic);
			setLifting(false);
			setPicked(room);
			setBegin('idle');
			setNews('');
			setScreen(next);
		};
		// Another screen of the same flow glides there (only crossfades with Reduce Motion); flipping between
		// library cards keeps its own motion.
		if (next !== from) flowTo(apply);
		else apply();
	};

	// Browser Back does what the screen's own Back does, and leaves Socratink only from the cards.
	/** Opens a pile onto its cards, or shuts the open one: focus lands on the pile's first card, then back on the pile. */
	const setPile = (field: string | undefined, top: LibraryEntry) => {
		if (leaving.current !== undefined) return;
		moved.current = true;
		opened.current = field;
		setOpen(field);
		setEntry(top);
		setSteps(stepsTo('library', field !== undefined, under()));
	};
	const shutPile = () => setPile(undefined, pileOf(entry).maps[0]!);
	const stepBack = () => {
		const at = target.current;
		if (at === 'begin') return;
		if (at === 'library') { if (opened.current === undefined && beginHome) go('begin'); else shutPile(); return; }
		go(at !== 'preview' ? 'preview' : fromShelf.current ? 'begin' : 'library');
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
			{backIcon}{screen === 'preview' && !fromShelf.current ? 'All questions' : 'Back'}
		</Button>
	);

	if (screen === 'begin') return <Begin heading={heading} library={library} onOpen={(topic) => go('preview', topic)} onAll={() => go('library')} />;

	if (screen === 'library') {
		const pile = open === undefined ? undefined : piles.find((each) => each.field === open);
		const shown = pile ? pile.maps : piles.map((each) => each.maps[0]!);
		// The map whose work is open stays `entry`; with its pile shut ("See all" from Begin) its pile's top card stands for it,
		// so its unsent answer is kept and the deck still has a card in front.
		const inFront = shown.find((topic) => topic.id === entry.id) ?? shown.find((topic) => topic.field === entry.field) ?? shown[0]!;
		const at = shown.indexOf(inFront);
		/** Sends the question off toward `step`'s far side (1 = forward, off to the left), from where a drag
		 * left it and at the drag's speed, then brings the next one in. */
		const flip = (step: 1 | -1, from = 0, speed = 0) => {
			const next = shown[(at + step + shown.length) % shown.length]!;
			const element = card.current;
			if (next.id === inFront.id || leaving.current !== undefined) return;
			const done = () => { leaving.current = undefined; flipping.current = true; go('library', next); };
			if (!element || reducedMotion()) { done(); return; }
			const to = -step * Math.max(leavePx, Math.abs(from) + leavePx);
			const ms = speed ? Math.min(leaveMs, Math.max(120, Math.abs(to - from) / speed)) : leaveMs;
			place(element, to, 0, ms);
			entering.current = step;
			// Ease-out has the card nearly gone a little past halfway: the next one starts there, so the
			// page never sits empty between the two.
			leaving.current = setTimeout(done, Math.round(ms * 0.55));
		};
		const down = (event: ReactPointerEvent<HTMLButtonElement>) => {
			dragged.current = false;
			// Only the phone deck moves by hand; laid-out cards are pressed, not dragged.
			if (event.button !== 0 || leaving.current !== undefined || !matchMedia(deckQuery).matches) return;
			drag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, lastX: event.clientX, lastT: event.timeStamp, dx: 0, speed: 0 };
		};
		const move = (event: ReactPointerEvent<HTMLButtonElement>) => {
			const now = drag.current;
			const element = card.current;
			if (!now || now.id !== event.pointerId || !element) return;
			const dx = event.clientX - now.x;
			if (!now.axis) {
				if (Math.max(Math.abs(dx), Math.abs(event.clientY - now.y)) < 8) return;
				now.axis = Math.abs(dx) > Math.abs(event.clientY - now.y) ? 'x' : 'y';
				if (now.axis === 'x') { element.setPointerCapture(event.pointerId); element.dataset.dragging = ''; dragged.current = true; }
			}
			if (now.axis !== 'x') return;
			const dt = event.timeStamp - now.lastT;
			if (dt > 0) now.speed = (event.clientX - now.lastX) / dt;
			now.lastX = event.clientX;
			now.lastT = event.timeStamp;
			now.dx = dx;
			// The card is the finger: no easing while it is down, and it fades as it goes.
			place(element, dx, 1 - Math.min(Math.abs(dx) / element.offsetWidth, 1) * 0.6, 0);
		};
		const up = (event: ReactPointerEvent<HTMLButtonElement>) => {
			const now = drag.current;
			const element = card.current;
			if (!now || now.id !== event.pointerId) return;
			drag.current = undefined;
			if (now.axis !== 'x' || !element) return;
			delete element.dataset.dragging;
			// A long drag or a quick flick both count; anything else snaps straight back.
			const far = Math.abs(now.dx) > element.offsetWidth * 0.3;
			const flick = Math.abs(now.speed) > 0.4 && Math.sign(now.speed) === Math.sign(now.dx);
			if (event.type === 'pointerup' && (far || flick)) flip(now.dx < 0 ? 1 : -1, now.dx, Math.abs(now.speed));
			else place(element, 0, 1, snapMs);
		};
		const deckRow = shown.length > 1 && (
			<div className="discovery-deck-row">
				<Button variant="ghost" className="discovery-quiet" type="button" onClick={() => flip(1)}>Next card</Button>
				<span className="discovery-pager" aria-hidden="true">{shown.map((topic) => <i key={topic.id} data-on={topic.id === inFront.id || undefined} />)}</span>
				{/* The dots are hidden from a screen reader, so a polite status names the card in front after a flip. */}
				<span className="sr-only" role="status">{`Card ${at + 1} of ${shown.length}: ${inFront.hook}`}</span>
			</div>
		);
		return (
			<section className="discovery discovery-library" aria-labelledby={desk ? undefined : 'discovery-title'} data-desk={desk ? '' : undefined}
				onKeyDown={(event) => { if (pile && event.key === 'Escape') { event.stopPropagation(); shutPile(); } }}>
				{desk}
				{beginHome && !pile && (
					<Button variant="ghost" className="discovery-quiet discovery-back" type="button" onClick={() => go('begin')}>{backIcon}Back to study</Button>
				)}
				{/* Under the desk the deck's key rides on the heading's line: under the cards it fell below a phone's fold (phone dogfood, 2026-12-17). */}
				{desk ? <div className="discovery-new-row"><h2 id="discovery-title" ref={heading} tabIndex={-1} className="discovery-new">Start something new</h2>{deckRow}</div>
					: <h1 id="discovery-title" ref={heading} tabIndex={-1}>Pick one. Socratink asks, you&nbsp;answer.</h1>}
				{pile && (
					<p className="discovery-pile-head">
						<Button variant="ghost" className="discovery-quiet discovery-back" type="button" onClick={shutPile}>{backIcon}All subjects</Button>
						<span className="discovery-field">{pile.field}</span>
					</p>
				)}
				<ul className="discovery-cards" aria-label={pile ? `${pile.field} questions` : 'Questions'} data-pile-open={pile ? '' : undefined}>
					{shown.map((topic, index) => {
						const front = topic.id === inFront.id;
						const size = pile ? 1 : pileOf(topic).maps.length;
						return (
							<li key={topic.id} data-front={front || undefined} data-pile={pile ? undefined : size > 1 ? 'many' : 'one'}>
								{!pile && <span className="discovery-tab" id={`discovery-tab-${topic.id}`}><span className="discovery-field">{topic.field}</span> <span className="discovery-tab-count">{pileCount(size)}</span></span>}
								<button ref={front ? card : undefined} id={`discovery-topic-${topic.id}`} type="button" className="discovery-card"
									aria-describedby={pile ? `discovery-ideas-${topic.id}` : `discovery-tab-${topic.id} discovery-ideas-${topic.id}`} data-tilt={index % 3}
									aria-expanded={size > 1 ? false : undefined}
									onPointerDown={front ? down : undefined} onPointerMove={front ? move : undefined}
									onPointerUp={front ? up : undefined} onPointerCancel={front ? up : undefined}
									onClick={(event) => {
										// Only the card pressed carries its question onto the map page; the others fade with the page.
										event.currentTarget.querySelector<HTMLElement>('.discovery-hook-words')?.style.setProperty('--flow-name', `question-${topic.id}`);
										if (!dragged.current) { if (size > 1) setPile(topic.field, topic); else go('preview', topic); }
										dragged.current = false;
									}}>
									<span className="discovery-card-head">
										<span className="discovery-ideas" id={`discovery-ideas-${topic.id}`}>{roomCount(topic.rooms.length)}</span>
									</span>
									<span className="discovery-hook"><span className="discovery-hook-words" style={returning.current && front ? flowName(`question-${topic.id}`) : undefined}>{topic.hook}</span></span>
									<span className="discovery-caption">{topic.course}</span>
								</button>
							</li>
						);
					})}
				</ul>
				{!desk && deckRow}
				<p className="discovery-footnote">You answer first, and Socratink teaches what you miss. Come back later to see what you can still explain without help.</p>
			</section>
		);
	}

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
			<Trail entry={entry} answers={answers} start={reading ? undefined : start} onPick={reading ? undefined : (index) => { setPicked(index); setBegin('idle'); }} />
			{!reading && (
				<div className="discovery-actions">
					<InkKey key={visits} pendingLabel="Opening…" successLabel="Opened"
						onAction={async () => {
							if (!await openRoom(room, answers[entry.rooms.indexOf(room)]?.said)) throw new Error('not opened');
						}}>
						{`Start with ${room.title}`}
					</InkKey>
					{begin === 'failed' && <p className="discovery-error" role="alert">That did not start. Check your connection and try again.</p>}
				</div>
			)}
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

/** One cloth for each subject: the map pins' cobalt, moss and oxblood, and two quieter bindings. */
const cloths = ['#2f4a7c', '#3e5a40', '#7a3540', '#7c6234', '#4a4f57'];
/** A small line engraving on each cover, by subject: a figure that holds itself, two overlapping groups,
 * a balance, a network, and lines of type. */
const engravings: Record<string, ReactNode> = {
	'Computer science': <><rect x="14" y="10" width="72" height="60" /><rect x="26" y="20" width="48" height="40" /><rect x="38" y="30" width="24" height="20" /><rect x="46" y="37" width="8" height="6" /></>,
	Psychology: <><circle cx="40" cy="40" r="24" /><circle cx="60" cy="40" r="24" /><circle cx="50" cy="40" r="3" /></>,
	Humanities: <><path d="M50 12v54M30 66h40M18 26h64" /><path d="M18 26 8 48h20zM82 26 72 48h20z" /></>,
	'Artificial intelligence': <><circle cx="20" cy="22" r="4" /><circle cx="20" cy="58" r="4" /><circle cx="50" cy="40" r="5" /><circle cx="80" cy="22" r="4" /><circle cx="80" cy="58" r="4" /><path d="M24 24 46 37M24 56 46 43M54 37 76 24M54 43 76 56" /></>,
};
const typeLines = <><path d="M16 22h68M16 34h68M16 46h52M16 58h60" /></>;

/** Begin: Home's first screen for a new learner. The heading and its line stand over the composer, which is the
 * real one in the dock (begin.css brings it up under them); the library stands under it as a shelf of covers, each
 * opening its map, and "See all" opens the cards. */
function Begin({ heading, library, onOpen, onAll }: { heading: RefObject<HTMLHeadingElement | null>; library: LibraryEntry[];
	onOpen: (topic: LibraryEntry) => void; onAll: () => void }) {
	const [slot, setSlot] = useState<HTMLElement | null>(null);
	useLayoutEffect(() => { setSlot(document.getElementById('home-shelf')); }, []);
	return (
		<section className="discovery discovery-begin" aria-labelledby="discovery-title">
			<h1 id="discovery-title" ref={heading} tabIndex={-1}>
				What would you like to <span className="begin-ink">understand?<svg viewBox="0 0 145 10" preserveAspectRatio="none" aria-hidden="true"><path pathLength="1" d="M2 7Q51 1 143 5" /></svg></span>
			</h1>
			<p className="begin-line">Say it however it comes out.</p>
			{slot && createPortal(
				<section className="begin-shelf" aria-labelledby="begin-shelf-title">
					<div className="begin-shelf-head">
						<h2 id="begin-shelf-title">From the library</h2>
						<Button variant="ghost" className="discovery-quiet begin-all" type="button" onClick={onAll}>
							See all<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h13M13 7l5 5-5 5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
						</Button>
					</div>
					<ul className="begin-books">
						{library.map((topic, index) => (
							<li key={topic.id}>
								<button type="button" className="begin-book" aria-describedby={`begin-book-${topic.id}`}
									style={{ '--cloth': cloths[index % cloths.length] } as CSSProperties} onClick={() => onOpen(topic)}>
									{/* The cover's name is its title alone; the series line, art and subject are decoration. */}
									<span className="begin-binding">
										<span className="begin-series" aria-hidden="true">Socratink · {String(index + 1).padStart(2, '0')}</span>
										<b>{topic.topic}</b>
										<svg className="begin-engraving" viewBox="0 0 100 80" fill="none" aria-hidden="true">{engravings[topic.field] ?? typeLines}</svg>
										<span className="begin-subject" aria-hidden="true">{topic.field}</span>
									</span>
								</button>
								<span className="sr-only" id={`begin-book-${topic.id}`}>{topic.hook}</span>
							</li>
						))}
					</ul>
				</section>,
				slot,
			)}
		</section>
	);
}
