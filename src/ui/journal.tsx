import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import type { JournalView } from '../learning/journal-view.ts';
import { markWords } from '../learning/skill-map-view.ts';
import { shareDraft, shareLinks } from '../learning/share.ts';
import { fetchJournal } from './client/skill-map.ts';
import { HandNote } from './hand-note.tsx';
import { useStillWanted } from './still-wanted.ts';
import { usedLabel } from './history.tsx';

type Room = JournalView['rooms'][number];
type Entry = Room['entries'][number];
type JournalState = { kind: 'loading' | 'error' | 'none' } | { kind: 'loaded'; journal: JournalView };

type JournalProps = { open: boolean; conversationId: string; onClose: () => void; onCloseFocus: () => void;
	/** Show one room only; the page offers the way back to every room. */
	roomId?: string;
	onAllRooms: () => void;
	/** Starts a new conversation at this room. Resolves false when it could not. */
	/** Opens the room while it is still `wanted`. False when it did not open. */
	onPractice?: (roomId: string, wanted: () => boolean) => Promise<boolean> };

/** The learner's journal (#395 stage 1): their own words, room by room, with a quiet note under each
 * from the stored checks. Their writing is the main text; Socratink's notes stay small. */
export function JournalDialog({ open, onClose, onCloseFocus, ...page }: JournalProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent id="journal-dialog" aria-describedby="journal-summary" onCloseAutoFocus={(event) => { event.preventDefault(); onCloseFocus(); }}>
				<JournalPage onClose={onClose} {...page} />
			</DialogContent>
		</Dialog>
	);
}

function JournalPage({ conversationId, roomId, onClose, onAllRooms, onPractice }: Omit<JournalProps, 'open' | 'onCloseFocus'>) {
	const [state, setState] = useState<JournalState>({ kind: 'loading' });
	const [attempt, setAttempt] = useState(0);
	/** The room last pressed. One at a time: pressing another calls the first off. */
	const [practice, setPractice] = useState<{ room: string; failed?: boolean }>();
	const { stillWanted } = useStillWanted();
	const retry = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		let current = true;
		void fetchJournal(conversationId).then(
			(journal) => { if (current) setState(journal && journal !== 'off' ? { kind: 'loaded', journal } : { kind: 'none' }); },
			() => { if (current) setState({ kind: 'error' }); },
		);
		return () => { current = false; };
	}, [conversationId, attempt]);
	useEffect(() => {
		if (state.kind === 'error') retry.current?.focus();
	}, [state]);
	const journal = state.kind === 'loaded' ? state.journal : undefined;
	const rooms = journal?.rooms.filter((room) => !roomId || room.id === roomId) ?? [];
	const one = roomId ? journal?.rooms.find((room) => room.id === roomId) : undefined;
	const empty = journal && rooms.length === 0 && (roomId || journal.other.length === 0);
	// Before Socratink has read an answer in any room, the words it has not placed are all there is: they show open,
	// not folded under "Other things you wrote" (final dogfood of the map cards, 2026-12-15).
	const loose = Boolean(journal && !roomId && rooms.length === 0 && journal.other.length > 0);
	return (
		<div className="journal-page">
			<div className="sheet-head">
				<DialogTitle>{one ? one.title : 'Your words'}</DialogTitle>
				<Button id="journal-close" type="button" variant="secondary" onClick={onClose}>Done</Button>
			</div>
			<DialogDescription className="skill-map-note" id="journal-summary">
				{state.kind === 'loading' ? 'Loading your words…'
					: state.kind === 'error' ? 'Your words could not load. Check your connection and try again.'
						: state.kind === 'none' ? 'What you write appears here, room by room, once Socratink has drawn your map.'
							: empty ? roomId ? 'What you write in this room appears here once Socratink has read it.'
								: `Nothing here yet. What you write on your map for ${journal!.title} appears here.`
							: one ? `Your words in this room, on your map for ${journal!.title}.`
								: loose ? `What you wrote on your map for ${journal!.title}. It shows room by room once Socratink has read it.`
									: `Everything you wrote on your map for ${journal!.title}, room by room.`}
			</DialogDescription>
			{roomId && <button type="button" className="skill-map-all" id="journal-all" onClick={onAllRooms}>All rooms</button>}
			{state.kind === 'error' && (
				<Button ref={retry} type="button" variant="secondary" className="skill-map-retry" id="journal-retry"
					onClick={() => { setState({ kind: 'loading' }); setAttempt((value) => value + 1); }}>
					Try again
				</Button>
			)}
			{rooms.map((room) => <JournalRoom key={room.id} room={room} titled={!roomId} practice={practice?.room === room.id ? practice.failed ? 'failed' : 'opening' : 'idle'}
				onTry={onPractice && (() => {
					const wanted = stillWanted();
					setPractice({ room: room.id });
					void onPractice(room.id, wanted).then((started) => { if (!started && wanted()) setPractice({ room: room.id, failed: true }); });
				})} />)}
			{loose && (
				<section className="journal-room" aria-label="What you wrote">
					<ol className="journal-entries">{journal!.other.map((entry, index) =>
						<JournalEntry key={entry.submissionId} entry={entry} repeatsTime={sameTime(entry, journal!.other[index - 1])} />)}</ol>
				</section>
			)}
			{journal && !loose && !roomId && journal.other.length > 0 && (
				<section className="journal-room" aria-labelledby="journal-other">
					{/* Folded by default: the rooms are what the learner came to reread. */}
					<details className="journal-other">
						<summary><h3 id="journal-other">Other things you wrote</h3><span className="journal-other-count">{journal.other.length}</span></summary>
						<ol className="journal-entries">{journal.other.map((entry, index) =>
							<JournalEntry key={entry.submissionId} entry={entry} repeatsTime={sameTime(entry, journal.other[index - 1])} />)}</ol>
					</details>
				</section>
			)}
		</div>
	);
}

