import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { maxAgainLength, ownQuestion, returnsToday } from '../learning/ask-again.ts';
import type { DisplayedTurn } from './chat-turns.ts';
import { fetchKept, keepQuestion, keepSlipWords, slipWords, undoQuestion, type Kept } from './client/ask-again.ts';

const when = 'On your first screen in three days';

/** The offer under a learner's turn, once the reply to it is on screen. A press on a card holds no question of theirs. */
export function askAgainUnder(item: DisplayedTurn, conversationId: string | undefined, answeredBy: string | undefined) {
	const own = item.role === 'You' && !item.learnerKind && !item.cardHelp && !item.cardAnswer ? ownQuestion(item.shownText ?? item.text) : undefined;
	return own && conversationId && answeredBy ? <AskAgain key={answeredBy} conversationId={conversationId} submissionId={answeredBy} question={own} /> : null;
}

/** The quiet offer under a question of the learner's own: keep it, and Socratink asks it back once, three days on. Nothing happens unless they
 * press it. They can change the words first, and Undo takes it back. */
function AskAgain({ conversationId, submissionId, question }: { conversationId: string; submissionId: string; question: string }) {
	const [kept, setKept] = useState<Kept>();
	const [state, setState] = useState<'reading' | 'rest' | 'writing' | 'busy' | 'failed'>('reading');
	const [words, setWords] = useState(question);
	/** Another tab kept this question first, in other words than the ones just saved here. */
	const [elsewhere, setElsewhere] = useState(false);
	const field = useRef<HTMLTextAreaElement>(null);
	const key = useRef<HTMLButtonElement>(null);
	const focusKey = useRef(false);
	const focusField = useRef(false);
	const id = useId();
	const change = (next: string) => { setWords(next); keepSlipWords(conversationId, submissionId, next); };
	useEffect(() => {
		if (state !== 'reading') return;
		let active = true;
		// Unread, it can't tell whether this question is kept already, so it offers nothing.
		fetchKept(conversationId).then((all) => { // guard-ok: hidden-failure: the offer stays away, and the chat itself needs nothing from it
			if (!active) return;
			const left = slipWords(conversationId, submissionId);
			setKept(all[submissionId]);
			if (left !== undefined) setWords(left);
			setState(left !== undefined && !all[submissionId] ? 'writing' : 'rest');
		}, () => undefined);
		return () => { active = false; };
	}, [conversationId, submissionId, state]);
	const open = !kept && (state === 'writing' || state === 'busy' || state === 'failed');
	useEffect(() => {
		if (state === 'writing' && focusField.current) { focusField.current = false; field.current?.focus(); }
		if (state === 'rest' && focusKey.current) { focusKey.current = false; key.current?.focus(); }
	}, [state, kept]);
	const store = async (write: () => Promise<Kept | undefined>, saved?: string) => {
		if (state === 'busy') return;
		setState('busy');
		try {
			const now = await write();
			setKept(now);
			setElsewhere(saved !== undefined && now?.question !== saved.replace(/\s+/gu, ' ').trim());
			keepSlipWords(conversationId, submissionId, undefined);
			if (saved === undefined) setWords(question);
			focusKey.current = true;
			setState('rest');
		} catch { setState('failed'); }
	};
	const cancel = () => {
		// A Save on its way can't be called back, so the slip waits for it.
		if (state === 'busy') return;
		keepSlipWords(conversationId, submissionId, undefined);
		setWords(question);
		focusKey.current = true;
		// A Save that failed here may still have been stored, so what is kept is read again.
		setState(state === 'failed' ? 'reading' : 'rest');
	};
	if (state === 'reading' || (kept && returnsToday(kept.back, Date.now()))) return null;
	const busy = state === 'busy';
	const failed = state === 'failed' && <p className="ask-again-failed" role="alert">That was not saved. Check your connection and try again.</p>;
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
		{kept ? <><span role="status">{elsewhere ? `Another tab kept this first: “${kept.question}”. ${when}` : when}</span>{' '}
			<button type="button" ref={key} className="ask-again-key" aria-label={`Undo: don’t ask me “${kept.question}” again`} disabled={busy} onClick={() => void store(() => undoQuestion(conversationId, submissionId, kept.id))}>Undo</button></>
			: <button type="button" ref={key} className="ask-again-key" onClick={() => { change(question); focusField.current = true; setState('writing'); }}>Ask me this again</button>}
		{failed}
	</div>;
}
