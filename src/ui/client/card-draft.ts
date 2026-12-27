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
		const kept = JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as { question?: unknown; words?: unknown; turns?: unknown } | null;
		if (kept?.question !== card.question || typeof kept.words !== 'string' || typeof kept.turns !== 'number') return '';
		if (!card.turns.slice(kept.turns).some((turn) => turn.words === kept.words)) return kept.words;
		removeBrowserStorage(key(card));
	} catch {}
	return '';
}

type Kept = { words?: unknown; sent?: unknown; erased?: unknown };
const read = (card: Written): Kept | undefined => {
	try { return JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as Kept | null ?? undefined; } catch { return undefined; }
};

/** The words of a last try whose reply failed, or '' when there are none or the learner erased them here: from the message this
 * page knew had failed, or from the words this browser sent, when a tab erased them before it heard that the reply failed. */
export function unsentWords(card: Written): string {
	const kept = read(card);
	return !card.unsent || (kept?.erased !== undefined && (kept.erased === card.last || kept.sent === card.unsent)) ? '' : card.unsent;
}

/** False when the browser would not keep it, so the page never says it did. No words is no draft, but words that were sent
 * and then erased can come back from the stored conversation, so this browser keeps that they were erased. */
export function writeCardDraft(card: Written, words: string, sent = read(card)?.sent): boolean {
	const more = sent === undefined ? {} : { sent };
	if (words) return writeBrowserStorage(key(card), JSON.stringify({ question: card.question, words, turns: card.turns.length, ...more }));
	if (card.unsent || sent !== undefined) return writeBrowserStorage(key(card), JSON.stringify({ erased: card.last, ...more }));
	removeBrowserStorage(key(card));
	return true;
}

/** Calls back with the draft when another tab changes it. */
export function watchCardDraft(card: Written, onChange: (words: string) => void): () => void {
	const listener = (event: StorageEvent) => { if (event.key === key(card)) onChange(readCardDraft(card)); };
	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}
