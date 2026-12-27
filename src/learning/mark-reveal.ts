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
const hintRequest = /\b(?:hints?|clues?)\b/i;

/** True when a short message of the learner's own says they have nothing to attempt
 * ("I don't know, I have never studied this"). Teaching then is what they need, so it
 * shows without a See it card. Long messages are attempts with a hedge, not a pass. */
export function saysNoIdea(learnerText: string): boolean {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return false;
	return learnerText.trim().split(/\s+/).length <= 15 && noIdea.test(learnerText);
}

/** True when the learner's own words name a hint, however long the message. Credit goes by this: a long request for a hint is one
 * too, and an attempt that holds the word costs at most a "with help". */
export function namesHint(learnerText: string): boolean {
	return hintRequest.test(ownWords(learnerText));
}

/** True when a short message of the learner's own asks for a hint ("Can I get a hint?", the Hint key under a reply).
 * A long message that holds the word is an attempt, so the next question still goes by its answer. */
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

/** The words at the start of a clause that say the learner does not know, about themselves: not a no to the answer. Only these
 * words are set aside; what comes after them still counts. */
const notKnowing = /^(?:(?:(?:sorry|ok|okay|honestly|well|and|but|so|still|please)\s+)*(?:(?:i|i'?m|i am|i'?ve|i have)\s+)?(?:(?:really|just|still|honestly)\s+)*(?:do(?:n'?t| not)|not|never|no|have no)\s+(?:(?:really|even|quite|at all)\s+)?(?:know|get|understand|remember|have (?:a|any) (?:clue|idea)|have(?! to\b)|sure|idea|clue|a clue|studied|learned|learnt|heard|seen)(?:\s+|$))+/i;
/** What they are unsure of is whether they want the answer: "I don't know if you should", "I'm not sure I want it". */
const unsureOfAsking = /^(?:(?:if|whether|that) \S|(?:i|you) (?:should|want|need|would)\b)/i;
/** Everything a clear request may have in front of it. */
const asking = /^(?:(?:please|just|yes|yeah|yep|ok|okay|so|and|then|but|now|actually|well|idk|sorry|honestly|(?:can|could|would|will) (?:you|u)|why don'?t you|why not|i (?:just )?(?:want|need) you to|i(?:'d| would) like you to)\s+)*$/i;
/** Any other sign that the learner holds back, or is not sure. */
const holdsBack = /\b(?:no|nope|nah|not|never|nothing|(?:do|did|wo|would|should)n'?t|without|avoid|stop|wait|hold|hang on|scratch|forget|cancel|nevermind|rather|instead|later|yet|until|unless|let me|try|changed my mind|hints?|clues?|spoil\w*|myself|on my own|(?:figure|work) (?:it|this|that) out|tell me (?:if|whether))\b/i;
/** Words that change nothing about a request beside them. */
const besideRequest = /^(?:(?:please|yes|yeah|yep|ok|okay|so|and|but|well|sorry|honestly|idk|thanks|i give up|i'?m (?:stuck|lost)|i can'?t do (?:it|this))(?:\s+|$))*$/i;

/** Known words that may follow the request in its own clause. */
const afterRequest = /^(?:now|to (?:this|it)|for (?:this|it))\b\s*/i;
const givesReason = /^(?:because|since)\s+/i;

/** What may be left of "I don't know ..." beside it: the answer itself, or how to do it. "Which step I got wrong" is another thing to tell. */
const notKnown = /^(?:(?:the (?:full )?answer|this|that|it|any(?:thing| of (?:this|it))|(?:how|where|what) to (?:do|start|begin|answer|solve)(?: (?:this|that|it))?)(?: at all)?)?$/i;

/** Words that limit what is asked, or hang it on something: "using only the first letter", "if I'm wrong", "am I right". */
const depends = /\b(?:if|whether|when|once|after|before|only|am i|is (?:it|this|that|my)|right|correct|the (?:full )?answer (?:is|was|choices|options|format))\b/i;

/** The question that opens a chat: "Why is the sky blue? Just tell me the answer" asks for that answer (#133). */
const openingTask = /^\s*(?:why|what|how|when|where|who|which)\b(?! about\b)[^.,:;!?()\n—]*\?/i;

/** What the learner's words say about being shown the answer. `yes`: the whole message is a clear request, made only of words
 * listed above. Any other word, before or after the request, may narrow it ("just the first letter"), delay it or take it back, and
 * no list holds every way to say that (Astra's reads of PRs 705 and 718). Only a chat's first message (`opensChat`) may put its question
 * before a request that names the answer. Later, a question beside the request may be about the answer held back: "What rhymes with it?".
 * `unsure`: a request with anything else beside it, any no, or a wish for only a hint. `unsaid`: neither. */
function saidAboutAnswer(learnerText: string, opensChat: boolean): 'yes' | 'unsure' | 'unsaid' {
	const said = ownWords(learnerText).replace(/[’‘]/gu, "'");
	const task = opensChat && /\banswer$/i.test(answerRequest.exec(said)?.[0] ?? '') ? openingTask.exec(said)?.[0] ?? '' : '';
	const clauses = said.slice(holdsBack.test(task) || depends.test(task) ? 0 : task.length).split(/[.,:;!?()\n]|\s[-–—]\s|—/u)
		.map((clause) => clause.trim().replace(/\s+/gu, ' ').replace(/ please$/iu, '')).filter(Boolean)
		.map((clause) => {
			const rest = clause.replace(notKnowing, '');
			return { unknowing: rest !== clause, rest: rest === clause ? rest : rest.replace(/(?:^|\s)yet$/iu, '') };
		});
	const requests = clauses.map(({ rest }) => answerRequest.exec(rest));
	if (requests.every((request) => !request)) {
		return clauses.some(({ unknowing, rest }) => (unknowing && unsureOfAsking.test(rest)) || holdsBack.test(rest)) ? 'unsure' : 'unsaid';
	}
	return clauses.every(({ unknowing, rest }, index) => {
		const request = requests[index];
		if (request) return asking.test(rest.slice(0, request.index))
			&& besideRequest.test(rest.slice(request.index + request[0].length).trim().replace(afterRequest, '').replace(givesReason, ''));
		return (unknowing && notKnown.test(rest)) || besideRequest.test(rest);
	}) ? 'yes' : 'unsure';
}

/** Whether the answer may show without a See it card. When the learner's words leave it unsure, Socratink asks first (Jon,
 * 2026-12-26), whatever the tutor marked: one more press is cheaper than an answer they did not want. A tutor's `requested`
 * mark counts only when the words say nothing either way. Which written question comes next still goes by `asksForAnswer`. */
export const allowsAnswer = (learnerText: string, opensChat = false): boolean => saidAboutAnswer(learnerText, opensChat) === 'yes';
export const refusesAnswer = (learnerText: string, opensChat = false): boolean => saidAboutAnswer(learnerText, opensChat) === 'unsure';

function ownWords(learnerText: string): string {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return '';
	return learnerText.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '')
		.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n');
}
