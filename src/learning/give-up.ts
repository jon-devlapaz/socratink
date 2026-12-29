import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { asksForAnswer, saysNoIdea } from './mark-reveal.ts';
import { saysDontKnow } from './skill-map-grader.ts';

/** Words that mark a try, or a request that is no give-up: "maybe salt", "tell me if I'm right", "don't tell me yet". */
const stillTrying = /\b(?:because|maybe|perhaps|probably|i (?:think|guess|believe) (?!i\b)|(?:tell|show|give) me (?:if|whether)\b|(?:don['’]?t|do not) (?:tell|show|give) me\b)/iu;

/** The whole message asks to be told and nothing else: "tell me", "just tell me please", "pls just tell me what it is". */
export const bareRequest = /^\W*(?:(?:ok|okay|pls|please|just|can you|could you)\s+)*(?:tell|show|give) me(?:\s+(?:please|pls|already|now|it|the answer|what it is))*\W*$/iu;

/** The request's pattern reads letters of other scripts as punctuation, so any of those means there is more in the message. */
export const onlyAsksToBeTold = (text: string) => bareRequest.test(text.replaceAll(',', ' ')) && !/(?![a-z0-9])[\p{L}\p{N}]/iu.test(text);

const isShort = (text: string) => text.trim().split(/\s+/u).length <= 8;

/** The learner gave the written question up, in words code can read: "just tell me", "I give up", "not sure". Asked only
 * about a message the grader skipped. In doubt it is an attempt: code never records "did not know" for one. */
export function gaveUp(text: string, noAttempt = false): boolean {
	if (saysDontKnow(text)) return true;
	if (text.startsWith(questionnaireAnswerPrefix) || stillTrying.test(text)) return false;
	return asksForAnswer(text) || (isShort(text) && (noAttempt || bareRequest.test(text)));
}

/** Whether an answer to the short tutor is no try. The tutor, the second try and the record all go by this one rule. A guess beside the words is a
 * try: "I don't know, maybe it stops at zero?", or a sentence of their own before "just tell me". "I don't know, I've never read him" is none. */
export function givesUp(text: string): boolean {
	if (saysDontKnow(text) || onlyAsksToBeTold(text)) return true;
	if (text.startsWith(questionnaireAnswerPrefix) || stillTrying.test(text)) return false;
	return saysNoIdea(text) || (isShort(text) && asksForAnswer(text));
}
