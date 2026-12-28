import type { EntryRecord } from '@earendil-works/pi-durable';
import { learnerVisibleText, withoutTutorNote } from '../../learning/learner-text.ts';
import { holdsBackAnswer, markRevealRetryReason } from '../../learning/mark-reveal.ts';
import { holdsKey } from '../../learning/step.ts';
import { parseQuestionnaireDefinition } from '../../questionnaire.ts';
import { parseRevealDefinition, revealToolName } from '../../reveal.ts';
import type { ProductMessage, Snapshot } from './contract.ts';

/** What the tutor had written when it marked an answer, and whether an earlier message had marked anything. */
export type AnswerMark = { words: string; marked: boolean };

/** Reads the first full answer or worked example that this entry marks. `before` is the reply as it stood before the entry.
 * Undefined when it marks none. */
export function answerMark(entry: EntryRecord, before: string, reply: ProductMessage): AnswerMark | undefined {
	for (const message of entry.model ?? []) {
		if (message.role !== 'assistant') continue;
		const isMark = (block: (typeof message.content)[number]) => block.type === 'toolCall' && block.name === revealToolName;
		const at = message.content.findIndex((block) => block.type === 'toolCall' && isMark(block)
			&& ['full_answer', 'worked_example'].includes(parseRevealDefinition(block.arguments)?.kind ?? ''));
		if (at < 0) continue;
		const wroteFirst = message.content.slice(0, at).some((block) => block.type === 'text' && block.text.trim());
		const marks = (reply.tools ?? []).filter((tool) => tool.name === revealToolName).length;
		return { words: wroteFirst ? reply.text : before, marked: marks > message.content.filter(isMark).length };
	}
	return undefined;
}

/** Whether a text says anything beside a question. Code counts, because an answer can be code alone. */
const says = (text: string) => /[^\s*_#>-]/u.test(text.replace(/[^.!?\n]*\?+/gu, ' '));

/** Notes, for credit alone, each reply that the page showed words of and then took back for the See it card, because the tutor marked
 * it after writing them. Those words may be the answer, which the learner can copy once they press Try once more (Astra's read of PR
 * 728). They may also be feedback, with the answer written after the mark. The record can't tell, and guessing from the later words
 * missed cases in two reviews of PR 731, so any words count as help. Words that the page held back (live-reply.ts), hid, or never
 * put behind a card were not read. This can only add help. */
export function noteReadAnswers(projected: Snapshot, marks: ReadonlyMap<string, AnswerMark>) {
	for (const submission of projected.submissions) {
		const mark = marks.get(submission.id);
		const reply = projected.messages.findLast((message) => message.role === 'assistant' && message.submissionId === submission.id);
		if (!mark || parseQuestionnaireDefinition(reply?.data?.questionnaire?.at(-1))?.kind !== 'reveal-consent') continue;
		const words = learnerVisibleText(holdsKey(submission.step) ? withoutTutorNote(mark.words, true) : mark.words);
		const held = holdsBackAnswer(submission.text) || markRevealRetryReason({ revealed: mark.marked, learnerText: submission.text,
			cardHelp: submission.cardHelp?.kind, assistantText: words, alreadyRetried: false }) !== undefined;
		if (!held && says(words)) submission.readBeforeCard = true;
	}
}
