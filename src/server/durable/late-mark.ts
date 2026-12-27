import type { EntryRecord } from '@earendil-works/pi-durable';
import { learnerVisibleText } from '../../learning/learner-text.ts';
import { holdsBackAnswer, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { statementWords } from '../../learning/seen-help.ts';
import { parseRevealDefinition, revealToolName } from '../../reveal.ts';
import type { ProductMessage, Snapshot } from './contract.ts';

/** What the tutor had written when it marked an answer, and whether it had marked anything before. */
export type WordsAtMark = { words: string; marked: boolean };

/** Reads the first full answer or worked example that this entry marks. Undefined when it marks none. */
export function wordsAtMark(entry: EntryRecord, reply: ProductMessage): WordsAtMark | undefined {
	for (const message of entry.model ?? []) {
		if (message.role !== 'assistant') continue;
		const at = message.content.findIndex((block) => block.type === 'toolCall' && block.name === revealToolName
			&& ['full_answer', 'worked_example'].includes(parseRevealDefinition(block.arguments)?.kind ?? ''));
		if (at < 0) continue;
		// Marked first and written after, in one message: the page never showed it.
		const markedFirst = message.content.slice(at).some((block) => block.type === 'text' && block.text.trim());
		const marks = (reply.tools ?? []).filter((tool) => tool.name === revealToolName).length;
		return { words: markedFirst ? '' : reply.text, marked: marks > 1 };
	}
	return undefined;
}

/** Notes, for credit alone, each reply whose answer the page showed and then took back for the See it card, because the tutor marked it
 * after writing it. The learner can copy it once they press Try once more (Astra's read of PR 728). An answer the page held back
 * (live-reply.ts) was never read, and neither was one written after its mark: there, anything before the mark is feedback. A mark
 * with only a question after it came last. This can only add help. */
export function noteReadAnswers(before: Snapshot, after: Snapshot, marks: ReadonlyMap<string, WordsAtMark>) {
	const textIn = (snapshot: Snapshot, id: string) => snapshot.messages.findLast((message) => message.role === 'assistant' && message.submissionId === id)?.text ?? '';
	for (const submission of after.submissions) {
		const mark = marks.get(submission.id);
		const whole = textIn(before, submission.id);
		if (!mark || !whole || submission.tryOnceMore || textIn(after, submission.id)) continue;
		const words = learnerVisibleText(mark.words);
		const held = holdsBackAnswer(submission.text) || markRevealRetryReason({ revealed: mark.marked, learnerText: submission.text,
			cardHelp: submission.cardHelp?.kind, assistantText: words, alreadyRetried: false }) !== undefined;
		if (!held && statementWords(words) > 0 && statementWords(whole) <= statementWords(words)) submission.readBeforeCard = true;
	}
}
