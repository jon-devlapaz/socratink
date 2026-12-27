import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { ChatApiError } from '../config/chat-wire.ts';
import { learnerMessageLengthError } from '../config/chat-message.ts';
import type { CardTurn, OneCard } from '../learning/one-card.ts';
import { formatQuestionnaireAnswers } from '../questionnaire.ts';
import wordmark from './brand-wordmark.png';
import { Markdown } from './chat-markdown.tsx';
import { erasedOnWay, readCardDraft, sendingDraft, sentDraft, unsentWords, watchCardDraft, writeCardDraft } from './client/card-draft.ts';
import { needsSignIn, notTheirs, openCard, readCards, replySettled, sendToCard } from './client/one-card.ts';
import { requireElement } from './dom.ts';
import { inkMarks, inkSegments } from './ink-marks.ts';
import { readOrCreateSession, readSession } from './session.ts';
import { watchSystemAppearance } from './theme.ts';
import { offerTutorPick } from './tutor-pick.ts';
import './card.css';

/** The one-card trial (Jon, 2026-12-26): one question on one card. The learner writes, reads the reply under their words, and
 * keeps the card. Nothing on this page counts toward a room (one-card-route.ts). Reached by its address only. */
const dontKnow = 'I don’t know yet';
const roomName = 'Base case';
const offline = 'Socratink can’t be reached. Check your connection and try again.';
const cardName = (cards: readonly OneCard[], card: OneCard) => `Card ${String(cards.indexOf(card) + 1).padStart(2, '0')}`;
const dayOf = (at: string) => `Started ${new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}`;
const helped = (card: OneCard) => card.turns.some((turn) => turn.withHelp);

/** What is happening, in words, and the one key that helps. `retry` reads the cards again. */
type Notice = { text: string; retry?: true; signIn?: true };

/** One learner's visit. When someone else signs in, or this learner signs out, a new visit takes its place, so nothing of
 * theirs stays on the screen and an answer still on its way to them lands on a page that is gone. */
function CardPage() {
	const [visit, setVisit] = useState(0);
	return <Visit key={visit} onGone={() => setVisit(visit + 1)} />;
}

