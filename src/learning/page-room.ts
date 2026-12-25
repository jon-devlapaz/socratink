import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { lineOnPage } from './page-goals.ts';
import { asksForAnswer } from './mark-reveal.ts';
import { asksOwnQuestion, isNonAnswer, normalized, saysDontKnow } from './skill-map-grader.ts';
import { asksHelp, noAttempt, showsConsentCard, type GuessStep, type StepInput, type StepState } from './step.ts';

type Sent = StepState['submissions'][number];

/** The goal a chat works toward, from the learner's own page: the first message whose reply completed, and the page line
 * stored with it. A goal message that failed or that Cancel stopped was taken back, so it never names the room.
 * Line breaks and control characters become a space: the room, its question, the tutor note and the grader prompt all take
 * the goal from here, so it cannot start a line of its own there and pass for the key. The message itself stays as sent. */
export function goalMessage(state: { submissions: StepState['submissions'] }): { goal: string; line: string } | undefined {
	const first = state.submissions.find(({ outcome }) => outcome === 'completed');
	return first?.text !== undefined && first.goalLine ? { goal: first.text.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim(), line: first.goalLine } : undefined;
}

/** The longest goal, in characters, that a one-room map takes (skill-map.ts drawPageRoom). */
const maxGoalText = 200;
const squeezed = (text: string) => text.replace(/\s+/gu, ' ').trim();

/** The page line to store with this message, if its words are a goal that rests on one. The browser's line counts only when
 * the page in the same request holds it. The words of a stopped or failed message sent again keep that message's line, as
 * its page goes on too; with another page they keep none. Once a reply completed (`begun`) the chat's goal is set. */
export function keptGoalLine({ pageText, goalLine, text, last, begun }: { pageText?: string; goalLine?: string; text: string;
	last?: Sent; begun: boolean }): string | undefined {
	if (begun || text.trim().length > maxGoalText) return undefined;
	if (pageText !== undefined) return goalLine === undefined ? undefined : lineOnPage(pageText, goalLine);
	const lost = last?.outcome === 'aborted' || last?.outcome === 'failed';
	return lost && last.text !== undefined && squeezed(last.text) === squeezed(text) ? last.goalLine : undefined;
}

/** After this many empty-handed messages in a row the next reply brings the explain question, so every learner reaches a room. */
const maxHeld = 3;

/** The whole message says that the learner does not know: "I don't know", "still no idea", or "nothing" and "not much" said
 * the same way. "No" is not one: it can be the right answer to a yes-or-no question. */
function noFooting(text: string): boolean {
	const words = text.replace(/\bstill\b/iu, '');
	return saysDontKnow(words) || saysDontKnow(words.replace(/\b(?:nothing(?: really)?|not (?:much|a lot|really))\b/iu, 'idk'));
}

