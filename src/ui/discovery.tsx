import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import type { LibraryEntry } from '../learning/curated-maps.ts';
import { curatedHomeId, placementHeadline, placementMarkWords, suggestedStart, type PlacementMark } from '../learning/placement-view.ts';
import { sendPlacement } from './client/discovery.ts';

/** Home with the library on (SOCRATINK_CURATED_MAPS=1): pick a question, see its map, find where you
 * stand, then begin. Code asks the placement questions and the server grades them (placement-route.ts);
 * the tutor joins when the learner begins a room. The composer below the list stays the way to name
 * any other topic. Shown only while the conversation is empty (discovery.css). */

type Room = LibraryEntry['rooms'][number];
type Screen = 'library' | 'preview' | 'place' | 'result';
/** `said` is empty when the learner pressed "I don't know yet". */
type Answer = { said: string; mark: PlacementMark | 'pending' };

type DiscoveryProps = {
	library: LibraryEntry[];
	userId: string;
	/** Opens a conversation on the room. False when it could not open, so the page can say so. */
	/** `said` is the learner's own placement answer for that room: '' when they said they did not know yet. */
	onBegin: (entry: LibraryEntry, room: Room, said?: string) => Promise<boolean>;
};

/** Long enough to watch the room clear and the words land (fog 420ms), short enough not to wait. */
const holdMs = 800;
/** Room for any honest answer, and far below what the server takes (chat-message.ts). */
const maxAnswer = 1_000;
const homePlaceholder = 'Photosynthesis, the French Revolution…';
const counts = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
/** Authored icons in the composer's 1.5 stroke (conversation-layout.tsx), not text glyphs. */
const backIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M14.5 6 8.5 12l6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const rowIcon = <svg className="discovery-chevron" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m9.5 6 6 6-6 6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const sendIcon = <svg className="discovery-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 19V5.5M6.5 11 12 5.5 17.5 11" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" /></svg>;
const lowerFirst = (text: string) => text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');

