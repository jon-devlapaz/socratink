import type { EntryRecord } from '@earendil-works/pi-durable';
import { learnerVisibleText, withoutTutorNote } from '../../learning/learner-text.ts';
import { holdsBackAnswer, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { holdsKey } from '../../learning/step.ts';
import { parseRevealDefinition, revealToolName } from '../../reveal.ts';
import type { ProductMessage, Snapshot } from './contract.ts';

/** What the tutor had written when it marked an answer, what it wrote after, and whether an earlier message had marked anything. */
export type AnswerMark = { words: string; after: string; marked: boolean };

/** Reads the first full answer or worked example that this entry marks. Undefined when it marks none. */
export function answerMark(entry: EntryRecord, reply: ProductMessage): Omit<AnswerMark, 'after'> | undefined {
	for (const message of entry.model ?? []) {
		if (message.role !== 'assistant') continue;
		const isMark = (block: (typeof message.content)[number]) => block.type === 'toolCall' && block.name === revealToolName;
		const at = message.content.findIndex((block) => block.type === 'toolCall' && isMark(block)
			&& ['full_answer', 'worked_example'].includes(parseRevealDefinition(block.arguments)?.kind ?? ''));
		if (at < 0) continue;
		// Marked first and written after, in one message: the page never showed it.
		const markedFirst = message.content.slice(at).some((block) => block.type === 'text' && block.text.trim());
		const marks = (reply.tools ?? []).filter((tool) => tool.name === revealToolName).length;
		return { words: markedFirst ? '' : reply.text, marked: marks > message.content.filter(isMark).length };
	}
	return undefined;
}

/** Known words that only hand the turn back: "Your turn.", "Now you try it." Any other word after the mark may be the answer itself. */
const handsOver = new Set('your turn now you try it this that one again once more over to have give a go shot ok okay so please'.split(' '));

/** What a text says, questions left out. Code counts, because an answer can be code alone. */
const says = (text: string) => (text.replace(/[^.!?\n]*\?+/gu, ' ').toLowerCase().match(/[\p{L}\p{N}]+|`[^`\n]+`/gu) ?? []);

/** Notes, for credit alone, each reply whose answer the page showed and then took back for the See it card, because the tutor marked it
 * after writing it. The learner can copy it once they press Try once more (Astra's read of PR 728). An answer the page held back
 * (live-reply.ts) was never read, and neither was one written after its mark: there, anything before the mark is feedback. Both parts
 * are read as the learner would, so a line that the page hides changes nothing. This can only add help. */
export function noteReadAnswers(projected: Snapshot, marks: ReadonlyMap<string, AnswerMark>) {
	for (const submission of projected.submissions) {
		const mark = marks.get(submission.id);
		const shown = projected.messages.findLast((message) => message.role === 'assistant' && message.submissionId === submission.id)?.text;
		if (!mark || submission.tryOnceMore || shown) continue;
		const noted = holdsKey(submission.step);
		const words = learnerVisibleText(noted ? withoutTutorNote(mark.words, true) : mark.words);
		const after = learnerVisibleText(noted ? withoutTutorNote(mark.after) : mark.after);
		const held = holdsBackAnswer(submission.text) || markRevealRetryReason({ revealed: mark.marked, learnerText: submission.text,
			cardHelp: submission.cardHelp?.kind, assistantText: words, alreadyRetried: false }) !== undefined;
		if (!held && says(words).length > 0 && says(after).every((word) => handsOver.has(word))) submission.readBeforeCard = true;
	}
}
