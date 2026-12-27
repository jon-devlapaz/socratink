import { steeringPrefix } from '../config/chat-message.ts';
import { questionnaireAnswerPrefix, type QuestionnaireHelp } from '../questionnaire.ts';
import { revealJson, revealToolName, type RevealDefinition } from '../reveal.ts';


export const markRevealRetryBodies = {
	requested: `The learner used the question card's help, so this turn gave assistance. Call ${revealToolName} now with the kind you gave: hint, worked_example, partial, or full_answer. Write no text.`,
	unmarked: `Check your last reply. If it supplied target content (a hint, worked example, partial explanation, or full answer, including a short explanation of new material), call ${revealToolName} now with that kind and write no text. If it only asked a question or gave feedback, end the turn with no text.`,
	asText: `Your reply wrote the ${revealToolName} input as JSON text, which the learner cannot use. Call ${revealToolName} now with that input, then write the content it marks for the learner.`,
} as const;

export type MarkRevealRetryReason = keyof typeof markRevealRetryBodies;

const helpKinds: Record<QuestionnaireHelp, RevealDefinition['kind']> = { hint: 'hint', unknown: 'partial' };

export function cardHelpReveal(help: QuestionnaireHelp, target?: string): RevealDefinition {
	return { kind: helpKinds[help], ...(target ? { target } : {}) };
}

const helpRequest = /\b(?:hints?|clue|just tell me|tell me the answer|give me the answer|what(?:['’]s| is) the answer|i (?:don['’]?t|do not) know|idk|no idea|i['’]?m stuck|i am stuck|explain (?:it|this|that)|show me how|which (?:one|choice|option|answer) (?:is|was) (?:right|correct)|what(?:['’]s| is| was) the (?:right|correct) (?:one|choice|option|answer))\b/i;
export const revealCue = /\b(?:here['’]?s a hint|hint:|the (?:answer|key idea|trick) is|worked example|here['’]?s how (?:it|this) works)/i;

const tryAgain = String.raw`try\b.*\b(?:once more|one more time|again)\b`;
const leadIn = String.raw`(?:(?:then|now|so|and|but|please|ok(?:ay)?|next|just|go ahead(?: and)?),?\s+)*`;
// An instruction to the learner, so it opens its clause: "Try that part once more", "Look at the sum, then try it again", "Can you try that again?".
// A sentence about something else that tries again ("the call would open the next folder and try the search again") has its own subject.
const invitation = new RegExp(String.raw`^${leadIn}(?:${tryAgain}`
	+ String.raw`|(?:think|look|check|read|go|start|take|use|count|work|trace|compare|redo|find|imagine|picture|remember)\b.*(?:,|\band|\bthen)\s+${leadIn}${tryAgain}`
	+ String.raw`|(?:(?:can|could|would) you|(?:do you |would you )?(?:want|like) to|let['’]?s|i(?:['’]d| would) like you to)\s+(?:please\s+)?${tryAgain}`
	+ String.raw`|(?:have|take|give)\s(?:(?:it|this|that)\b(?: \w+)?\s)?(?:another|one more) (?:try|go|shot)\b)`, 'iu');
const sentences = new Intl.Segmenter('en', { granularity: 'sentence' });

/** True when a reply, as the learner reads it, ends by inviting them to try again: "Try that part once more." A short clue or the question may follow it. */
export function invitesAnotherTry(replyText: string): boolean {
	return [...sentences.segment(replyText.slice(-1000).replace(/\n+/gu, '\n'))].slice(-4)
		.some(({ segment }) => segment.split(/[—–;:]|\s-\s/u).some((clause) => invitation.test(clause.replace(/^[^\p{L}]+/u, '').replace(/\s+/gu, ' '))));
}

export function markRevealRetryReason(input: {
	readonly revealed: boolean;
	readonly learnerText: string;
	readonly cardHelp?: QuestionnaireHelp;
	readonly assistantText: string;
	readonly alreadyRetried: boolean;
}): MarkRevealRetryReason | undefined {
	if (input.revealed || input.alreadyRetried) return undefined;
	const markAsText = revealJson.test(input.assistantText);
	// A reply that is only the input has nothing to show yet; one with text beside it needs only the call.
	if (markAsText && /^\s*\{[\s\S]*\}\s*$/u.test(input.assistantText)) return 'asText';
	if (input.cardHelp) return 'requested';
	if (markAsText || helpRequest.test(input.learnerText) || revealCue.test(input.assistantText)
		|| (input.learnerText.startsWith(questionnaireAnswerPrefix) && input.learnerText.endsWith(': Try once more'))) return 'unmarked';
	return undefined;
}

// Only plain requests for the answer itself. "just tell me" counts when it ends a
// line, so "just tell me if I'm right" does not.
const answerRequest = /\b(?:(?:just )?(?:tell|give|show) me the (?:full )?answer\b|just tell me(?: it)?(?=[\s.!]*$))/im;

const noIdea = /\b(?:i (?:don['’]?t|do not) know|idk|no idea|not a clue|(?:i['’]?ve|i have) never (?:studied|learned|learnt|heard of|seen))\b/i;
const hintRequest = /\b(?:hint|clue)\b/i;

/** True when a short message of the learner's own says they have nothing to attempt
 * ("I don't know, I have never studied this"). Teaching then is what they need, so it
 * shows without a See it card. Long messages are attempts with a hedge, not a pass. */
export function saysNoIdea(learnerText: string): boolean {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return false;
	return learnerText.trim().split(/\s+/).length <= 15 && noIdea.test(learnerText);
}

/** True when a short message of the learner's own asks for a hint ("Can I get a hint?", the Hint key under a reply).
 * A long message that holds the word is an attempt. */
export function asksForHint(learnerText: string): boolean {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return false;
	return learnerText.trim().split(/\s+/).length <= 8 && hintRequest.test(learnerText);
}

/** True when the learner's own words ask for the answer, anywhere in the
 * message, including a first message that also asks the question. Card answers,
 * steering, quoted lines and fenced code are not the learner's request. */
export function asksForAnswer(learnerText: string): boolean {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return false;
	const own = learnerText.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '')
		.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n');
	return answerRequest.test(own);
}
