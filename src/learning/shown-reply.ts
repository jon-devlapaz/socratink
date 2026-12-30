import { parseQuestionnaireDefinition } from '../questionnaire.ts';
import { learnerVisibleText } from './learner-text.ts';

/** What the learner saw of a reply: its shown words, then its question card. A card that holds an answer back is no question. */
export function shownReply(message: { text: string; data?: Record<string, unknown[]> }): string {
	const card = parseQuestionnaireDefinition(message.data?.questionnaire?.at(-1));
	const asked = card && card.kind !== 'reveal-consent' ? card.items.map(({ prompt, choices }) => [prompt, ...choices.map(({ label }) => `- ${label}`)].join('\n')) : [];
	return [learnerVisibleText(message.text), ...asked].filter((part) => part.trim()).join('\n\n');
}
