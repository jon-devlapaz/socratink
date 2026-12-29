import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { asksForAnswer } from './mark-reveal.ts';
import { saysDontKnow } from './skill-map-grader.ts';

/** Words that mark a try, or a request that is no give-up: "maybe salt", "tell me if I'm right", "don't tell me yet". */
const stillTrying = /\b(?:because|maybe|perhaps|probably|i (?:think|guess|believe) (?!i\b)|(?:tell|show|give) me (?:if|whether)\b|(?:don['’]?t|do not) (?:tell|show|give) me\b)/iu;

/** The whole message asks to be told and nothing else: "tell me", "just tell me please", "pls just tell me what it is". */
export const bareRequest = /^\W*(?:(?:ok|okay|pls|please|just|can you|could you)\s+)*(?:tell|show|give) me(?:\s+(?:please|pls|already|now|it|the answer|what it is))*\W*$/iu;

/** The request's pattern reads letters of other scripts as punctuation, so any of those means there is more in the message. */
export const onlyAsksToBeTold = (text: string) => bareRequest.test(text.replaceAll(',', ' ')) && !/(?![a-z0-9])[\p{L}\p{N}]/iu.test(text);

/** The learner gave the written question up, in words code can read: "just tell me", "I give up", "not sure". Asked only
 * about a message the grader skipped. In doubt it is an attempt: code never records "did not know" for one. */
export function gaveUp(text: string, noAttempt = false): boolean {
	if (saysDontKnow(text)) return true;
	if (text.startsWith(questionnaireAnswerPrefix) || stillTrying.test(text)) return false;
	return asksForAnswer(text) || (text.trim().split(/\s+/u).length <= 8 && (noAttempt || bareRequest.test(text)));
}

const asksInFull = /^(?:(?:please|just|can you|could you) )*(?:tell|show|give) me the full answer(?: please| now)*$/iu;
/** "I've never read him", "sorry": beside a give-up, no answer to anything. */
const noTry = /^(?:(?:i['’]?ve|i have) never (?:really )?(?:studied|learned|learnt|heard|seen|read|done|tried|used)(?: [\w'’-]+){0,4}|sorry|honestly|please|thanks)$/iu;

/** Whether an answer to the short tutor is nothing but a give-up, so that no grade can make it a try. The tutor, the second try and the record all go
 * by this one rule. Every part of the message has to say so: with any other words in it, "I don't know, is it zero?", the grader decides,
 * and when the grader finds no answer in it, as in "I don't know what that means", the question stays open. */
export function givesUp(text: string): boolean {
	const parts = text.split(/[,.;:!?\n]+|\b(?:and|but|because|since|as)\b/iu).map((part) => part.trim()).filter(Boolean);
	const says = (part: string) => saysDontKnow(part) || onlyAsksToBeTold(part) || asksInFull.test(part);
	return parts.some(says) && parts.every((part) => says(part) || noTry.test(part));
}