function JournalRoom({ room, titled, practice, onTry }: { room: Room; titled: boolean; practice: 'idle' | 'opening' | 'failed'; onTry?: () => void }) {
	return (
		<section className="journal-room" aria-label={room.title}>
			{titled && <h3>{room.title}</h3>}
			{room.growth && (
				<div className="journal-growth" aria-label="Your first and latest answers here">
					{([['Then', room.growth.first], ['Now', room.growth.latest]] as const).map(([label, entry]) => (
						<figure key={label}>
							<figcaption>{label}{entry.at && <> · <time dateTime={entry.at}>{usedLabel(entry.at)}</time></>}</figcaption>
							<blockquote>{entry.words}</blockquote>
						</figure>
					))}
				</div>
			)}
			{!titled && room.share && <ShareRoom title={room.title} words={room.share} />}
			{room.entries.length > 0 && <ol className="journal-entries">{room.entries.map((entry, index) =>
				<JournalEntry key={entry.submissionId} entry={entry} repeatsTime={sameTime(entry, room.entries[index - 1])} />)}</ol>}
			{room.due && (
				<div className="journal-due">
					<p className="skill-map-quiet">Try this room from memory first. Your words here show again after.</p>
					{onTry && (
						<Button type="button" className="journal-try" disabled={practice === 'opening'} onClick={onTry}>
							{practice === 'opening' ? 'Opening…' : 'Try this room again'}
						</Button>
					)}
					{practice === 'failed' && <p className="skill-map-quiet" role="status">The room could not open. Check your connection and try again.</p>}
				</div>
			)}
		</section>
	);
}

const xLimit = 280;

/** A cleared room, shared in the learner's own words (share.ts). They edit the draft here, and nothing
 * leaves the page until they post it on X or LinkedIn themselves. */
function ShareRoom({ title, words }: { title: string; words: string }) {
	const [text, setText] = useState(() => shareDraft(title, words));
	const links = shareLinks(text.trim());
	const blank = text.trim() === '';
	return (
		<section className="journal-share" aria-labelledby="journal-share-title">
			<h4 id="journal-share-title">Share what you learned</h4>
			<p className="skill-map-quiet">You cleared this room. Explaining it to others helps you keep it.</p>
			<label className="journal-share-label" htmlFor="journal-share-text">Your post, in your words</label>
			<textarea id="journal-share-text" className="journal-share-text" rows={6} value={text}
				onChange={(event) => setText(event.target.value)} />
			{text.trim().length > xLimit && <p className="skill-map-quiet" id="journal-share-long">Longer than X allows ({text.trim().length} of {xLimit}). Shorten it for X, or post it on LinkedIn.</p>}
			<div className="journal-share-actions">
				<Button asChild variant="secondary"><a id="journal-share-x" href={links.x} target="_blank" rel="noopener noreferrer"
					aria-disabled={blank || undefined} onClick={(event) => { if (blank) event.preventDefault(); }}>Post on X</a></Button>
				<Button asChild variant="secondary"><a id="journal-share-linkedin" href={links.linkedIn} target="_blank" rel="noopener noreferrer"
					aria-disabled={blank || undefined} onClick={(event) => { if (blank) event.preventDefault(); }}>Post on LinkedIn</a></Button>
			</div>
		</section>
	);
}

/** An entry shows its time only when it differs from the one before, so a sitting reads as one time. */
function JournalEntry({ entry, repeatsTime }: { entry: Entry; repeatsTime: boolean }) {
	const { note } = entry;
	const at = repeatsTime ? undefined : entry.at;
	return (
		<li className="journal-entry" data-mark={note?.mark}>
			{(at || entry.question) && (
				<p className="journal-asked">
					{at && <time dateTime={at}>{usedLabel(at)}</time>}
					{entry.question && <span className="journal-question">{entry.question}</span>}
				</p>
			)}
			<p className="journal-words">{entry.words}</p>
			{note && (
				<aside className="journal-note">
					<HandNote text={sentence(markWords[note.mark])} />
					{note.missing && <span> What tripped you up: {note.missing}</span>}
					{note.fixedAt && <span> You were sure here. You fixed it {fixedLabel(note.fixedAt)}.</span>}
				</aside>
			)}
		</li>
	);
}

function sameTime(entry: Entry, before: Entry | undefined): boolean {
	return Boolean(entry.at && before?.at && usedLabel(entry.at) === usedLabel(before.at));
}

function sentence(words: string): string {
	return `${words.charAt(0).toUpperCase()}${words.slice(1)}.`;
}

/** "on Dec 3", or "today" when it was today. */
function fixedLabel(at: string, now = new Date()): string {
	const when = new Date(at);
	return when.toDateString() === now.toDateString() ? 'today' : `on ${usedLabel(at, now)}`;
}
