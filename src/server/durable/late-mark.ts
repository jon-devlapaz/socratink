import type { EntryRecord } from '@earendil-works/pi-durable';
import { holdsBackAnswer, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { everShownText } from '../../learning/learner-text.ts';
import { parseRevealDefinition, revealToolName } from '../../reveal.ts';
import type { ProductMessage, Snapshot } from './contract.ts';

/** Whether the tutor had written anything when it marked an answer, and whether an earlier message had marked anything. */
export type AnswerMark = { wrote: boolean; marked: boolean };

/** Whether the tutor wrote any words in this entry. It asks the entry itself: a shown clue can be gone from the reply's text, for example
 * when a closing reasoning tag after it turns it into reasoning (Astra's read, 2026-12-28). */
export const wroteWords = (entry: EntryRecord): boolean => (entry.model ?? []).some((message) => message.role === 'assistant'
	&& message.content.some((block) => block.type === 'text' && block.text.trim() !== ''));

/** Reads the first full answer or worked example that this entry marks. `before` is whether the tutor wrote anything in the entries
 * before it. Undefined when it marks none. */
export function answerMark(entry: EntryRecord, before: boolean, reply: ProductMessage): AnswerMark | undefined {
	for (const message of entry.model ?? []) {
		if (message.role !== 'assistant') continue;
		const isMark = (block: (typeof message.content)[number]) => block.type === 'toolCall' && block.name === revealToolName;
		const at = message.content.findIndex((block) => block.type === 'toolCall' && isMark(block)
			&& ['full_answer', 'worked_example'].includes(parseRevealDefinition(block.arguments)?.kind ?? ''));
		if (at < 0) continue;
		const wroteFirst = message.content.slice(0, at).some((block) => block.type === 'text' && block.text.trim());
		const marks = (reply.tools ?? []).filter((tool) => tool.name === revealToolName).length;
		return { wrote: wroteFirst || before, marked: marks > message.content.filter(isMark).length };
	}
	return undefined;
}

/** The learner's own message kept the reply off the page until it ended (live-reply.ts). `marked`: a mark came before its words. */
const heldUntilItEnds = (submission: Snapshot['submissions'][number], marked: boolean) => holdsBackAnswer(submission.text)
	|| markRevealRetryReason({ revealed: marked, learnerText: submission.text, cardHelp: submission.cardHelp?.kind, assistantText: '', alreadyRetried: false }) !== undefined;

/** Notes what the page may have shown of each reply while it ran, for the grade of an answer in another chat (skill-map-judge.ts
 * taughtInOtherChat). A reply that was stopped or still runs has no See it card, and the finished text can have lost words that
 * showed, so neither is asked (Astra's read of PR 739). `said` is each reply's words, one item a round. */
export function noteShown(projected: Snapshot, marks: ReadonlyMap<string, AnswerMark>, said: ReadonlyMap<string, string[]>, anyMark: ReadonlySet<string>) {
	for (const submission of projected.submissions) {
		// A reply to Try once more shows only as its one finished question (reveal-consent.ts).
		if (submission.tryOnceMore) continue;
		const mark = marks.get(submission.id);
		submission.shown = { held: heldUntilItEnds(submission, mark ? mark.marked : anyMark.has(submission.id)), beforeMark: mark?.wrote === true,
			// Words before a mark count whole (`beforeMark`). After one, the answer waits behind its See it card or shows in the finished reply.
			text: mark ? '' : (said.get(submission.id) ?? []).map(everShownText).filter(Boolean).join('\n\n') };
	}
}