function Visit({ onGone }: { onGone: () => void }) {
	const [userId, setUserId] = useState<string>();
	const [cards, setCards] = useState<OneCard[]>();
	const [notice, setNotice] = useState<Notice>();
	/** Words or a press on their way to the server: not stored yet, so never shown as sent. */
	const [sending, setSending] = useState<{ cardId: string; words?: string }>();
	const [opening, setOpening] = useState(false);
	/** The card just finished here: it stays on the desk until the learner keeps it. */
	const [deskId, setDeskId] = useState<string>();
	const [kept, setKept] = useState<string>();
	const [place, setPlace] = useState(() => location.hash);
	const following = useRef<string>(undefined);
	/** The learner this visit began for, known before their cards are. */
	const learner = useRef<string>(undefined);

	const start = useCallback(async () => {
		setNotice(undefined);
		const session = await readOrCreateSession();
		if (!session) return setNotice({ text: offline, retry: true });
		learner.current = session.userId;
		offerTutorPick(session.tutorModels);
		try {
			const stored = await readCards(session.userId);
			setCards(stored.length ? stored : await openCard(session.userId));
			setUserId(session.userId);
		} catch (error) {
			setNotice(noticeFor(error, offline));
		}
	}, []);
	useEffect(() => { void start(); }, [start]);
	useEffect(() => {
		const moved = () => { setPlace(location.hash); setNotice(undefined); };
		addEventListener('hashchange', moved);
		return () => removeEventListener('hashchange', moved);
	}, []);

	/** The stored cards, read again. Undefined when they cannot be read. */
	const refresh = useCallback(async (): Promise<OneCard[] | undefined> => {
		if (!userId) return undefined;
		try {
			const stored = await readCards(userId);
			setCards(stored);
			return stored;
		} catch (error) {
			if (notTheirs(error)) onGone();
			return undefined;
		}
	}, [userId, onGone]);

	const unfinished = cards?.find((card) => card.state !== 'finished');
	const replying = cards?.find((card) => card.state === 'replying');

	/** Follows a reply on its way, sent here, in another tab or before a reload, then reads the card back. */
	const follow = useCallback(async (card: OneCard) => {
		if (following.current === card.pending) return;
		following.current = card.pending;
		setDeskId(card.id);
		const settled = await replySettled(card);
		const stored = await refresh();
		following.current = undefined;
		const now = stored?.find((each) => each.id === card.id);
		if (!stored) setNotice({ text: 'The reply can’t be read right now. Your answer is with Socratink. Check your connection.', retry: true });
		else if (now?.state === 'replying') setNotice({ text: settled ? 'The reply is still on its way.' : 'The reply is taking longer than usual. You can wait here or come back later.', retry: true });
		else if (now?.failed) setNotice({ text: now.unsent === undefined ? 'The reply could not finish. Write your answer again, or say you don’t know yet.' : 'The reply could not finish. Your words are still here. Send them again.' });
	}, [refresh]);
	useEffect(() => { if (replying && !notice?.retry) void follow(replying); }, [replying, notice, follow]);

	/** Back from another app or tab: someone else may be signed in, whatever this page is waiting for. While that cannot be
	 * told, nothing of this learner shows. A quick answer hides nothing, so the screen does not flash. */
	const [unsure, setUnsure] = useState(false);
	const asking = useRef(0);
	/** One second from the first check without an answer. Coming back again does not start it over. */
	const deadline = useRef<number>(undefined);
	const whose = useCallback(async () => {
		const from = learner.current;
		if (document.visibilityState !== 'visible' || !from) return;
		const ask = ++asking.current;
		deadline.current ??= window.setTimeout(() => setUnsure(true), 1000);
		const held = await readSession();
		if (ask !== asking.current) return;
		clearTimeout(deadline.current);
		deadline.current = undefined;
		if (held !== undefined && held?.userId !== from) onGone();
		else setUnsure(held === undefined);
	}, [onGone]);
	useEffect(() => {
		const seen = () => { void whose(); };
		document.addEventListener('visibilitychange', seen);
		addEventListener('focus', seen);
		return () => { document.removeEventListener('visibilitychange', seen); removeEventListener('focus', seen); };
	}, [whose]);

	// Back from another app or tab: the card may have moved on.
	useEffect(() => {
		const seen = () => { if (document.visibilityState === 'visible' && !sending && !following.current) void refresh(); };
		document.addEventListener('visibilitychange', seen);
		addEventListener('focus', seen);
		return () => { document.removeEventListener('visibilitychange', seen); removeEventListener('focus', seen); };
	}, [refresh, sending]);

	async function send(card: OneCard, body: string, words?: string) {
		if (sending) return;
		setNotice(undefined);
		setSending({ cardId: card.id, ...(words === undefined ? {} : { words }) });
		setDeskId(card.id);
		try {
			const id = await sendToCard(card, body);
			if (words !== undefined) sentDraft(card, words, id);
			if (!await refresh()) setNotice({ text: 'Your answer is sent. The reply can’t be read right now. Check your connection.', retry: true });
		} catch (error) {
			const stale = error instanceof ChatApiError && error.status === 409;
			if (error instanceof ChatApiError && !stale && error.status < 500) {
				setNotice(noticeFor(error, error.message));
				if (notTheirs(error) && !needsSignIn(error)) void refresh();
				return;
			}
			// Refused as stale, or the connection or the server broke on the way: only the stored card says whether these words arrived.
			const now = (await refresh())?.find((each) => each.id === card.id);
			const arrived = now && now.last !== card.last && (words === undefined || now.unsent === words
				|| now.turns.slice(card.turns.length).some((turn) => turn.words === words));
			if (!now) setNotice({ text: 'Socratink can’t be reached, so it’s not clear if that arrived. Your words are still here.', retry: true });
			else if (!arrived) setNotice({ text: stale || now.last !== card.last ? 'This card moved on in another tab, so nothing was sent.' : 'That did not go through. Your words are still here. Try again.' });
		} finally {
			setSending(undefined);
		}
	}

	/** Puts the card with the others, once the server has read it back. */
	async function keep(card: OneCard) {
		setNotice(undefined);
		const stored = await refresh();
		const now = stored?.find((each) => each.id === card.id);
		if (!stored || now?.state !== 'finished') return setNotice({ text: 'Socratink can’t check that this card is saved. Check your connection, then press Keep card again.' });
		setKept(card.id);
		setDeskId(undefined);
		location.hash = 'cards';
	}

	async function another() {
		if (!userId || opening) return;
		setNotice(undefined);
		setOpening(true);
		try {
			setCards(await openCard(userId));
			setKept(undefined);
			setDeskId(undefined);
			location.hash = '';
			setPlace('');
		} catch (error) {
			setNotice(noticeFor(error, offline));
		} finally {
			setOpening(false);
		}
	}

	const read = cards?.find((_, index) => place === `#card-${index + 1}`);
	const desk = place ? undefined : cards?.find((card) => card.id === deskId) ?? unfinished;
	/** The card on the desk joins the others when the learner keeps it. */
	const others = cards?.filter((card) => card.state === 'finished' && card.id !== desk?.id).length ?? 0;
	const line = notice && <div className="one-card-notice">
		<p>{notice.text}</p>
		{notice.signIn && <a className="gauntlet-button" href="/login.html">Sign in</a>}
		{notice.retry && <button className="gauntlet-button" type="button" onClick={() => {
			setNotice(undefined);
			if (!cards) void start();
			else void refresh().then((stored) => { if (!stored) setNotice({ text: offline, retry: true }); });
		}}>Look again</button>}
	</div>;

	return <>
		{unsure && <main className="one-card-shell">
			<div className="one-card-notice" role="alert">
				<p>Socratink can’t tell who is signed in, so your card is hidden. Check your connection.</p>
				<button className="gauntlet-button" type="button" onClick={() => void whose()}>Look again</button>
			</div>
		</main>}
		<main className="one-card-shell" hidden={unsure}>
			<header className="one-card-head">
				<a className="brand-lockup" href="/"><span className="brand-mark" aria-hidden="true" /><img className="brand-name" src={wordmark} alt="" /><span className="sr-only">Socratink home</span></a>
				{cards && (desk ? others > 0 && <a className="discovery-quiet" href="#cards">My cards · {others}</a>
					: read && <a className="discovery-quiet" href="#cards">Back to my cards</a>)}
			</header>
			{!cards ? line ?? <p className="one-card-wait" role="status">Opening your card</p>
				: desk ? <Card key={desk.id} card={desk} name={cardName(cards, desk)} notice={line}
					sending={sending?.cardId === desk.id ? sending : undefined} onSend={(body, words) => void send(desk, body, words)} onKeep={() => void keep(desk)} />
				: read && read.state === 'finished' ? <Card key={read.id} card={read} name={cardName(cards, read)} notice={line} settled />
				: <Stack cards={cards} kept={cards.find((card) => card.id === kept)} notice={line} opening={opening} unfinished={unfinished} onAnother={() => void another()} />}
		</main>
	</>;
}

