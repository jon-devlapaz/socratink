import { useEffect, useRef, useState } from 'react';
import { againId, ownQuestion, returnsToday } from '../learning/ask-again.ts';
import type { DisplayedTurn } from './chat-turns.ts';
import { cantTell, fetchKept, keepQuestion, readKept, undoQuestion, type Kept } from './client/ask-again.ts';

/** Holds the offer's place until it can show, so it never pushes the learner's words up as the reply lands. */
const place = <div className="ask-again" data-waiting aria-hidden="true" />;

/** The offer under a learner's turn, once the reply to it is on screen; until then its place, while that reply is `coming`. A press on a card holds no question of theirs. None in the chat of a question that is back: that comes back once. */
export function askAgainUnder(item: DisplayedTurn, conversationId: string | undefined, answeredBy: string | undefined, coming = false) {
	const said = item.shownText ?? item.text;
	const own = item.role === 'You' && !item.learnerKind && !item.cardHelp && !item.cardAnswer ? ownQuestion(said) : undefined;
	if (!own || !conversationId || againId(conversationId)) return null;
	return answeredBy ? <AskAgain key={answeredBy} conversationId={conversationId} submissionId={answeredBy} question={own} part={own !== said.trim()} /> : coming ? place : null;
}

/** The quiet offer under a question of the learner's own: one press keeps it as they typed it, and Socratink asks it back once, three days on. Undo
 * takes it back. Nothing happens unless they press it. `part`: they wrote more than the question, so the line names what comes back. */
function AskAgain({ conversationId, submissionId, question, part }: { conversationId: string; submissionId: string; question: string; part: boolean }) {
	const [kept, setKept] = useState<Kept>();
	const [state, setState] = useState<'reading' | 'rest' | 'busy' | 'failed'>('reading');
	const key = useRef<HTMLButtonElement>(null);
	const focusKey = useRef(false);
	useEffect(() => {
		let active = true;
		// Unread, it can't tell whether this question is kept already, so it offers nothing.
		fetchKept(conversationId).then((all) => { // guard-ok: hidden-failure: the offer stays away, and the chat itself needs nothing from it
			if (!active) return;
			setKept(all[submissionId]);
			setState('rest');
		}, () => undefined);
		return () => { active = false; };
	}, [conversationId, submissionId]);
	useEffect(() => { if (state === 'rest' && focusKey.current) { focusKey.current = false; key.current?.focus(); } }, [state, kept]);
	/** Keeps the question or takes it back, then shows what is kept, not what was pressed: the answer may have been lost. */
	const press = async () => {
		if (state === 'busy') return;
		setState('busy');
		const now = await (kept ? undoQuestion(conversationId, submissionId) : keepQuestion(conversationId, submissionId, question)).then((is) => ({ is }), // guard-ok: hidden-failure: with no answer, what is kept is read, and the line below says so when that fails too
			() => readKept(conversationId).then((all) => ({ is: all[submissionId] }))).catch(() => undefined);
		// Unread, or as it was before the press: it can't say that the press did nothing, since it may still arrive.
		if (!now || Boolean(now.is) === Boolean(kept)) { setState('failed'); return; }
		setKept(now.is);
		focusKey.current = true;
		setState('rest');
	};
	// Back already, it is asked elsewhere, so nothing is offered here.
	if (state === 'reading' || (kept && returnsToday(kept.back, Date.now()))) return place;
	const button = { type: 'button', ref: key, className: 'ask-again-key', 'aria-busy': state === 'busy' || undefined, onClick: () => void press() } as const;
	return <div className="ask-again">
		{kept ? <><span role="status">{part && `“${kept.question}” `}{part ? 'on' : 'On'} your first screen in three days</span>{' '}
			<button key="undo" {...button} aria-label={`Undo: don’t ask me “${kept.question}” again`}>Undo</button></>
			: <button key="keep" {...button}>Ask me this again</button>}
		{state === 'failed' && <p className="ask-again-failed" role="alert">{cantTell}</p>}
	</div>;
}
