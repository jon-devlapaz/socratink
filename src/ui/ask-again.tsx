import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { againId, maxAgainLength, ownQuestion, returnsToday } from '../learning/ask-again.ts';
import type { DisplayedTurn } from './chat-turns.ts';
import { cantTell, fetchKept, keepQuestion, keepSlipWords, readKept, slipWords, undoQuestion, type Kept } from './client/ask-again.ts';

const when = 'On your first screen in three days';
const oneLine = (words: string) => words.replace(/\s+/gu, ' ').trim();

/** The offer under a learner's turn, once the reply to it is on screen. A press on a card holds no question of theirs. None in the chat of a question that is back: that comes back once. */
export function askAgainUnder(item: DisplayedTurn, conversationId: string | undefined, answeredBy: string | undefined) {
	const own = item.role === 'You' && !item.learnerKind && !item.cardHelp && !item.cardAnswer ? ownQuestion(item.shownText ?? item.text) : undefined;
	return own && conversationId && !againId(conversationId) && answeredBy ? <AskAgain key={answeredBy} conversationId={conversationId} submissionId={answeredBy} question={own} /> : null;
}

/** The quiet offer under a question of the learner's own: keep it, and Socratink asks it back once, three days on. Nothing happens unless they
 * press it. They can change the words first, and Undo takes it back. */
function AskAgain({ conversationId, submissionId, question }: { conversationId: string; submissionId: string; question: string }) {
	const [kept, setKept] = useState<Kept>();
	const [state, setState] = useState<'reading' | 'rest' | 'writing' | 'busy' | 'failed'>('reading');
	const [words, setWords] = useState(question);
	/** Another tab changed what is kept. `mine`: words written here still wait, because it kept others first. Nothing more changes until the learner presses again. */
	const [elsewhere, setElsewhere] = useState<'mine' | 'theirs'>();
	const field = useRef<HTMLTextAreaElement>(null);
	const key = useRef<HTMLButtonElement>(null);
	const focusKey = useRef(false);
	const focusField = useRef(false);
	const id = useId();
	const forget = () => { keepSlipWords(conversationId, submissionId, undefined); setWords(question); setElsewhere(undefined); };
	const change = (next: string) => { setWords(next); keepSlipWords(conversationId, submissionId, next); };
	useEffect(() => {
		if (state !== 'reading') return;
		let active = true;
		// Unread, it can't tell whether this question is kept already, so it offers nothing.
		fetchKept(conversationId).then((all) => { // guard-ok: hidden-failure: the offer stays away, and the chat itself needs nothing from it
			if (!active) return;
			const left = slipWords(conversationId, submissionId);
			const now = all[submissionId];
			setKept(now);
			if (left !== undefined) setWords(left);
			// Saved after all: the slip's words are the ones that are kept.
			if (now?.question === oneLine(left ?? '')) forget();
			else if (now && left !== undefined) setElsewhere('mine');
			setState(left !== undefined && !now ? 'writing' : 'rest');
		}, () => undefined);
		return () => { active = false; };
	}, [conversationId, submissionId, state]);
	const open = !kept && (state === 'writing' || state === 'busy' || state === 'failed');
	useEffect(() => {
		if (state === 'writing' && focusField.current) { focusField.current = false; field.current?.focus(); }
		if (state === 'rest' && focusKey.current) { focusKey.current = false; key.current?.focus(); }
	}, [state, kept]);
	/** Saves `saved`, or takes back what is shown. It then goes by what is kept, not by the press: another tab may have won, or the answer been lost. */
	const store = async (write: () => Promise<Kept | undefined>, saved?: string) => {
		if (state === 'busy') return;
		setState('busy');
		const settle = (now: Kept | undefined) => {
			setKept(now);
			focusKey.current = true;
			if (saved !== undefined && now?.question !== oneLine(saved)) setElsewhere('mine');
			else if (saved === undefined && now) setElsewhere((was) => was ?? 'theirs');
			else if (saved === undefined && elsewhere === 'mine') { setElsewhere(undefined); focusField.current = true; setState('writing'); return; }
			else forget();
			setState('rest');
		};
		try { settle(await write()); } catch {
			const now = await readKept(conversationId).then((all) => ({ is: all[submissionId] }), () => undefined); // guard-ok: hidden-failure: the line below tells the learner
			// Unread, or as it was before the press: it can't say that the press did nothing, since it may still arrive.
			if (!now || now.is?.id === kept?.id) setState('failed');
			else settle(now.is);
		}
	};
	const cancel = () => {
		// A Save on its way can't be called back, so the slip waits for it.
		if (state === 'busy') return;
		forget();
		focusKey.current = true;
		// A Save that failed here may still have been stored, so what is kept is read again.
		setState(state === 'failed' ? 'reading' : 'rest');
	};
	if (state === 'reading' || (kept && returnsToday(kept.back, Date.now()))) return null;
	const busy = state === 'busy';
	const failed = state === 'failed' && <p className="ask-again-failed" role="alert">{cantTell}</p>;
	if (open) return <form className="ask-again-slip" onSubmit={(event) => { event.preventDefault(); if (words.trim()) void store(() => keepQuestion(conversationId, submissionId, words), words); }}
		onKeyDown={(event) => { if (event.key === 'Escape') cancel(); }}>
		<label htmlFor={id}>{when}</label>
		<textarea id={id} ref={field} rows={2} maxLength={maxAgainLength} value={words} readOnly={busy} onChange={(event) => change(event.target.value)} />
		{failed}
		<div className="ask-again-keys">
			<Button type="submit" size="sm" disabled={!words.trim() || busy}>Save</Button>
			<Button type="button" variant="ghost" size="sm" className="discovery-quiet" disabled={busy} onClick={cancel}>Cancel</Button>
		</div>
	</form>;
	return <div className="ask-again">
		{kept ? <><span role="status">{elsewhere ? `Another tab kept this: “${kept.question}”${elsewhere === 'mine' ? ' Undo it to use your own words.' : ''}` : when}</span>{' '}
			<button type="button" ref={key} className="ask-again-key" aria-label={`Undo: don’t ask me “${kept.question}” again`} disabled={busy} onClick={() => void store(() => undoQuestion(conversationId, submissionId, kept.id))}>Undo</button>
			{elsewhere === 'mine' && <button type="button" className="ask-again-key" disabled={busy} onClick={() => { forget(); key.current?.focus(); }}>Keep that one</button>}</>
			: <button type="button" ref={key} className="ask-again-key" onClick={() => { change(question); focusField.current = true; setState('writing'); }}>Ask me this again</button>}
		{failed}
	</div>;
}