function noticeFor(error: unknown, otherwise: string): Notice {
	if (needsSignIn(error)) return { text: 'You’ve used your turns as a guest. Sign in and open this page again: your cards come with you.', signIn: true };
	return { text: error instanceof ChatApiError ? error.message : otherwise, ...(error instanceof ChatApiError ? {} : { retry: true }) };
}

function Card({ card, name, notice, sending, settled, onSend, onKeep }: { card: OneCard; name: string; notice: ReactNode; sending?: { words?: string };
	/** A card reopened from My cards: only to read. */
	settled?: true; onSend?: (body: string, words?: string) => void; onKeep?: () => void }) {
	const heading = useRef<HTMLHeadingElement>(null);
	const latest = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLTextAreaElement>(null);
	/** The draft as this browser last kept it. */
	const stored = useRef<string>(undefined);
	stored.current ??= readCardDraft(card);
	const [words, setWords] = useState(() => stored.current || unsentWords(card));
	const [draft, setDraft] = useState<'kept' | 'not-kept' | undefined>(() => stored.current ? 'kept' : undefined);
	const waiting = sending !== undefined || card.state === 'replying';
	const writing = card.state === 'open' && !waiting && !settled;
	const shown = useRef(card.turns.length);
	/** Replies already here when the card opened: their pencil lines are drawn, not drawing. */
	const [read] = useState(() => card.turns.map((turn) => turn.reply !== undefined));

	useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
	// A failed reply gives the words back.
	useEffect(() => {
		setWords((now) => now || unsentWords(card));
	}, [card.last, card.unsent]);
	// Words the server has now are on the card, so the field empties for the next try. Words it does not have stay.
	useEffect(() => {
		const since = card.turns.slice(shown.current);
		shown.current = card.turns.length;
		if (!since.length) return;
		stored.current = readCardDraft(card);
		if (!since.some((turn) => turn.words === words)) return;
		setWords(stored.current);
		setDraft(stored.current ? 'kept' : undefined);
	}, [card, words]);
	// One draft for this card in this browser: what another tab writes on it shows here too, so neither writes over the other unseen.
	// Words on their way stay as they are: if they are refused, they go back in the draft.
	const onWay = useRef<number>(undefined);
	useEffect(() => watchCardDraft(card, (kept) => {
		if (onWay.current !== undefined) return;
		stored.current = kept;
		setWords(kept);
		setDraft(kept ? 'kept' : undefined);
	}), [card]);
	// The field grows with the answer, a ruled line at a time.
	useLayoutEffect(() => {
		const area = field.current;
		if (!area) return;
		area.style.minHeight = '';
		if (area.scrollHeight > area.clientHeight) area.style.minHeight = `${area.scrollHeight}px`;
	}, [words, writing]);
	const replied = card.turns.filter((turn) => turn.reply).length;
	const before = useRef(replied);
	useEffect(() => {
		if (replied > before.current) latest.current?.scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
		before.current = replied;
	}, [replied]);

	function write(next: string) {
		// Another tab changed the draft and this one has not heard yet, as after sleep: keep both.
		const other = readCardDraft(card);
		const all = other && other !== stored.current ? `${next}\n\n${other}` : next;
		const kept = writeCardDraft(card, all);
		if (kept) stored.current = all;
		setWords(all);
		setDraft(!all ? undefined : kept ? 'kept' : 'not-kept');
	}
	useEffect(() => {
		const from = onWay.current;
		onWay.current = sending ? from ?? card.turns.length : undefined;
		if (from === undefined || sending || !words || card.turns.slice(from).some((turn) => turn.words === words)) return;
		if (!erasedOnWay(card)) return write(words);
		stored.current = '';
		setWords('');
		setDraft(undefined);
	});
	const tooLong = learnerMessageLengthError(words);
	const ready = writing && words.trim() !== '' && !tooLong;
	const submit = () => {
		if (!ready) return;
		sendingDraft(card, words);
		onSend?.(words, words);
	};
	const choice = card.state === 'choosing' && !waiting ? card.choice : undefined;
	const press = (value: string) => choice && onSend?.(formatQuestionnaireAnswers(choice, [{ name: choice.items[0]!.name, values: [value] }]));
	const lost = card.state === 'finished' && !waiting ? words : '';
	const turns: CardTurn[] = sending?.words !== undefined && card.state !== 'replying' ? [...card.turns, { kind: sending.words === dontKnow ? 'help' : 'answer', words: sending.words }] : card.turns;
	const status = sending && card.state !== 'replying' ? 'Sending' : card.state === 'replying' ? 'Reading your words' : '';

	return <>
		<article className="one-card" aria-labelledby="one-card-question">
			<p className="one-card-meta"><span>{name} <span aria-hidden="true">/</span> {roomName}</span><span>{card.state === 'finished' ? dayOf(card.at) : 'Practice'}</span></p>
			<h1 id="one-card-question" className="one-card-question" ref={heading} tabIndex={-1}>{card.question}</h1>
			{turns.map((turn, index) => <div key={index} className="one-card-turn" data-kind={turn.kind} ref={index === turns.length - 1 ? latest : undefined}>
				<Turn turn={turn} fresh={!read[index]} />
			</div>)}
			{writing && <div className="one-card-write">
				<label className="one-card-label" htmlFor="one-card-words">{card.turns.some((turn) => turn.reply) ? 'In your words, now' : 'In your words'}</label>
				<textarea id="one-card-words" ref={field} value={words} rows={5} placeholder="Write your answer" aria-describedby="one-card-draft" onChange={(event) => write(event.target.value)}
					onKeyDown={(event) => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); submit(); } }} />
				<p id="one-card-draft" className="one-card-small">{tooLong ?? (draft === 'kept' ? 'Kept on this device until you send it.' : draft === 'not-kept' ? 'This browser can’t keep your draft. Send it before you leave.' : '')}</p>
			</div>}
			{choice && <p className="one-card-choice">{choice.items[0]!.prompt}</p>}
			{lost && <div className="one-card-turn"><p className="one-card-label">Not sent</p><p className="one-card-words">{lost}</p></div>}
			<p className="one-card-small one-card-status" role="status">{status && <>{status}<span className="one-card-dots" aria-hidden="true" /></>}</p>
		</article>
		{notice && <div role="alert">{notice}</div>}
		{!settled && <footer className="one-card-foot">
			{writing && <>
				<button className="discovery-quiet" type="button" onClick={() => onSend?.(dontKnow, dontKnow)}>{dontKnow}</button>
				<button className="gauntlet-button is-primary" type="button" disabled={!ready} onClick={submit}>Send</button>
			</>}
			{choice && <>
				<button className="gauntlet-button one-card-help" type="button" onClick={() => press('see-it')}>See it</button>
				<button className="gauntlet-button is-primary" type="button" onClick={() => press('try-once-more')}>Try once more</button>
			</>}
			{card.state === 'finished' && !waiting && <button className="gauntlet-button is-primary" type="button" onClick={onKeep}>Keep card</button>}
		</footer>}
	</>;
}

