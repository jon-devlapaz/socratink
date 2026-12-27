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
		const kept = JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as { question?: unknown; words?: unknown; turns?: unknown; erased?: unknown; sent?: Kept['sent'] } | null;
		// Words erased while their reply was on its way, and the reply came: nothing is left to keep away. An earlier turn may have the same words.
		const sent = kept?.sent;
		if (kept?.erased !== undefined && sent && card.turns.slice(sent.turns).some((turn) => turn.words === sent.words)) removeBrowserStorage(key(card));
		if (kept?.question !== card.question || typeof kept.words !== 'string' || typeof kept.turns !== 'number') return '';
		if (!card.turns.slice(kept.turns).some((turn) => turn.words === kept.words)) return kept.words;
		removeBrowserStorage(key(card));
	} catch {}
	return '';
}

/** `sent`: the words this browser last sent from this card, the tab that sent them, how many turns the
 * card had then, and their message's id once the server gave it. `erased`: the
 * learner cleared the field when the last message this page knew was that one. */
type Kept = { words?: unknown; sent?: { words: string; tab: string; turns: number; id?: string }; erased?: string };
/** This open page, which has one send on its way at a time. So an erasure or a receipt is never taken for another tab's send. */
const tab = Math.random().toString(36).slice(2);
const read = (card: Written): Kept | undefined => {
	try { return JSON.parse(readBrowserStorage(key(card)).value ?? 'null') as Kept | null ?? undefined; } catch { return undefined; }
};

/** Whether the failed message on the card is the one this browser sent. By its id: the same words can be another message. Only
 * when the receipt was lost is there no id, and then the words are all there is to go by. */
const isSent = (card: Written, sent: Kept['sent']): boolean => sent !== undefined && (sent.id === undefined ? sent.words === card.unsent : sent.id === card.last);

/** The words of a last try whose reply failed, or '' when there are none or the learner erased them here. An erasure belongs
 * to the message whose words were in the field: the one this page knew had failed, or the one this browser had just sent. */
export function unsentWords(card: Written): string {
	const kept = read(card);
	return !card.unsent || (kept?.erased !== undefined && (kept.erased === card.last || isSent(card, kept.sent))) ? '' : card.unsent;
}

/** Keeps that these words are on their way, so a tab that erases them before their reply fails can say which message it meant. */
export function sendingDraft(card: Written, words: string): void {
	writeBrowserStorage(key(card), JSON.stringify({ question: card.question, words, turns: card.turns.length, sent: { words, tab, turns: card.turns.length } }));
}

/** The server took them as message `id`. Another tab may have changed or erased the draft since. */
export function sentDraft(card: Written, id: string): void {
	const kept = read(card);
	if (kept?.sent && kept.sent.id === undefined && kept.sent.tab === tab) writeBrowserStorage(key(card), JSON.stringify({ ...kept, sent: { ...kept.sent, id } }));
}

/** Whether another tab erased the words this page has on their way: sending them kept them, so an erasure of this page's send came after. */
export function erasedOnWay(card: Written): boolean {
	const kept = read(card);
	return kept?.erased !== undefined && kept.sent?.tab === tab;
}

/** False when the browser would not keep it, so the page never says it did. No words is no draft, but words that were sent
 * and then erased can come back from the stored conversation, so this browser keeps that they were erased. */
export function writeCardDraft(card: Written, words: string): boolean {
	const sent = read(card)?.sent;
	if (words) return writeBrowserStorage(key(card), JSON.stringify({ question: card.question, words, turns: card.turns.length, sent }));
	// A send with no receipt that failed is the message on this card, so its id says enough.
	const known = card.unsent !== undefined && sent !== undefined && sent.id === undefined && isSent(card, sent);
	if (card.unsent || sent) return writeBrowserStorage(key(card), JSON.stringify({ erased: card.last, ...(known ? {} : { sent }) }));
	removeBrowserStorage(key(card));
	return true;
}

/** Calls back with the draft when another tab changes it. */
export function watchCardDraft(card: Written, onChange: (words: string) => void): () => void {
	const listener = (event: StorageEvent) => { if (event.key === key(card)) onChange(readCardDraft(card)); };
	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}
