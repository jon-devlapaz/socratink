import type { OneCard } from '../../learning/one-card.ts';
import { readBrowserStorage, removeBrowserStorage, writeBrowserStorage } from './browser-storage.ts';

/** The half-written answer on one card of the one-card trial (card.html), kept in this browser until it is sent. It is keyed
 * by the card, whose id names its learner, and it holds the exact question it was written for, so words never come back on
 * another card, under another question or for another learner. All tabs of this browser share the one draft. */
type Written = Pick<OneCard, 'id' | 'question' | 'turns' | 'last' | 'unsent'>;
const key = (card: Written) => `socratink-card-draft:${card.id}`;

/** The draft, or '' when there is none or the card already holds these words from a send after they were written: the receipt
 * was lost, as when the page closed first. */
export function readCardDraft(card: Written): string {
	try {
		const kept = JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as { question?: unknown; words?: unknown; turns?: unknown; erased?: unknown; sent?: unknown } | null;
		// Words erased while their reply was on its way, and the reply came: nothing is left to keep away.
		if (kept?.erased !== undefined && card.turns.some((turn) => turn.words === kept.sent)) removeBrowserStorage(key(card));
		if (kept?.question !== card.question || typeof kept.words !== 'string' || typeof kept.turns !== 'number') return '';
		if (!card.turns.slice(kept.turns).some((turn) => turn.words === kept.words)) return kept.words;
		removeBrowserStorage(key(card));
	} catch {}
	return '';
}

type Kept = { sent?: unknown; erased?: unknown };
const read = (card: Written): Kept | undefined => {
	try { return JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as Kept | null ?? undefined; } catch { return undefined; }
};

/** The words of a last try whose reply failed, or '' when there are none or the learner erased them here. An erasure belongs
 * to one failed message. A tab that erased the words before it heard of the failure knows only what this browser sent, so the
 * first failure with those words takes the erasure, and the same words in a later message come back. */
export function unsentWords(card: Written): string {
	if (!card.unsent) return '';
	const kept = read(card);
	if (kept?.erased === undefined) return card.unsent;
	if (kept.erased !== card.last && kept.sent === card.unsent) writeBrowserStorage(key(card), JSON.stringify({ erased: card.last }));
	else if (kept.erased !== card.last) return card.unsent;
	return '';
}

/** False when the browser would not keep it, so the page never says it did. No words is no draft, but words that were sent
 * and then erased can come back from the stored conversation, so this browser keeps that they were erased. */
export function writeCardDraft(card: Written, words: string, sent = read(card)?.sent): boolean {
	const more = sent === undefined ? {} : { sent };
	if (words) return writeBrowserStorage(key(card), JSON.stringify({ question: card.question, words, turns: card.turns.length, ...more }));
	if (card.unsent) return writeBrowserStorage(key(card), JSON.stringify({ erased: card.last }));
	if (sent !== undefined) return writeBrowserStorage(key(card), JSON.stringify({ erased: card.last, sent }));
	removeBrowserStorage(key(card));
	return true;
}

/** Calls back with the draft when another tab changes it. */
export function watchCardDraft(card: Written, onChange: (words: string) => void): () => void {
	const listener = (event: StorageEvent) => { if (event.key === key(card)) onChange(readCardDraft(card)); };
	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}