export function Discovery({ library, userId, onBegin }: DiscoveryProps) {
	const [screen, setScreen] = useState<Screen>('library');
	const [entry, setEntry] = useState(library[0]!);
	const [answers, setAnswers] = useState<Answer[]>([]);
	const [draft, setDraft] = useState('');
	/** The answer just sent is landing on its room; the next question waits for it. */
	const [lifting, setLifting] = useState(false);
	const [picked, setPicked] = useState<number>();
	const [begin, setBegin] = useState<'idle' | 'starting' | 'failed'>('idle');
	const [news, setNews] = useState('');
	const heading = useRef<HTMLHeadingElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	/** Grades for a map the learner left for another are dropped. */
	const run = useRef(0);
	const hold = useRef<ReturnType<typeof setTimeout>>(undefined);
	const moved = useRef(false);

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
			document.body.classList.remove('discovery-on', 'discovery-deep');
			if (input) {
				delete input.dataset.homePlaceholder;
				if (input.placeholder === homePlaceholder && before) input.placeholder = before;
			}
		};
	}, []);
	// Each screen starts at its top with focus on its heading; placement puts the caret in the answer.
	useEffect(() => {
		document.body.classList.toggle('discovery-deep', screen !== 'library');
		if (!moved.current) return;
		heading.current?.closest('.conversation-layout')?.scrollTo({ top: 0 });
		if (screen === 'library') document.getElementById(`discovery-topic-${entry.id}`)?.focus({ preventScroll: true });
		else if (screen === 'place') field.current?.focus({ preventScroll: true });
		else heading.current?.focus({ preventScroll: true });
	}, [screen, entry]);

	/** Moving between the screens of one map keeps the learner's answers: Back costs nothing. Another
	 * map starts clean. */
	const go = (next: Screen, topic = entry, room?: number) => {
		clearTimeout(hold.current);
		moved.current = true;
		if (topic.id !== entry.id) {
			run.current += 1;
			setAnswers([]);
			setDraft('');
		}
		setEntry(topic);
		setLifting(false);
		setPicked(room);
		setBegin('idle');
		setNews('');
		setScreen(next);
	};

	const record = (said?: string) => {
		if (lifting || answers.length >= entry.questions.length) return;
		const index = answers.length;
		const token = run.current;
		const room = entry.rooms[index]!;
		setAnswers((all) => [...all, { said: said ?? '', mark: 'pending' }]);
		setDraft('');
		setLifting(true);
		void sendPlacement(curatedHomeId(userId, entry.id), room.id, said).then((mark) => {
			if (run.current !== token) return;
			setAnswers((all) => all.map((answer, each) => each === index ? { ...answer, mark } : answer));
			setNews(`${room.title}: ${placementMarkWords[mark]}.`);
		});
		hold.current = setTimeout(() => {
			setLifting(false);
			if (index + 1 >= entry.questions.length) setScreen('result');
			// Answers stack up under the trail, so on a short screen the next writing field can fall below the fold.
			else requestAnimationFrame(() => { const page = field.current?.closest('.conversation-layout'); page?.scrollTo({ top: page.scrollHeight }); });
		}, holdMs);
	};
	const submit = (event: FormEvent) => {
		event.preventDefault();
		const said = draft.trim();
		if (said) record(said);
		field.current?.focus({ preventScroll: true });
	};

	const back = (
		<Button variant="ghost" className="discovery-quiet discovery-back" type="button"
			onClick={() => go(screen === 'preview' ? 'library' : 'preview')}>
			{backIcon}{screen === 'preview' ? 'All questions' : 'Back'}
		</Button>
	);

	if (screen === 'library') {
		return (
			<section className="discovery discovery-library" aria-labelledby="discovery-title">
				<h1 id="discovery-title" ref={heading} tabIndex={-1}>What would you like to understand?</h1>
				<p className="discovery-lede">Pick a question. We find what you already know, then start there.</p>
				<ul className="discovery-list">
					{library.map((topic) => (
						<li key={topic.id}>
							<Button variant="ghost" className="discovery-topic" id={`discovery-topic-${topic.id}`} type="button" onClick={() => go('preview', topic)}>
								<span className="discovery-hook">{topic.hook}</span>
								<span className="discovery-caption">{topic.topic} · <span className="discovery-course">{topic.course}</span></span>
								{rowIcon}
							</Button>
						</li>
					))}
				</ul>
			</section>
		);
	}

	if (screen === 'preview') {
		const placed = answers.length >= entry.questions.length;
		return (
			<section className="discovery discovery-preview" aria-labelledby="discovery-title">
				{back}
				<h1 id="discovery-title" ref={heading} tabIndex={-1}>{entry.hook}</h1>
				<p className="discovery-lede">{counts[entry.rooms.length] ?? entry.rooms.length} ideas. By the end you can {lowerFirst(entry.goal)}.</p>
				<Trail entry={entry} answers={answers} />
				<p className="discovery-source">From {entry.source}</p>
				<div className="discovery-actions">
					<Button className="discovery-primary" type="button" onClick={() => go(placed ? 'result' : 'place')}>
						{placed ? 'See where I stand' : answers.length ? 'Carry on' : 'Find where I stand'}
					</Button>
					<p className="discovery-note">
						{answers.length ? `Your ${answers.length === 1 ? 'answer is' : 'answers are'} kept.` : `${counts[entry.questions.length]} short questions. A guess is a fine answer.`}
					</p>
					<Button variant="ghost" className="discovery-quiet" type="button" onClick={() => go('result', entry, 0)}>Start at the beginning</Button>
				</div>
			</section>
		);
	}

	if (screen === 'place') {
		const step = Math.min(lifting ? answers.length - 1 : answers.length, entry.questions.length - 1);
		return (
			<section className="discovery discovery-place" aria-labelledby="discovery-title">
				{back}
				<h1 id="discovery-title" ref={heading} tabIndex={-1} className="discovery-context">{entry.hook}</h1>
				<Trail entry={entry} answers={answers} fogFrom={step} />
				<p className="sr-only" role="status">{news}</p>
				<form className="discovery-ask" onSubmit={submit}>
					<p key={step} className="discovery-question" id="discovery-question" data-leaving={lifting || undefined}>{entry.questions[step]!.prompt}</p>
					<div className="discovery-answer">
						<label className="sr-only" htmlFor="discovery-answer">Your answer</label>
						<textarea ref={field} id="discovery-answer" name="answer" rows={2} autoComplete="off" placeholder="Your best guess"
							maxLength={maxAnswer} readOnly={lifting}
							aria-describedby="discovery-question" value={draft} onChange={(event) => setDraft(event.target.value)}
							onKeyDown={(event) => {
								if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) event.currentTarget.form?.requestSubmit();
							}} />
						<div className="discovery-answer-actions">
							<Button variant="ghost" className="discovery-quiet" type="button" disabled={lifting}
								onClick={() => { record(); field.current?.focus({ preventScroll: true }); }}>
								I don’t know yet
							</Button>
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
			{!reading && <p className="discovery-lede">We start at {room.title}. Pick another room to change it.</p>}
			<Trail entry={entry} answers={answers} start={reading ? undefined : start} onPick={reading ? undefined : (index) => { setPicked(index); setBegin('idle'); }} />
			{!reading && (
				<div className="discovery-actions">
					<Button className="discovery-primary" type="button" disabled={begin === 'starting'}
						onClick={() => {
							setBegin('starting');
							void onBegin(entry, room, answers[entry.rooms.indexOf(room)]?.said).then((opened) => { if (!opened) setBegin('failed'); });
						}}>
						{begin === 'starting' ? 'Opening…' : `Begin with ${room.title}`}
					</Button>
					{begin === 'failed' && <p className="discovery-error" role="alert">That did not start. Check your connection and try again.</p>}
				</div>
			)}
		</section>
	);
}

