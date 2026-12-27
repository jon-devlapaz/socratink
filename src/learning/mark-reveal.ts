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
	return answerRequest.test(ownWords(learnerText));
}

/** A no that is not about knowing, feeling or managing something: "don't", "I'd rather you didn't", "without". */
const no = String.raw`(?<!\bwhy )\b(?:(?:do|did|wo|would|should)n['’]?t|(?:do|did|will|would|should) not|not|never|no need|without|avoid)\b(?!\s+(?:know|get|understand|remember|see|care|mind|have|think|sure|make|work|working|help|helping|you)\b)`;
/** The no comes before the request in one clause, or stands alone before a comma ("don't, please, tell me the answer"). */
const refusedBefore = new RegExp(`${no}(?:[^,;:]*|\\s*,.*)$`, 'i');
/** The learner takes the request back: "Actually, don't.", "no, not yet", "never mind", "just a hint". */
const takenBack = new RegExp(`${no}(?=\\s*(?:[.,!;]|$))|\\bnot (?:yet|now)\\b|\\bnever ?mind\\b|\\b(?:just|only) (?:a|one) (?:small |little )?(?:hint|clue)\\b|\\b(?:do(?:n['’]?t| not)) do (?:that|it)\\b`, 'im');
const refusedReveal = new RegExp(`${no}(?:\\s+\\S+){0,4}?\\s+(?:tell(?:ing)?|giv(?:e|ing)|show(?:ing)?|reveal(?:ing)?|say(?:ing)?|shar(?:e|ing))\\b[^.;!?\\n]*\\b(?:answer|solution)\\b|${no}(?:\\s+\\S+){0,2}?\\s+spoil|\\bno (?:full )?answers?\\b`, 'i');

/** True when the learner's words let the answer show without a See it card: their last request for it is a yes, and they do not
 * take it back after. Words that say both, or that code cannot tell, keep the card: one more press is cheaper than an answer
 * they did not want. Which written question comes next still goes by `asksForAnswer`. */
export function allowsAnswer(learnerText: string): boolean {
	const own = ownWords(learnerText);
	const last = [...own.matchAll(new RegExp(answerRequest, 'gim'))].at(-1);
	if (!last) return false;
	const sentence = own.slice(0, last.index).split(/[.;!?\n]/u).at(-1)!;
	return !refusedBefore.test(sentence) && !takenBack.test(own.slice(last.index + last[0].length));
}

/** True when the learner's words say no to the answer. Their no wins over a tutor that marks its reveal as asked for. */
export function refusesAnswer(learnerText: string): boolean {
	const own = ownWords(learnerText);
	return answerRequest.test(own) ? !allowsAnswer(learnerText) : refusedReveal.test(own);
}

function ownWords(learnerText: string): string {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return '';
	return learnerText.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '')
		.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n');
}