/** The message ends on a request to be told ("idk, what's the answer?"). */
function asksToBeTold(text: string): boolean {
	return asksForAnswer(text) || /\b(?:what is it|what(?:['’]?s| is) the answer|can you tell me)(?:[\s\p{P}]+(?:please|sorry|honestly|at all|tbh|anymore|this one|here|yet))*[\s\p{P}]*$/iu.test(text);
}

const givesUp = /\b(?:i give up|i(?:['’]?m| am) stuck)\b/iu;

/** The message brings no attempt, and code can tell: a hint request, a steering key, "I don't know", "just tell me", a bare "ok". */
function emptyHanded(input: StepInput): boolean {
	return asksHelp(input) || noAttempt(input) || noFooting(input.text) || isNonAnswer(input.text);
}

/** A stored card press: Hint, I don't know, Try once more, or See it, which is known by the card on the reply before it. */
function cardPress(state: StepState, sent: Sent, before: Sent | undefined): boolean {
	return Boolean(sent.cardHelp || sent.tryOnceMore) || (sent.text?.startsWith(questionnaireAnswerPrefix) === true
		&& showsConsentCard(state.messages.find((message) => message.role === 'assistant' && message.submissionId === before?.id)));
}

/** The chat works toward a goal from the learner's page, and no reply has asked its explain question yet. */
export function beforeExplain(state: StepState): boolean {
	return goalMessage(state) !== undefined && !state.submissions.some(({ step, outcome }) => step?.kind === 'room-ask' && outcome === 'completed');
}

const lostPhrase = new RegExp(String.raw`\b(?:(?:dont|do not|cant|cannot) (?:(?:really|even|quite) )?(?:know|get|understand|remember|think of|(?:have|got) (?:a |any )?(?:guess|idea|clue))`
	+ String.raw`|no (?:idea|clue|guess|way)|not (?:a clue|sure)|(?:have|got) nothing|(?:im|i am) (?:lost|stuck)|give up|idk|dunno|tell me|this is (?:(?:so|too|really) )?(?:hard|confusing|difficult))`
	+ String.raw`(?: (?:(?:any of )?(?:it|this|that)|anything|what (?:it|this|that) (?:is|means)))?\b`, 'gu');
/** Words that say nothing about the subject beside a `lostPhrase`. */
const smallWords = new Set(['i', 'you', 'have', 'really', 'honestly', 'still', 'just', 'man', 'dude', 'bro', 'lol', 'haha', 'sorry', 'no', 'ok', 'okay', 'well', 'um', 'hmm', 'uh',
	'and', 'but', 'so', 'at', 'all', 'tbh', 'please', 'first', 'yet', 'here', 'one', 'now']);
/** A question typed with no question mark: "what does solute mean", "what is a solute". A guess can open on "how" or "when"
 * ("when salt is outside the water leaves"), and on "what is", so only these openings count. */
const bareQuestion = /^(?:(?:wait|sorry|um|hmm|ok|okay|so|but) )*(?:(?:what|why|how|who|where|which) (?:do|does|did|are you|am i|should|can)\b|(?:whats|what is|what are) (?:(?:a|an|the) )?\S+$)/u;

/** The learner was asked for a guess and wrote none: the whole message says in other words that they do not know, hands the
 * question back, or asks one with no question mark. One word about the subject beside it makes it a guess. */
function wroteNoGuess(text: string): boolean {
	if (isNonAnswer(text) || asksToBeTold(text)) return false;
	const words = normalized(text);
	const rest = words.replace(lostPhrase, ' ');
	return rest !== words && rest.split(' ').every((word) => !word || smallWords.has(word)) || !text.trim().endsWith('?') && bareQuestion.test(words) && asksOwnQuestion(`${text}?`);
}

const opener = String.raw`^(?:(?:wait|sorry|um|hmm|ok|okay|so|but|well|no|and|please|just|now|then) )*`;
/** The message asks to be told, taught or shown, to skip or go on, or says that the page is not read. */
const noTry = new RegExp(String.raw`${opener}(?:explain|teach|tell|show|give|help|skip|continue|go (?:on|ahead)|move on|next (?:one|question)|lets (?:just |not )?(?:do|go|move|skip|try|see|start)|(?:can|could|would|will) (?:you|we|i))\b`
	+ String.raw`|\b(?:tell|teach|show|give|help|ask) me\b|\byou (?:to |should |could |can |just |please )*(?:explain|teach|tell|show)\b|\bto me\b|\bsomething else\b|\bwhat(?:s| is) the answer\b`
	+ String.raw`|\b(?:i|id) (?:\w+ )?(?:want|wanna|need|like|rather)\b|(?:^|\bi )(?:\w+ )?(?:havent|have not|didnt|did not|dont|do not|never|cant|cannot) (?:\w+ )?read\b|\b(?:long|much) to read\b`, 'u');
/** Signs that the message may be about the learner or the chat, and not about the subject. */
const maybeNoTry = new RegExp(String.raw`\b(?:i|im|ive|id|me|my|you|your|we|idk|dunno|not sure|no (?:idea|clue|guess))\b|${opener}(?:whats?|who|where|which|why|how|dont|do not|cant|cannot)\b`, 'u');
const hedge = /\b(?:if i had to guess|i (?:think|guess|believe|suppose|bet|would say|would guess)|(?:my|a) (?:best )?guess (?:is|would be))\b/gu;
/** Words that say nothing about the subject in a message that may hold no try. */
const chatWords = new Set([...smallWords, ...`im ive id me my your we us it its this that these those they the a an is are was be been am do does did dont didnt doesnt not cant cannot can could would should wont
	to of in on about for from with if or as what whats who where which why how when then there know get understand remember think guess guessing idea clue sure mean means meant say said told tell ask asked asking
	explain teach show help see read reading page text question answer hint lost stuck idk dunno give up any anything nothing something everything much more very too good yes yeah nope thanks thank go try feel like
	right now again even quite actually hard confusing confused difficult forgot`.split(/\s+/u)]);

/** The words show a try at the subject. In doubt they do not: a card kept by mistake costs one tap, and one dropped by mistake
 * shows the answer to a learner who wrote nothing. A message that may be about the learner needs three words about the subject. */
function showsTry(text: string): boolean {
	const words = normalized(text).replace(hedge, 'maybe');
	if (asksToBeTold(text) || noTry.test(words)) return false;
	const about = words.split(' ').filter((word) => !chatWords.has(word)).length;
	return about >= (maybeNoTry.test(words) ? 3 : 1) || /^(?:yes|yeah|no|nope) (?:it|they|that) (?:is|are|was|do|does|did|can|will)\b/u.test(words);
}

/** The learner wrote words of their own when asked for a guess: three or more, and not a question, a picked choice, or a message
 * that is empty-handed all through ("idk maybe the salt pulls it in" is not). */
function wroteWords(input: StepInput): boolean {
	const { text } = input;
	return (!emptyHanded(input) || !asksHelp(input) && !asksForAnswer(text) && !noFooting(text) && !isNonAnswer(text) && showsTry(text))
		&& !asksOwnQuestion(text) && !text.startsWith(questionnaireAnswerPrefix) && text.trim().split(/\s+/u).length >= 3;
}

const pressed = (input: StepInput) => Boolean(input.cardHelp || input.seeIt || input.tryOnceMore);

/** The teaching a learner is owed once they were asked for a guess: it comes on their guess, or when they say again that
 * they do not know, whatever came in between. A learner who asked for the answer in between was told then. */
function owedTeaching(state: StepState, input: StepInput): GuessStep | undefined {
	if (pressed(input) || !beforeExplain(state)) return undefined;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	const asked = completed.findIndex(({ step }) => step?.kind === 'room-guess');
	if (asked < 0 || completed.slice(asked + 1).some(({ step, text }) => step?.kind === 'room-guess' || asksToBeTold(text ?? ''))) return undefined;
	const none = noFooting(input.text) || wroteNoGuess(input.text);
	return none || wroteWords(input) ? { kind: 'room-guess', move: 'teach', wrote: !none && showsTry(input.text) } : undefined;
}

/** What a learner who does not know gets before the explain question: once in a chat they are asked for a one-line guess, then
 * taught. One who asks to be told, gives up or is stuck is taught at once by the tutor's standing rules. */
export function guessStep(state: StepState, input: StepInput): GuessStep | undefined {
	const teach = owedTeaching(state, input);
	if (teach) return teach;
	const plain = !pressed(input) && noFooting(input.text) && !asksToBeTold(input.text) && !givesUp.test(input.text);
	return plain && beforeExplain(state) && !asksExplain(state, input)
		&& !state.submissions.some(({ step, outcome }) => step?.kind === 'room-guess' && outcome === 'completed') ? { kind: 'room-guess', move: 'ask' } : undefined;
}

/** Whether the reply to this message ends on the goal's explain question: once, on the first attempt after the goal and one
 * more attempt. An empty-handed message is taught first: it neither brings the question nor counts, until `maxHeld` of them
 * in a row. A card press chooses how the last reply goes on, so it neither brings the question nor counts either way.
 * Teaching owed after a guess comes before the question, once. */
export function asksExplain(state: StepState, input: StepInput): boolean {
	if (pressed(input) || !beforeExplain(state) || owedTeaching(state, input)) return false;
	const completed = state.submissions.filter(({ outcome }) => outcome === 'completed');
	let attempts = 0;
	let held = 0;
	for (const [at, sent] of completed.entries()) {
		// The first is the goal.
		if (at === 0 || cardPress(state, sent, completed[at - 1])) continue;
		if (sent.text !== undefined && emptyHanded({ text: sent.text })) held += 1;
		else { attempts += 1; held = 0; }
	}
	return held >= maxHeld || (attempts > 0 && !emptyHanded(input));
}