type TrailProps = {
	entry: LibraryEntry; answers: readonly Answer[];
	/** Placement: rooms from this one on are still in fog. */
	fogFrom?: number;
	/** Result: the room the learner will begin in, and how to pick another. */
	start?: number; onPick?: (index: number) => void;
};

/** The map's rooms in order. One list for every screen, so the map the learner previewed is the map
 * that clears as they answer and the map they pick a room on. */
function Trail({ entry, answers, fogFrom, start, onPick }: TrailProps) {
	const trail = (
		<ol className="discovery-trail" aria-label={`The ${entry.topic} map`}>
			{entry.rooms.map((room, index) => {
				const answer = answers[index];
				const fog = fogFrom === undefined || answer ? undefined : index === fogFrom ? 'near' : 'far';
				const content = (
					<>
						<span key={answer?.mark} className="discovery-mark" data-mark={answer?.mark} data-goal={room.goal || undefined} aria-hidden="true" />
						<span className="discovery-room-text">
							<span className="discovery-room-line">
								<span className="discovery-room-title">{room.title}</span>
								{start === index && <span className="discovery-here">Begin here</span>}
							</span>
							{answer && <span className="discovery-said">“{answer.said || 'I don’t know yet'}”</span>}
							{answer?.mark === 'unchecked' && <span className="discovery-unchecked" aria-hidden="true">Not checked</span>}
							{answer && <span className="sr-only">{answer.mark === 'pending' ? 'Checking.' : `${placementMarkWords[answer.mark]}.`}</span>}
						</span>
					</>
				);
				return (
					<li key={room.id}>
						{onPick && index === answers.length && <p className="discovery-divider">Not checked yet</p>}
						{onPick
							? (
								<label className="discovery-room discovery-pick">
									<input type="radio" name="discovery-start" className="discovery-radio" checked={start === index} onChange={() => onPick(index)} />
									{content}
								</label>
							)
							: <div className="discovery-room" data-fog={fog} data-quiet={fogFrom === undefined && !answer ? '' : undefined}>{content}</div>}
					</li>
				);
			})}
		</ol>
	);
	// One radio group: arrow keys move the choice, and a screen reader says how many rooms there are.
	return onPick ? <fieldset className="discovery-choose"><legend className="sr-only">Where to begin</legend>{trail}</fieldset> : trail;
}