/** One turn: the learner's words as they wrote them, with a pencil line under what the reply quotes, then the reply. */
function Turn({ turn, fresh }: { turn: CardTurn; fresh: boolean }) {
	const parts = turn.words === undefined ? [] : inkSegments(turn.words, turn.kind === 'answer' ? inkMarks(turn.words, turn.reply ?? '') : []);
	return <>
		{turn.words !== undefined && <>
			<p className="one-card-label">In your words{turn.withHelp && <span className="one-card-withhelp"> · With help</span>}</p>
			<p className="one-card-words">{parts.map((part, index) => part.marked
				? <span key={index} className={`ink-mark${fresh ? ' is-drawing' : ''}`}>{part.text}</span> : part.text)}</p>
		</>}
		{turn.reply && <div className="one-card-reply">
			<p className="one-card-label">{turn.kind === 'help' ? <span className="one-card-withhelp">Help from Socratink</span> : 'Socratink'}</p>
			<Markdown text={turn.reply} />
		</div>}
	</>;
}

/** The cards the learner has, newest first, each with its question and their own words. */
function Stack({ cards, kept, notice, opening, unfinished, onAnother }: { cards: OneCard[]; kept?: OneCard; notice: ReactNode; opening: boolean; unfinished?: OneCard; onAnother: () => void }) {
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);
	return <>
		<h1 className="one-card-title" ref={heading} tabIndex={-1}>My cards</h1>
		<p className="one-card-small" role="status">{kept ? `${cardName(cards, kept)} is saved.` : 'Practice on recursion. It doesn’t count toward your map.'}</p>
		<ol className="one-card-stack">
			{cards.map((card, index) => ({ card, index })).reverse().map(({ card, index }) => {
				const own = card.turns.findLast((turn) => turn.kind === 'answer')?.words;
				return <li key={card.id} data-kept={card === kept || undefined}>
					<a href={card.state === 'finished' ? `#card-${index + 1}` : '#'}>
						<span className="one-card-meta"><span>{cardName(cards, card)}</span><span>{own && helped(card) && <span className="one-card-withhelp">With help · </span>}{card.state === 'finished' ? dayOf(card.at) : 'Not finished'}</span></span>
						<span className="one-card-preview">{card.question}</span>
						<span className="one-card-own">{own ?? (card.state === 'finished' ? 'Socratink explained this one.' : 'No answer yet.')}</span>
					</a>
				</li>;
			})}
		</ol>
		{notice && <div role="alert">{notice}</div>}
		<footer className="one-card-foot">
			{unfinished ? <a className="gauntlet-button is-primary" href="#">Go on with your card</a>
				: <button className="gauntlet-button is-primary" type="button" disabled={opening} onClick={onAnother}>Another question</button>}
		</footer>
	</>;
}

watchSystemAppearance();
createRoot(requireElement('#root')).render(<CardPage />);
