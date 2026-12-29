import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { maxAgainLength, returnsToday } from '../learning/ask-again.ts';
import { fetchKept, keepQuestion, type Kept } from './client/ask-again.ts';

const when = 'On your first screen in three days';

/** The quiet offer under a question of the learner's own: keep it, and Socratink asks it back once, three days on. Nothing happens unless they
 * press it. They can change the words first, and Undo takes it back. */
export function AskAgain({ conversationId, submissionId, question }: { conversationId: string; submissionId: string; question: string }) {
	const [kept, setKept] = useState<Kept>();
	const [state, setState] = useState<'reading' | 'rest' | 'writing' | 'busy' | 'failed'>('reading');
	const [words, setWords] = useState(question);
	const field = useRef<HTMLTextAreaElement>(null);
	const key = useRef<HTMLButtonElement>(null);
	const focusKey = useRef(false);
	const id = useId();
	useEffect(() => {
		let active = true;
		// Unread, it can't tell whether this question is kept already, so it offers nothing: a second Save would start the three days over.
		fetchKept(conversationId).then((all) => { if (active) { setKept(all[submissionId]); setState('rest'); } }, () => undefined); // guard-ok: hidden-failure: the offer stays away, and the chat itself needs nothing from it
		return () => { active = false; };
	}, [conversationId, submissionId]);
	const open = !kept && (state === 'writing' || state === 'busy' || state === 'failed');
	useEffect(() => {
		if (state === 'writing') field.current?.focus();
		if (state === 'rest' && focusKey.current) { focusKey.current = false; key.current?.focus(); }
	}, [state, kept]);
	const store = async (next: string | undefined) => {
		if (state === 'busy') return;
		setState('busy');
		try {
			setKept(await keepQuestion(conversationId, submissionId, next));
			focusKey.current = true;
			setState('rest');
		} catch { setState('failed'); }
	};
	if (state === 'reading' || (kept && returnsToday(kept.at, Date.now()))) return null;
	const failed = state === 'failed' && <p className="ask-again-failed" role="alert">That was not saved. Check your connection and try again.</p>;
	if (open) return <form className="ask-again-slip" onSubmit={(event) => { event.preventDefault(); if (words.trim()) void store(words); }}
		onKeyDown={(event) => { if (event.key === 'Escape') { focusKey.current = true; setState('rest'); } }}>
		<label htmlFor={id}>{when}</label>
		<textarea id={id} ref={field} rows={2} maxLength={maxAgainLength} value={words} readOnly={state === 'busy'} onChange={(event) => setWords(event.target.value)} />
		{failed}
		<div className="ask-again-keys">
			<Button type="submit" size="sm" disabled={!words.trim() || state === 'busy'}>Save</Button>
			<Button type="button" variant="ghost" size="sm" className="discovery-quiet" onClick={() => { focusKey.current = true; setWords(question); setState('rest'); }}>Cancel</Button>
		</div>
	</form>;
	return <div className="ask-again">
		{kept ? <><span role="status">{when}</span>{' '}
			<button type="button" ref={key} className="ask-again-key" aria-label={`Undo: don’t ask me “${kept.question}” again`} disabled={state === 'busy'} onClick={() => void store(undefined)}>Undo</button></>
			: <button type="button" ref={key} className="ask-again-key" onClick={() => setState('writing')}>Ask me this again</button>}
		{failed}
	</div>;
}
