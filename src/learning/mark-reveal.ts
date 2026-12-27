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

/** True when the learner's own words name a hint, however long the message. Only credit goes by this, where a wrong
 * yes costs a "with help". What a room does with a message goes by `asksForHint`, where a wrong yes loses a real answer. */
export function namesHint(learnerText: string): boolean {
	return /\b(?:hints?|clues?|nudges?)\b/i.test(ownWords(learnerText));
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
const asking = /^(?:(?:please|just|ok|okay|so|and|then|but|now|actually|well|idk|sorry|honestly|(?:can|could|would|will) (?:you|u)|why don'?t you|why not|i (?:just )?(?:want|need) you to|i(?:'d| would) like you to)\s+)*$/i;
/** Any other sign that the learner holds back, or is not sure. */
const holdsBack = /\b(?:no|nope|nah|not|never|nothing|(?:do|did|wo|would|should)n'?t|without|avoid|stop|wait|hold|hang on|scratch|forget|cancel|nevermind|rather|instead|later|yet|until|unless|let me|try|changed my mind|hints?|clues?|spoil\w*|myself|on my own|(?:figure|work) (?:it|this|that) out|tell me (?:if|whether))\b/i;
/** A request that hangs on something, or asks about their own answer: "if I'm wrong", "am I right". */
const depends = /\b(?:if|whether|when|once|after|before|only|am i|is (?:it|this|that|my)|right|correct|the (?:full )?answer (?:is|was|choices|options|format))\b/i;
/** Known words that change nothing about a request beside them. "Just tell me" does not name what to tell, so it is clear only with nothing else beside it. */
const besideRequest = /^(?:(?:please|ok|okay|so|and|but|well|sorry|honestly|idk|thanks|i give up|i'?m (?:stuck|lost)|i can'?t do (?:it|this))(?:\s+|$))*$/i;

/** What may be left of "I don't know ..." beside it: the answer itself, or how to do it. "Which step I got wrong" is another thing to tell. */
const notKnown = /^(?:(?:the (?:full )?answer|this|that|it|any(?:thing| of (?:this|it))|(?:how|where|what) to (?:do|start|begin|answer|solve)(?: (?:this|that|it))?)(?: at all)?)?$/i;

/** A first reading of the learner's words. `yes`: a clear request, and nothing beside it that holds back.
 * `unsure`: any no, any wish for only a hint, or a request code cannot read as clear. `unsaid`: neither. */
function readRequest(learnerText: string): 'yes' | 'unsure' | 'unsaid' {
	const clauses = ownWords(learnerText).replace(/[’‘]/gu, "'").split(/[.,:;!?()\n]|\s[-–—]\s|—/u)
		.map((clause) => clause.trim().replace(/\s+/gu, ' ').replace(/ please$/iu, '')).filter(Boolean)
		.map((clause) => {
			const rest = clause.replace(notKnowing, '');
			return { unknowing: rest !== clause, rest: rest === clause ? rest : rest.replace(/(?:^|\s)yet$/iu, '') };
		});
	const requests = clauses.map(({ rest }) => answerRequest.exec(rest));
	if (clauses.some(({ unknowing, rest }, index) => {
		const request = requests[index];
		if (unknowing && unsureOfAsking.test(rest)) return true;
		return request ? !asking.test(rest.slice(0, request.index)) || holdsBack.test(rest.slice(request.index)) : holdsBack.test(rest);
	})) return 'unsure';
	const asked = requests.filter((request) => request !== null);
	if (!asked.length) return 'unsaid';
	if (clauses.some(({ rest }) => depends.test(rest))) return 'unsure';
	const named = asked.some((request) => /\banswer$/iu.test(request[0]));
	return named || clauses.every(({ unknowing, rest }, index) => requests[index] || (unknowing && notKnown.test(rest)) || besideRequest.test(rest)) ? 'yes' : 'unsure';
}

/** Known words that may follow the request in its own clause: "to this", "now", "because I'm stuck". */
const afterRequest = /^(?:(?:now|to (?:this|it)|for (?:this|it))\b\s*)?(?:(?:because|since)\s+)?/i;
/** Known words that hold back, or ask for a verdict, once the request is made: "but I'm not sure yet", "just tell me: ok". */
const wavers = /\b(?:but|well|sure|yet|ok|okay)\b/i;

/** Whether a message that reads as a request holds nothing else. Any word outside these lists may narrow it ("just the first
 * letter"), delay it or take it back, and no list holds every way to say that (Astra's reads of PRs 705 and 718). A question beside
 * the request counts as such words, in a chat's first message too (Jon, 2026-12-27), and so do quoted lines and pasted code. */
function asksForNothingElse(learnerText: string): boolean {
	if (ownWords(learnerText) !== learnerText) return false;
	const clauses = learnerText.replace(/[’‘]/gu, "'").replace(/[\s.!…()]*\?/gu, ' ?\n').split(/[.,:;!()\n]|\s[-–—]\s|—|…/u)
		.map((clause) => clause.trim().replace(/\s+/gu, ' ')).filter((clause) => clause && clause !== '?')
		.map((clause) => {
			const words = clause.replace(/ ?\?$/u, '').replace(/ please$/iu, '');
			const rest = words.replace(notKnowing, '');
			return { words, rest, question: clause.endsWith('?'), unknowing: rest !== words, request: answerRequest.exec(rest) };
		});
	const first = clauses.findIndex(({ request }) => request);
	return clauses.every(({ words, rest, question, unknowing, request }, index) => {
		if (request) {
			const before = rest.slice(0, request.index);
			const after = rest.slice(request.index + request[0].length).trim();
			// "I'm not sure I'd like you to tell me the answer": the asking is what they are not sure of.
			return asking.test(before) && !(unknowing && /\bi\b/iu.test(before)) && !wavers.test(after) && besideRequest.test(after.replace(afterRequest, ''));
		}
		if (question || (index > first && wavers.test(words))) return false;
		return besideRequest.test(rest) || (unknowing && notKnown.test(rest.replace(/(?:^|\s)yet$/iu, '')));
	});
}

/** What the learner's words say about being shown the answer. The answer shows only when both readings call it a clear request, so
 * the second one can only add a card, never take one away (Astra's second read of PR 728). */
function saidAboutAnswer(learnerText: string): 'yes' | 'unsure' | 'unsaid' {
	const said = readRequest(learnerText);
	return said === 'yes' && !asksForNothingElse(learnerText) ? 'unsure' : said;
}

/** Whether the answer may show without a See it card. When the learner's words leave it unsure, Socratink asks first (Jon,
 * 2026-12-26), whatever the tutor marked: one more press is cheaper than an answer they did not want. A tutor's `requested`
 * mark counts only when the words say nothing either way. Which written question comes next still goes by `asksForAnswer`. */
export const allowsAnswer = (learnerText: string): boolean => saidAboutAnswer(learnerText) === 'yes';
export const refusesAnswer = (learnerText: string): boolean => saidAboutAnswer(learnerText) === 'unsure';

const namesAnswer = /\b(?:answers?|solutions?|spoil\w*|(?:tell|show|give)\s+me(?!\s+(?:an?|another|one|the)\s+(?:\w+\s+)?(?:hint|clue))|(?:tell|show|give)\s+(?:it|that|this)\s+away|say\s+it)\b/i;
/** True when an answer to this message would wait behind the See it card, and the message is about the answer ("Please don't show me
 * the answer", "Show me the answer because my exam is today"). The reply then shows only once it has ended, because the tutor may
 * write the answer first and mark it after, and an answer read that way would pass for the learner's own. "Give me a hint" is left
 * out, so its hint shows as soon as it is marked. If the tutor then writes the answer too and marks it last, that still shows first,
 * as it did before this hold. */
export const holdsBackAnswer = (learnerText: string): boolean => refusesAnswer(learnerText) && namesAnswer.test(ownWords(learnerText));

function ownWords(learnerText: string): string {
	if (learnerText.startsWith(questionnaireAnswerPrefix) || learnerText.startsWith(steeringPrefix)) return '';
	return learnerText.replace(/^(```|~~~)[^\n]*\n[\s\S]*?(?:^\1[^\n]*$|(?![\s\S]))/gm, '')
		.split('\n').filter((line) => !line.trimStart().startsWith('>')).join('\n');
}
