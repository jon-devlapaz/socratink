import { steeringPrefix } from '../config/chat-message.ts';
import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import type { RevealDefinition } from '../reveal.ts';

const noIdea = /\b(?:i (?:don'?t|do not) know|idk|no idea|not a clue|(?:i'?ve|i have) never (?:studied|learned|learnt|heard of|seen))\b/i;

/** True when a short message of the learner's own says they have nothing to attempt
 * ("I don't know, I have never studied this"). Long messages are attempts with a hedge. */
export function saysNoIdea(learnerText: string): boolean {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return false;
	return learnerText.trim().split(/\s+/).length <= 15 && noIdea.test(learnerText);
}

/** Words of statement in a reply: fenced blocks (such as the skill map), inline code, quotes and questions left out. */
export function statementWords(text: string): number {
	const prose = text.replace(/^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?(?:^ {0,3}\1[^\n]*$|(?![\s\S]))/gm, '')
		.replace(/`[^`\n]*`/g, '')
		.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
	return prose.replace(/[^.!?\n]*\?+/g, ' ').split(/\s+/).filter(Boolean).length;
}

// Hand read of 140 replies from paid eval runs (2026-12-02): the tutor marked 13 of 52 teaching replies.
// At 60 statement words a reply to "I don't know" was teaching 6 times in 7; at 40, every teaching reply was caught.
const taughtWords = 60;
const shownWords = 40;

/** The reveal Socratink records itself when the tutor taught and left it unmarked, so the record of
 * help does not depend on the tutor reporting it. Two cases code can see without the tutor:
 * the learner pressed See it and got an explanation, or said they have no idea and got one.
 * A hint mark stays as it is: this only fills in a reply that carries no reveal. */
export function teachingMark(input: {
	readonly replyText: string;
	readonly marked: boolean;
	readonly sawIt?: RevealDefinition;
	readonly learnerText: string;
}): RevealDefinition | undefined {
	if (input.marked) return undefined;
	const words = statementWords(input.replyText);
	if (input.sawIt && words >= shownWords) return { ...input.sawIt, requested: true };
	if (saysNoIdea(input.learnerText) && words >= taughtWords) return { kind: 'partial' };
	return undefined;
}
