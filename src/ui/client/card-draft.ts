import { readBrowserStorage, removeBrowserStorage, writeBrowserStorage } from './browser-storage.ts';

/** The half-written answer on one card of the one-card trial (card.html), kept in this browser until it is sent. It is keyed
 * by the card, whose id names its learner, and it holds the exact question it was written for, so words never come back on
 * another card, under another question or for another learner. */
const key = (cardId: string) => `socratink-card-draft:${cardId}`;

export function readCardDraft(cardId: string, question: string): string {
	try {
		const kept = JSON.parse(readBrowserStorage(key(cardId)).value ?? 'null') as { question?: unknown; words?: unknown } | null;
		return kept?.question === question && typeof kept.words === 'string' ? kept.words : '';
	} catch {
		return '';
	}
}

/** False when the browser would not keep it, so the page never says it did. */
export function writeCardDraft(cardId: string, question: string, words: string): boolean {
	if (words) return writeBrowserStorage(key(cardId), JSON.stringify({ question, words }));
	removeBrowserStorage(key(cardId));
	return true;
}

/** Drops the draft once the server has `sent`. Words written since, as in another tab, stay. */
export function sentCardDraft(cardId: string, question: string, sent: string): void {
	if (readCardDraft(cardId, question).trim() === sent.trim()) writeCardDraft(cardId, question, '');
}
