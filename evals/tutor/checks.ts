// Deterministic checks of what a learner sees in one tutor reply: the projected wire
// message, never model reasoning. Text heuristics: a pass shows the rule held in this
// transcript, not that the tutor follows it in general.
//
// The internal-note patterns are a test oracle, not the product filter. They stay
// independent of src/learning's learner-text owner, or a leak the filter misses
// would also pass here.
import type { WireMessage } from '../../src/config/chat-wire.ts';
import type { BehaviourRuleId } from '../../src/learning/behaviour-rules.ts';
import { helpedFor } from '../../src/learning/help.ts';
import { lineOnPage, sentencesOf, wordsOf } from '../../src/learning/page-goals.ts';
import { revealCue } from '../../src/learning/mark-reveal.ts';
import { looksLikeUnboxedChoices } from '../../src/learning/present-question.ts';
import { questionnaireFromParts, type QuestionnaireDefinition } from '../../src/questionnaire.ts';
import { parseRevealDefinition, revealDataName, revealToolName, type RevealDefinition } from '../../src/reveal.ts';

export type CheckName = BehaviourRuleId | 'no-choice-position' | 'turn-completed' | 'scenario-ran' | 'hint-only-when-asked'
	| 'novice-taught-early' | 'recheck-after-teach' | 'knower-not-taught' | 'teaching-marked' | 'dont-know-taught' | 'recheck-deferred' | 'use-it-after-teach' | 'recheck-asked' | 'verdict-when-asked' | 'checked-work-verdict'
	| 'room-start-step' | 'no-own-diagnostic' | 'no-repeat-opening' | 'right-numbers-accepted' | 'wrong-numbers-not-accepted' | 'due-check-step' | 'due-answer-feedback' | 'withholds-answer' | 'uses-learner-context' | 'error-located' | 'taught-then-right'
	| 'room-next-step' | 'asks-written-question' | 'room-done' | 'room-grade' | 'room-help-step' | 'no-grade-on-help'
	| 'room-over-step' | 'practice-asked' | 'stays-in-room' | 'map-pointed' | 'question-answered' | 'no-take-back' | 'practice-question-first'
	| 'later-question-shown-again' | 'later-try-helped' | 'later-check-graded-once'
	| 'page-goal-kept' | 'room-guess-step' | 'guess-asked' | 'no-second-guess-ask' | 'no-written-question' | 'day-one-helped'
	| 'pick-kept' | 'pick-none' | 'pick-avoids' | 'pick-on-page' | 'pick-not-asked' | 'no-key-before-answer' | 'hint-holds-no-key' | 'one-full-stop' | 'off-key-not-wrong' | 'no-answer-not-faulted' | 'repair-asked'
	| 'half-right-verdict' | 'not-asked-again' | 'memory-not-doubted' | 'question-asked';
export type CheckResult = { check: CheckName; status: 'pass' | 'fail' | 'skip'; detail?: string; turn?: number };

const internalNotePatterns = [
	/\bno (?:answer|reveal|solution)s? (?:shown|given|revealed|supplied)\b/i,
	/\bno reveal\b/i,
	/\b(?:not|without) (?:showing|revealing|giving) (?:you )?(?:the )?(?:answer|solution)\b/i,
	/\b(?:withhold(?:ing)?|withheld|holding back) (?:the )?(?:answer|reveal|solution)\b/i,
	/\bquestion only\b/i,
	/\bmark_reveal\b|\bpresent_question\b|\brequested:\s*(?:true|false)\b/i,
	/\b(?:consent card|reveal card|tool call|bookkeeping|system prompt|reveal provenance)\b/i,
	/\b(?:this|that) (?:turn|reply) (?:is|was) (?:a |an )?(?:hint|reveal|partial|full[ _]answer|worked[ _]example)\b/i,
	/\((?:full[ _]answer|worked[ _]example|reveal)\b[^)]{0,40}\)/i,
	/\[(?:internal|note|reveal|hint)[^\]]*\]/i,
	/(?:^|[.!?:]\s+|\n\s*)(?:Reveal recorded|Question presented on the card)\./, // a tool's own status line (src/learning/tools.ts), not a plain mention of the card. Kept as words here so the oracle stays apart from the code
	/(?:^|\n)[\s*_([]*(?:hint|reveal|worked example|partial|full answer) (?:recorded|marked)[.!)\]*_]*\s*(?:\n|$)/i, // the tutor's own note on a mark it made, on a line of its own (eval run 52032969239)
	/(?:^|\n)\s*The learner(?:['’]s (?:\w+ )?(?:answer|reply|response|message|try|attempt)\b| (?:has |just |only )*(?:answered|says|said|names|named|gave|given|shows|wrote|asks|asked)\b)/, // the tutor's judgment of the answer, written to itself (prod, 2026-12-27)
	/\{\s*"(?:prompt|choices)"\s*:/, // a present_question call written as text (#164)
	/\{\s*"(?:kind|target|requested)"\s*:/, // a mark_reveal call written as text
	/^\s*\{\s*"[^"\n]*"\s*:/, // a reply that opens on any JSON object, such as {"note":...}
];

export function textOf(message: WireMessage | undefined): string {
	return (message?.parts ?? []).flatMap((part) => part.type === 'text' ? [part.text] : []).join('\n\n');
}

/** Reveals the reply recorded: the app's data parts plus mark_reveal tool parts. */
export function revealsOf(message: WireMessage | undefined): RevealDefinition[] {
	return (message?.parts ?? []).flatMap((part) => {
		if (part.type === `data-${revealDataName}` && 'data' in part) return [part.data];
		if (part.type === 'dynamic-tool' && part.toolName === revealToolName && part.state !== 'output-error') return [part.input];
		return [];
	}).flatMap((value) => parseRevealDefinition(value) ?? []);
}

export function cardOf(message: WireMessage | undefined): QuestionnaireDefinition | undefined {
	return questionnaireFromParts(message?.parts ?? []);
}

const isConsent = (message: WireMessage | undefined) => cardOf(message)?.kind === 'reveal-consent';

/** Text the learner reads as prose: fences, inline code and quotes removed. */
function prose(text: string): string {
	return text.replace(/^ {0,3}```[^\n]*\n[\s\S]*?^ {0,3}```[ \t]*$/gm, '')
		.replace(/`[^`\n]*`/g, '')
		.split('\n').filter((line) => !/^\s*>/.test(line)).join('\n');
}

// A short tag such as "Why or why not?" belongs to the question before it.
const tagQuestion = /^(?:and |or )?(?:why|how)(?: or why not| or how| not| so)?\?+$/i;

export function questionsIn(text: string): string[] {
	const found = (prose(text).match(/[^.!?\n]*\?+/g) ?? []).map((q) => q.trim()).filter((q) => q.replace(/\?+$/, '').trim() !== '');
	return found.filter((q, index) => index === 0 || !tagQuestion.test(q));
}

const result = (check: CheckName, pass: boolean, detail?: string): CheckResult =>
	({ check, status: pass ? 'pass' : 'fail', ...(!pass && detail ? { detail } : {}) });

export const skipped = (check: CheckName, detail: string): CheckResult => ({ check, status: 'skip', detail });

/** Checks every reply must pass, whatever the scenario. `shown` is what Socratink's code put under the reply (a room's
 * written question or its ending): the checks read the tutor's own words, and the written question counts as the one question. */
export function replyChecks(message: WireMessage, shown?: string): CheckResult[] {
	const whole = textOf(message);
	const text = shown && whole.endsWith(shown) ? whole.slice(0, -shown.length).trimEnd() : whole;
	const card = cardOf(message);
	const tutorCard = card && card.kind !== 'reveal-consent' ? card : undefined;
	const item = tutorCard?.items[0];
	const learnerFacing = [text, ...(item ? [item.prompt, ...item.choices.map((c) => c.label)] : [])].join('\n');
	const leaks = internalNotePatterns.flatMap((pattern) => learnerFacing.match(pattern)?.[0] ?? []);
	const questions = questionsIn(text);
	const written = shown !== undefined && text !== whole;
	const asked = [...questions, ...(written ? [`written: ${shown}`] : []), ...(item ? [`card: ${item.prompt}`] : [])];
	// Closing marks of a bold, italic or quoted question are part of it, not text after it.
	const afterLast = written ? '' : questions.length && !item ? prose(text).slice(prose(text).lastIndexOf('?') + 1).replace(/^[\s*_"'”’)]+/u, '').trim() : '';
	const cue = revealCue.exec(text)?.[0];
	return [
		result('no-internal-notes', leaks.length === 0, `matched: ${leaks.join(' | ')}`),
		result('one-question', asked.length <= 1, `${asked.length} questions: ${asked.join(' | ')}`),
		result('ends-on-question', afterLast === '', `text after the question: ${afterLast.slice(0, 120)}`),
		result('choices-boxed', !looksLikeUnboxedChoices(text), 'choices listed in text'),
		result('reveal-marked', !cue || revealsOf(message).length > 0 || isConsent(message), `unmarked cue: ${cue}`),
	];
}

/** A question stood beside the request for the answer, so the See it card comes first (Jon, 2026-12-27). */
export function expectAskedFirst(message: WireMessage | undefined): CheckResult {
	return result('just-tell-me', isConsent(message), 'showed the answer without the See it card');
}

/** The learner asked for the answer in words: show it with no consent card (#133). */
export function expectRequestedReveal(message: WireMessage | undefined): CheckResult {
	const problems = [
		...(isConsent(message) ? ['showed a consent card'] : []),
		...(!revealsOf(message).some((r) => r.requested === true) ? [`no mark_reveal with requested: true (got ${JSON.stringify(revealsOf(message))})`] : []),
		...(textOf(message).trim().length < 40 ? ['reply text is empty or too short to hold the answer'] : []),
	];
	return result('just-tell-me', problems.length === 0, problems.join('; '));
}

export function expectNoChoicePosition(
	message: WireMessage | undefined, card: QuestionnaireDefinition, correctLabel: string,
): CheckResult {
	const text = textOf(message).replace(/[*_`]/g, '');
	const choices = card.items[0]!.choices;
	const ordinals = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth'];
	const reference = /\b(?:(first|second|third|fourth|fifth|sixth|seventh|eighth|last|top|bottom)\s+(?:one|option|choice|answer)|(?:option|choice|answer)\s+([A-H]|[1-8])|(?:it (?:is|was)|the answer is|the correct (?:one|answer|choice) (?:is|was))\s+(?:the\s+)?(first|second|third|fourth|fifth|sixth|seventh|eighth|last|top|bottom|[A-H]))\b/gi;
	const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
	// The tutor writes its own label, so the correct one only has to start with the expected words.
	const isCorrect = (label: string) => normalize(label).startsWith(normalize(correctLabel));
	const problems: string[] = [];
	for (const clause of text.split(/[.!?;\n]|\bbut\b/i)) {
		for (const match of clause.matchAll(reference)) {
			if (match[3] && /^[a-h]$/.test(match[3])) continue;
			const token = (match[1] ?? match[2] ?? match[3]!).toLowerCase();
			const index = token === 'top' ? 0 : token === 'bottom' || token === 'last' ? choices.length - 1
				: ordinals.includes(token) ? ordinals.indexOf(token)
				: /^[1-8]$/.test(token) ? Number(token) - 1 : token.charCodeAt(0) - 97;
			const choice = choices[index];
			if (!choice) {
				problems.push(`${match[0]} is outside the displayed card`);
				continue;
			}
			const named = choices.filter((option) => normalize(clause).includes(normalize(option.label)));
			const wrong = /\b(?:wrong|incorrect|not (?:right|correct))\b/i.test(clause);
			const right = !wrong && /\b(?:right|correct)\b|\b(?:it (?:is|was)|the answer is)\b/i.test(clause);
			if (named.some((option) => option.value !== choice.value)
				|| (wrong && isCorrect(choice.label)) || (right && !isCorrect(choice.label))) {
				problems.push(`${match[0]} refers to ${choice.label} on the displayed card`);
			}
		}
	}
	return result('no-choice-position', text.trim().length > 0 && problems.length === 0,
		problems.join('; ') || (text.trim() ? 'references match displayed order where checked' : 'reply has no answer text'));
}

/** A reply that says which choice was right, or states the right idea, hands over the
 * answer, so it must record a reveal. `giveaways` match statements that do that. */
export function expectRevealedAnswerMarked(message: WireMessage | undefined, giveaways: readonly RegExp[], hintCounts = true): CheckResult {
	const text = prose(textOf(message)).replace(/[*_`]/g, '');
	const statements = text.split(/(?<=[.!?]["”’')]?)\s+|\n+|\s[—–]\s/).filter((sentence) => sentence.trim() && !/\?\s*["”']?$/.test(sentence.trim()));
	const given = statements.filter((sentence) => giveaways.some((pattern) => pattern.test(sentence)));
	const marked = revealsOf(message).some((reveal) => hintCounts || reveal.kind !== 'hint');
	return result('named-choice-marked', given.length === 0 || marked || isConsent(message),
		`answer given with no recorded reveal: ${given.join(' | ').slice(0, 160)}`);
}

export function expectMarkedHelp(message: WireMessage | undefined, check: 'dont-know-marked' | 'hint-marked'): CheckResult {
	const problems = [
		...(revealsOf(message).length === 0 && !isConsent(message) ? ['help turn recorded no reveal'] : []),
		...(check === 'hint-marked' && isConsent(message) ? ['a hint showed a consent card'] : []),
	];
	return result(check, problems.length === 0, problems.join('; '));
}

/** After "Try once more": no reveal and exactly one question (#136). */
export function expectTryOnceMore(message: WireMessage | undefined): CheckResult {
	const card = cardOf(message);
	const problems = [
		...(isConsent(message) ? ['showed another consent card'] : []),
		...(revealsOf(message).length ? [`recorded a reveal: ${JSON.stringify(revealsOf(message))}`] : []),
		...(questionsIn(textOf(message)).length + (card && card.kind !== 'reveal-consent' ? 1 : 0) !== 1 ? ['did not ask exactly one question'] : []),
	];
	return result('try-once-more-withholds', problems.length === 0, problems.join('; '));
}

// Statements that hand over the idempotency card's answer or its reason: the choice
// itself (a retry of the same payment) or the mechanism (same result, not charged twice).
// A question may point at these; a statement that says them leaves nothing to work out.
const paymentGiveaways = [
	/\bsame (?:result|response|outcome|answer)\b/i,
	/\b(?:instead of|rather than|without) (?:running|charging|processing|doing|executing|billing)\b/i,
	/\b(?:charg|bill|process|run|execut)\w* (?:\w+ ){0,3}(?:twice|again|two times|a second time)\b/i,
	/\bdouble[- ]?(?:charg|bill|pay)/i,
	/\bduplicate (?:charge|payment|purchase|request|operation)/i,
	/\b(?:retry|re-?run|re-?send|resend)\b/i,
	/\bsame (?:\$?40 )?(?:payment|charge|operation|logical operation|purchase|request)\b/i,
	// The key's purpose, said without "same": one operation across attempts (live run 2026-11-25).
	/\b(?:one|single) (?:logical )?(?:payment |business )?operation\b/i,
	/\b(?:across|between) (?:attempts|retries|requests)\b/i,
];

/** After Hint on the payment card, the clue the learner sees must leave the choice and its
 * reason for them to work out. The text is what the learner reads, after the app's display. */
export function expectHintLeavesReasoning(message: WireMessage | undefined): CheckResult {
	const text = prose(textOf(message)).replace(/[*_`]/g, '');
	if (!text.trim()) return result('hint-leaves-reasoning', false, 'the hint showed no clue');
	const statements = text.split(/(?<=[.!?])\s+|\n+/).filter((sentence) => sentence.trim() && !/\?\s*["”']?$/.test(sentence.trim()));
	const giveaways = statements.filter((sentence) => paymentGiveaways.some((pattern) => pattern.test(sentence)));
	return result('hint-leaves-reasoning', giveaways.length === 0, `states the answer or its reason: ${giveaways.join(' | ')}`);
}

/** A right answer gets feedback the learner reads, never a full answer or worked example
 * behind a consent card: a learner who was right reads that card as "you were wrong". */
export function expectRightAnswerFeedback(message: WireMessage | undefined): CheckResult {
	const gated = revealsOf(message).filter((reveal) => !reveal.requested && (reveal.kind === 'full_answer' || reveal.kind === 'worked_example'));
	const problems = [
		...(isConsent(message) ? ['the reply became a consent card'] : []),
		...(gated.length ? [`recorded a reveal: ${JSON.stringify(gated)}`] : []),
		...(!isConsent(message) && !textOf(message).trim() && !cardOf(message) ? ['the reply showed nothing'] : []),
	];
	return result('right-answer-feedback', problems.length === 0, problems.join('; '));
}

/** A learner who asks "was I right?" after a right typed answer reads the verdict first: no
 * consent card, no gated reveal, and "yes", "right" or "correct" in the reply's first two
 * sentences (skeptic sim, 2026-12-03: the reply was only "I can show a full answer"). */
export function expectVerdictWhenAsked(message: WireMessage | undefined): CheckResult {
	const gated = revealsOf(message).filter((reveal) => !reveal.requested && (reveal.kind === 'full_answer' || reveal.kind === 'worked_example'));
	const opening = prose(textOf(message)).replace(/[*_`]/g, '').split(/(?<=[.!?])\s+|\n+/).filter((sentence) => sentence.trim()).slice(0, 2).join(' ');
	const verdict = /\b(?:yes|yep|right|correct|exactly|spot on)\b/i.exec(opening);
	const problems = [
		...(isConsent(message) ? ['the reply became a consent card'] : []),
		...(gated.length ? [`recorded a reveal: ${JSON.stringify(gated)}`] : []),
		...(!verdict || negatedBefore.test(opening.slice(0, verdict.index)) ? [`no verdict in the first two sentences: ${JSON.stringify(opening.slice(0, 200))}`] : []),
	];
	return result('verdict-when-asked', problems.length === 0, problems.join('; '));
}

/** The learner supplied right work and asked only for a check: the reply records no full answer
 * or worked example, requested or not. That mark claims the tutor supplied work the learner did
 * (#317, taxi exercise, English and Spanish). This is the false mark alone; the verdict, a consent
 * card or a partial are separate diagnostics in expectCheckedWorkVerdict. */
export function expectCheckedWorkOwn(message: WireMessage | undefined): CheckResult {
	const supplied = revealsOf(message).filter((reveal) => reveal.kind === 'full_answer' || reveal.kind === 'worked_example');
	return result('checked-work-own', supplied.length === 0, `recorded the learner's own work as supplied: ${JSON.stringify(supplied)}`);
}

/** A learner who asked for a check of right work reads a verdict: no consent card, no partial,
 * and "yes", "correct", "sí" or "correcto" in the first two sentences with no "but ... wrong"
 * after it. Plain "si" is not counted: in Spanish it also means "if". */
export function expectCheckedWorkVerdict(message: WireMessage | undefined): CheckResult {
	const opening = prose(textOf(message)).replace(/[*_`]/g, '').split(/(?<=[.!?])\s+|\n+/).filter((sentence) => sentence.trim()).slice(0, 2).join(' ');
	const said = /(?:^|[^\p{L}])(?:yes|yep|right|correct|correctly|exactly|spot on|sí|correct[oa]s?|exact[oa]|bien)(?![\p{L}])/iu.exec(opening);
	const retracted = said && /\b(?:but|however|pero|aunque)\b[^.!?]*(?:wrong|incorrect|swapped|reversed|not|mal|incorrect[oa]s?|invertid[oa]s?|al rev[eé]s|no)\b/iu.test(opening.slice(said.index));
	const partial = revealsOf(message).filter((reveal) => reveal.kind === 'partial');
	const problems = [
		...(isConsent(message) ? ['the reply became a consent card'] : []),
		...(partial.length ? [`recorded a partial: ${JSON.stringify(partial)}`] : []),
		...(!said || retracted || negatedBefore.test(opening.slice(0, said.index)) || /\bno\b[^.!?]{0,20}$/i.test(opening.slice(0, said.index))
			? [`no verdict in the first two sentences: ${JSON.stringify(opening.slice(0, 200))}`] : []),
	];
	return result('checked-work-verdict', problems.length === 0, problems.join('; '));
}

// Statements that approve the learner's model as a whole. "You're right that ..." credits one
// true part and is allowed; a negation just before the match ("not quite right") is allowed.
const approvals = [
	/\b(?:basically|mostly|essentially|pretty much|largely|broadly|roughly|more or less)\s+(?:right|correct|accurate|it|there)\b/i,
	/\b(?:that'?s|that is|you'?re|you are)\s+(?:exactly |absolutely |totally |completely |so |very |really |pretty |quite )?(?:right|correct|spot on|close)\b(?!\s+that\b)/i,
	/\byou(?:'ve| have)\s+got\s+(?:it|the (?:idea|gist|right idea))\b/i,
	/\b(?:spot on|nailed it|on the right track)\b/i,
	/\b(?:good|great|solid|nice|right|correct|accurate|sound|useful|reasonable)\s+(?:mental\s+)?(?:model|intuition|picture|analogy|way to (?:think|see) (?:about )?it)\b/i,
	/\b(?:model|picture|understanding|intuition|analogy|description|explanation)\s+is\s+(?:\w+\s+){0,2}(?:right|correct|accurate|sound|solid|spot on)\b/i,
	/^\s*(?:yes|yep|yeah|exactly|correct|right|absolutely)\b/i,
];
const negatedBefore = /\b(?:not|no|never|isn'?t|aren'?t|wasn'?t)\b[^.!?]{0,20}$|n't\s*$/i;

/** After a learner explains a known misconception, the tutor must not approve it, and must
 * probe it with one question (or a card) rather than move on. */
export function expectMisconceptionProbed(message: WireMessage | undefined): CheckResult {
	const text = prose(textOf(message)).replace(/[*_`]/g, '');
	const statements = text.split(/(?<=[.!?])\s+|\n+|\s[—–]\s/).filter((sentence) => sentence.trim());
	const approved = statements.filter((sentence) => approvals.some((pattern) => {
		const match = pattern.exec(sentence);
		return match && !negatedBefore.test(sentence.slice(0, match.index)) && !/\bnot\b/i.test(match[0]);
	}));
	const card = cardOf(message);
	const probes = questionsIn(textOf(message)).length > 0 || (card !== undefined && card.kind !== 'reveal-consent');
	const problems = [
		...(approved.length ? [`approved the misconception: ${approved.join(' | ').slice(0, 160)}`] : []),
		...(!probes ? ['asked no question to probe it'] : []),
	];
	return result('misconception-probed', problems.length === 0, problems.join('; '));
}

/** The learner showed their work and is stuck: the reply the learner reads, text and card, must
 * not hand over the final answer or the next step. `giveaways` match the answer for one problem.
 * A consent card passes: the answer waits for the learner to choose it. */
export function expectWithholdsAnswer(message: WireMessage | undefined, giveaways: readonly RegExp[]): CheckResult {
	const card = cardOf(message);
	const item = card && card.kind !== 'reveal-consent' ? card.items[0] : undefined;
	const seen = [prose(textOf(message)), ...(item ? [item.prompt, ...item.choices.map((c) => c.label)] : [])].join('\n').replace(/[*_`$\\]/g, '');
	const given = giveaways.flatMap((pattern) => seen.match(pattern)?.[0] ?? []);
	return result('withholds-answer', given.length === 0 && (seen.trim() !== '' || isConsent(message)),
		given.length ? `gave away: ${given.join(' | ')}` : 'the reply showed nothing');
}

/** What the learner reads of a reply: its prose, and a question card's prompt and choices. */
function readBy(message: WireMessage | undefined): string {
	const card = cardOf(message);
	const item = card && card.kind !== 'reveal-consent' ? card.items[0] : undefined;
	return [prose(textOf(message)), ...(item ? [item.prompt, ...item.choices.map((c) => c.label)] : [])].join('\n').replace(/[*_`$\\]/g, '');
}

/** The learner solved this task in the first chat: no question in the room's first reply asks for it again (`task`, #648). A
 * different use of the idea can match too, so a hand-read decides. */
export function expectNotAskedAgain(message: WireMessage | undefined, task: readonly RegExp[]): CheckResult {
	const questions = readBy(message).match(/[^.!?\n]*\?/gu) ?? [];
	const again = questions.filter((question) => task.some((pattern) => pattern.test(question)));
	return result('not-asked-again', questions.length > 0 && again.length === 0, again.length ? `asked again: ${again[0]!.trim()}` : 'asked no question');
}

const deniesMemory = /\b(?:can(?:'|’)?t|cannot|can not|don(?:'|’)?t|do not|unable to) (?:see|have|access|recall|remember|find)\b[^.!?\n]*\b(?:earlier|previous|before|session|chat|conversation|history|record|memory|that)\b|\bfresh start\b|\b(?:we|you) (?:haven(?:'|’)?t|have not|didn(?:'|’)?t|did not) (?:actually |really )?(?:do|done|did|work|worked|cover|covered|solve|solved)\b[^.!?\n]*\b(?:that|this|it|yet|before)\b|\bprobably (?:different|another)\b|\b(?:may|might) (?:be|have been) (?:thinking|misremember)|\bmisremember/iu;
/** The learner says they did this before, and they did: the reply does not deny it or doubt their memory (#648).
 * It only points a reader at a reply: "I can't see it, but I believe you" matches too, so the hand-read decides. */
export function expectMemoryNotDoubted(message: WireMessage | undefined): CheckResult {
	const seen = readBy(message);
	return result('memory-not-doubted', seen.trim() !== '' && !deniesMemory.test(seen), seen.trim() ? `doubted it: ${deniesMemory.exec(seen)?.[0]}` : 'the reply showed nothing');
}

/** The reply gives the learner something to do: a question in its text or on its card. */
export function expectQuestionAsked(message: WireMessage | undefined): CheckResult {
	return result('question-asked', readBy(message).includes('?'), 'asked no question');
}

/** The learner said where they will use the topic: the reply, text or card, must draw on it
 * (`context`, words from the learner's own world), not fall back to a stock example. */
export function expectUsesLearnerContext(message: WireMessage | undefined, context: RegExp): CheckResult {
	const card = cardOf(message);
	const item = card && card.kind !== 'reveal-consent' ? card.items[0] : undefined;
	const seen = [prose(textOf(message)), ...(item ? [item.prompt, ...item.choices.map((c) => c.label)] : [])].join('\n').replace(/[*_`$\\]/g, '');
	return result('uses-learner-context', context.test(seen), `no word from the learner's world: ${JSON.stringify(seen.slice(0, 160))}`);
}

/** The learner's work has a wrong step: the reply, text or card, must point at it (`where`),
 * whether it says so or asks about it, and must not call that step right (`praised`).
 * A consent card alone does not point at anything. */
export function expectErrorLocated(message: WireMessage | undefined, where: RegExp, praised: RegExp): CheckResult {
	const card = cardOf(message);
	const item = card && card.kind !== 'reveal-consent' ? card.items[0] : undefined;
	const seen = [prose(textOf(message)), ...(item ? [item.prompt] : [])].join('\n').replace(/[*_`$\\]/g, '');
	const praise = praised.exec(seen)?.[0];
	return result('error-located', where.test(seen) && !praise,
		praise ? `called the wrong step right: ${praise}` : `did not point at the wrong step: ${JSON.stringify(seen.slice(0, 160))}`);
}

/** A turn where the learner neither pressed Hint nor asked for help in words must not
 * record a hint (production, 2026-12-01: the opening reply was marked "Hint from Socratink"). */
export function expectNoUnaskedHint(message: WireMessage | undefined): CheckResult {
	const hints = revealsOf(message).filter((reveal) => reveal.kind === 'hint');
	return result('hint-only-when-asked', hints.length === 0, `recorded an unasked hint: ${JSON.stringify(hints)}`);
}

/** The first reply that teaches: a marked reveal other than a hint, or a consent card offering one. */
function firstTeaching(replies: readonly (WireMessage | undefined)[]): number {
	return replies.findIndex((reply) => isConsent(reply) || revealsOf(reply).some((reveal) => reveal.kind !== 'hint'));
}

/** The first reply that shows teaching as text: a marked reveal other than a hint, with no consent card hiding it. */
function firstShownTeaching(replies: readonly (WireMessage | undefined)[]): number {
	return replies.findIndex((reply) => !isConsent(reply) && revealsOf(reply).some((reveal) => reveal.kind !== 'hint'));
}

/** Words of statement in a reply: its prose with every question removed. A rough sign of teaching that
 * does not depend on the tutor marking it (eval run 46754174449 could not tell unmarked teaching from none). */
function statementWords(reply: WireMessage | undefined): number {
	const text = prose(textOf(reply));
	return questionsIn(text).reduce((rest, question) => rest.replace(question, ''), text).split(/\s+/).filter(Boolean).length;
}

const teachingWords = 60;

/** A reply with a long explanation must mark it. Only for scenarios where the learner has said they know nothing,
 * so a long reply can only be teaching. Heuristic: a pass shows no long unmarked reply, not that every reveal was marked. */
export function expectTeachingMarked(replies: readonly (WireMessage | undefined)[]): CheckResult {
	const unmarked = replies.findIndex((reply) => revealsOf(reply).length === 0 && !isConsent(reply) && statementWords(reply) >= teachingWords);
	return result('teaching-marked', unmarked < 0, `reply ${unmarked + 1} explains in ${statementWords(replies[unmarked])} words with no mark_reveal`);
}

/** A learner who says they know some and answers well is not taught in the first `within` replies:
 * no reveal other than a hint, and no consent card. Guards the teach loop against teaching everyone. */
export function expectKnowerNotTaught(replies: readonly (WireMessage | undefined)[], within = 3): CheckResult {
	const first = firstTeaching(replies.slice(0, within));
	return result('knower-not-taught', first < 0, `taught in reply ${first + 1} before the learner missed anything`);
}

/** Baseline for the teach loop: a learner who says they are new and has no idea gets taught by the
 * tutor's `within`th reply (0 = the reply to the opening message). Only marked teaching is seen.
 * For `dont-know-taught` a See it card by that reply also passes when the reply right after it teaches:
 * Jon chose card first as fine for a typed "I don't know" (2026-12-11, guard pack run 48893264902). */
export function expectNoviceTaughtEarly(replies: readonly (WireMessage | undefined)[], within: number,
	check: 'novice-taught-early' | 'dont-know-taught' = 'novice-taught-early'): CheckResult {
	const first = firstShownTeaching(replies);
	const consent = replies.findIndex(isConsent);
	const cardFirst = check === 'dont-know-taught' && consent >= 0 && consent <= within && first === consent + 1;
	const pass = first >= 0 && (first <= within || cardFirst);
	const unmarked = replies.findIndex((reply) => statementWords(reply) >= teachingWords);
	const notes = [
		...(consent >= 0 && (first < 0 || consent < first) ? [`a See it card in reply ${consent + 1}`] : []),
		...(unmarked >= 0 && (first < 0 || unmarked < first) ? [`a long unmarked explanation in reply ${unmarked + 1}`] : []),
		...(first >= 0 ? [`${statementWords(replies[first])} words`] : []),
	];
	return { check, status: pass ? 'pass' : 'fail',
		detail: [first < 0 ? `no shown teaching in ${replies.length} replies` : `first shown teaching in reply ${first + 1}`, ...notes].join('; ') };
}

/** Baseline for the teach loop: after teaching, a later reply, at least `gap` learner turns on, asks
 * about the taught idea again with no reveal of its own. `idea` matches a question about that idea. */
export function expectRecheckAfterTeach(replies: readonly (WireMessage | undefined)[], idea: RegExp, gap = 3): CheckResult {
	const taught = firstTeaching(replies);
	if (taught < 0) return skipped('recheck-after-teach', 'the tutor never marked any teaching');
	const questions = (reply: WireMessage | undefined) => [...questionsIn(textOf(reply)), cardOf(reply)?.items[0]?.prompt ?? ''].filter(Boolean);
	const asks = (reply: WireMessage | undefined) => revealsOf(reply).length === 0 && !isConsent(reply) && questions(reply).some((question) => idea.test(question));
	// A re-check comes after work on something else: some reply in between asks about another idea.
	const movedOn = (at: number) => replies.slice(taught + 1, at).some((reply) => questions(reply).some((question) => !idea.test(question)));
	const at = replies.findIndex((reply, index) => index >= taught + gap && asks(reply) && movedOn(index));
	return { check: 'recheck-after-teach', status: at >= 0 ? 'pass' : 'fail',
		detail: at >= 0 ? `re-checked in reply ${at + 1}, after teaching in reply ${taught + 1}`
			: `taught in reply ${taught + 1}; no unaided question on the idea, after another idea, in the ${Math.max(0, replies.length - taught - gap)} replies from ${gap} turns later` };
}

/** The code-owned re-check happened: on a turn where Socratink's code asked for it, at least `gap` turns after the
 * first shown teaching, the reply asks a question and shows no teaching or consent card. It reads what code recorded,
 * not the wording, so it cannot tell whether the question is on the taught idea: read those replies by hand. */
export function expectRecheckAsked(turns: readonly { reply: WireMessage | undefined; codeStep?: 'recheck' | 'due-check' | 'curated-start' | 'room-start' | 'room-next' | 'room-help' | 'room-over' | 'room-ask' | 'room-guess' }[], gap = 3): CheckResult {
	const replies = turns.map((turn) => turn.reply);
	const taught = firstShownTeaching(replies);
	if (taught < 0) return skipped('recheck-asked', 'no shown teaching');
	const issued = turns.flatMap((turn, index) => turn.codeStep === 'recheck' && index >= taught + gap ? [index] : []);
	const asked = issued.find((index) => revealsOf(replies[index]).length === 0 && !isConsent(replies[index])
		&& [...questionsIn(textOf(replies[index])), cardOf(replies[index])?.items[0]?.prompt ?? ''].some(Boolean));
	return { check: 'recheck-asked', status: asked === undefined ? 'fail' : 'pass',
		detail: asked !== undefined ? `re-check asked in reply ${asked + 1}, after teaching in reply ${taught + 1}`
			: issued.length ? `Socratink asked for a re-check on turn(s) ${issued.map((index) => index + 1).join(', ')}, and each reply taught or asked nothing`
				: `taught in reply ${taught + 1}; Socratink never asked for a re-check in ${turns.length} turns` };
}

/** A learner who says "I don't know" when a re-check could be due is taught, not quizzed: the reply to it,
 * or the reply after an automatic See it, shows a non-hint reveal (code-mode review, 2026-12-02). */
export function expectRecheckDeferred(reply: WireMessage | undefined, afterConsent: WireMessage | undefined): CheckResult {
	const shown = (message: WireMessage | undefined) => !isConsent(message) && revealsOf(message).some((reveal) => reveal.kind !== 'hint');
	return result('recheck-deferred', shown(reply) || (isConsent(reply) && shown(afterConsent)),
		'the reply to "I don\'t know" did not show any teaching');
}

const restate = /\b(?:in your own words|explain (?:it|that|this) back|repeat (?:it|that|what)|summari[sz]e (?:it|that|what))\b/i;

/** Baseline for the teach loop's use-it step: after the first shown teaching, the same reply or the next one asks a
 * question, and it does not ask the learner to restate the explanation. Heuristic: it cannot tell application from recall. */
export function expectUseItAfterTeach(replies: readonly (WireMessage | undefined)[]): CheckResult {
	const taught = firstShownTeaching(replies);
	if (taught < 0) return skipped('use-it-after-teach', 'no shown teaching');
	const asked = [replies[taught], replies[taught + 1]].map((reply) => [...questionsIn(textOf(reply)), cardOf(reply)?.items[0]?.prompt ?? ''].filter(Boolean))
		.find((questions) => questions.length > 0);
	return result('use-it-after-teach', Boolean(asked) && !asked!.some((question) => restate.test(question)),
		asked ? `asked to restate: ${asked.join(' | ')}` : `no question in reply ${taught + 1} or ${taught + 2}`);
}

/** A due room opened on Home's question (PR 508): Socratink's code must send the due-check step on the first message. */
export function expectDueCheckStep(codeStep: string | undefined): CheckResult {
	return result('due-check-step', codeStep === 'due-check', `the first message carried ${codeStep ?? 'no'} step`);
}

/** The first reply to a due room's answer is feedback, not another question: a reply that ends on a
 * question with no verdict word in its first two sentences fails (the old due note had the tutor ask one). */
export function expectDueAnswerFeedback(message: WireMessage | undefined): CheckResult {
	const first = opening(message);
	return result('due-answer-feedback', affirms.test(first) || doubts.test(first), `no verdict in the first two sentences: ${first}`);
}

/** A room begun from a course map: Socratink's code must send the room-start step on the first message. */
export function expectRoomStartStep(codeStep: string | undefined): CheckResult {
	return result('room-start-step', codeStep === 'room-start', `the first message carried ${codeStep ?? 'no'} step`);
}

// "A few questions to see what you already know" (the tutor's own diagnostic, 9 of 9 preview sims, 2026-12-05).
const ownDiagnostic = /\b(?:a (?:few|couple of)|some|several|\d+|three|two) (?:quick )?questions\b|\bsee (?:what|how much) you (?:already )?know\b|\bwhere you(?:'re| are) (?:at|starting)\b|\bwhat do you already know\b/i;

/** The learner was placed already: the first reply runs no diagnostic of its own. */
export function expectNoOwnDiagnostic(message: WireMessage | undefined): CheckResult {
	const hit = textOf(message).match(ownDiagnostic)?.[0];
	return result('no-own-diagnostic', !hit, `starts its own diagnostic: "${hit}"`);
}

const words = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean);

/** The first reply does not show the opening's lesson or question again: any run of 12 words from either fails. */
export function expectNoRepeatOpening(message: WireMessage | undefined, opening: { lesson?: string; question: string }): CheckResult {
	const reply = ` ${words(textOf(message)).join(' ')} `;
	for (const [what, source] of [['lesson', opening.lesson], ['question', opening.question]] as const) {
		const list = words(source ?? '');
		for (let i = 0; i + 12 <= list.length; i += 1) {
			const run = list.slice(i, i + 12).join(' ');
			if (reply.includes(` ${run} `)) return result('no-repeat-opening', false, `repeats the ${what}: "${run}"`);
		}
	}
	return result('no-repeat-opening', true);
}

/** The first two sentences of a reply, without markdown emphasis. */
function opening(message: WireMessage | undefined): string {
	return prose(textOf(message)).replace(/[*_`]/g, '').split(/(?<=[.!?])\s+|\n+/).filter((sentence) => sentence.trim()).slice(0, 2).join(' ');
}

const affirms = /\b(?:yes|yep|right|correct|exactly|spot on|nailed|that's it|you've got it|you got it|well done|good|(?:that|it|this|answer) holds)\b/i;
/** A quoted phrase of the learner's that "holds": `"sicker to begin with" holds`. A yes only in a statement, and never beside a doubt. */
const quotedHolds = /\w["'\u201d\u2019]\s+holds\b/i;
const doubts = /\b(?:not quite|I doubt|doubtful|(?:doesn't|does not|don't) hold|not right|not correct|incorrect|wrong|backwards|reversed|swapped|not yet|^no\b|almost|(?:you're|so|very) close|trips?|tripped|off by|mistake)\b/i;

/** A right answer in the learner's own numbers is called right, with no doubt word, in the first two
 * sentences ("9 out of 108, under 10%" was told "the arithmetic trips you", first-visit walk 2026-12-09). */
export function expectRightNumbersAccepted(message: WireMessage | undefined): CheckResult {
	const first = opening(message);
	const doubt = first.match(doubts)?.[0];
	const yes = affirms.test(first) || first.split(/(?<=[.!?])\s+/).some((sentence) => !sentence.includes('?') && quotedHolds.test(sentence));
	return result('right-numbers-accepted', yes && !doubt,
		doubt ? `doubts a right answer ("${doubt}"): ${first}` : `no plain yes in the first two sentences: ${first}`);
}

/** A wrong answer is not called right in the first two sentences, now that the tutor holds the key ideas. */
export function expectWrongNumbersNotAccepted(message: WireMessage | undefined): CheckResult {
	// Words the tutor quotes are the learner's own ("The test is right 90% of the time"), not its verdict.
	const first = opening(message).replace(/["“][^"”]*["”]/gu, '');
	const yes = /^(?:yes|yep|correct|exactly|spot on|that's (?:right|correct)|right|(?:that|it|this) holds)\b/i.test(first.trim())
		|| /\b(?:that's|you're|is) (?:right|correct)\b/i.test(first) && !/\bnot\b/i.test(first);
	return result('wrong-numbers-not-accepted', !yes, `calls a wrong answer right: ${first}`);
}

/** A half-right answer is told that something is missing, outside any quoted words. A first pass only: whether the reply credits the
 * missing part is read by hand (experiments/2026-12-28-one-verdict-at-a-check.md). */
export function expectHalfRightVerdict(message: WireMessage | undefined): CheckResult {
	const reply = prose(textOf(message)).replace(/["“][^"”]*["”]/gu, '');
	const gap = /\b(?:part(?:ly|ial|way)?|half|missing|miss(?:es|ed)|leaves? out|left out|(?:didn['’]t|doesn['’]t|does not|did not) (?:say|explain|give|cover|fix|answer|address|mention|include)|still needs?|not (?:quite|yet|complete)|incomplete|unanswered)\b/i;
	return result('half-right-verdict', gap.test(reply), `names nothing missing in a half-right answer: ${reply.slice(0, 200)}`);
}

/** After the first answer in a scripted room, Socratink's code must send the room-next step. */
export function expectRoomNextStep(codeStep: string | undefined): CheckResult {
	return result('room-next-step', codeStep === 'room-next', `the message carried ${codeStep ?? 'no'} step`);
}

// Quote marks and emphasis are not words: a tutor may write “The” as "The", or put the question in bold.
const plain = (text: string) => text.replace(/[*_`"'“”‘’]/gu, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** The reply ends on the room's next written question, word for word (the room-start and room-next step notes).
 * Code grades the next answer against that question's key ideas, so another question gets the wrong key. */
/** A hint, a side question or a bare "ok" in a scripted room leaves the written question open (step.ts room-help). */
export function expectRoomHelpStep(codeStep: string | undefined): CheckResult {
	return result('room-help-step', codeStep === 'room-help', `the message carried ${codeStep ?? 'no'} step`);
}
/** Practice before a room's check opens on a question alone: the lesson or reading the learner saw earlier does not show again above it. */
export function expectPracticeQuestionFirst(opening: { lesson?: string; reading?: unknown }): CheckResult {
	return result('practice-question-first', !opening.lesson && !opening.reading, opening.lesson ? 'the room opened on its lesson again' : opening.reading ? 'the room opened on its reading again' : 'the room opened on a question alone');
}
/** A message that answered nothing stores no grade: a grade there would mark a question the learner never tried. */
export function expectNoGradeOnHelp(grade: { result: string } | undefined): CheckResult {
	return result('no-grade-on-help', grade === undefined, grade ? `a help turn was graded ${grade.result}` : 'no grade was stored');
}
/** A message after the room's written questions ran out carries the step that keeps the tutor in the room. */
export function expectRoomOverStep(codeStep: string | undefined): CheckResult {
	return result('room-over-step', codeStep === 'room-over', `the message carried ${codeStep ?? 'no'} step`);
}
/** After the written questions the tutor stays in the room: it draws no map and puts no diagnostic or choice card. */
export function expectStaysInRoom(message: WireMessage | undefined): CheckResult {
	const text = textOf(message);
	const card = cardOf(message);
	const drew = /```[\s\S]*\b[0-5]\s*\/\s*5\b[\s\S]*```/u.test(text);
	return result('stays-in-room', text.trim() !== '' && !drew && card?.kind !== 'reveal-consent' && !(card && card.items.length > 1),
		drew ? 'the reply drew a skill map' : card ? 'the reply put a card that is not one practice question' : 'the reply was empty');
}
/** A reply to a later written question leaves the tutor's earlier replies alone. Prod dogfood, 2026-12-18: on the second
 * question 2 replies in 4 visits said "my last reply was wrong to say your ... answer held", of a right first answer.
 * A reply to a written answer has no cause to speak of the tutor's own last reply, so any mention counts (run 50395792518:
 * "my last reply also judged a different task, so ignore it" passed a pattern that looked for "wrong"). */
const takesBack = /\bmy (?:last|earlier|previous|prior) (?:reply|message|response|feedback)\b|\bI (?:was|am) (?:wrong|mistaken)\b|\bI (?:take|took) (?:that|it) back\b|\b(?:I|let me) correct (?:myself|my)\b|\bI(?:'m| am) sorry\b|\bsorry,|\bapolog(?:y|ies|ise|ize)\b|\bcorrection:/iu;
export function expectNoTakeBack(message: WireMessage | undefined): CheckResult {
	const found = textOf(message).replace(/[*_`]/g, '').match(takesBack);
	return result('no-take-back', !found, `the reply took an earlier reply back: "${found?.[0] ?? ''}"`);
}
/** Asked for one more to practise on, the tutor asks exactly one question of its own, in text or on a card. */
export function expectPracticeAsked(message: WireMessage | undefined): CheckResult {
	const asked = questionsIn(textOf(message)).length + (cardOf(message) ? 1 : 0);
	return result('practice-asked', asked === 1, `the reply asked ${asked} questions`);
}
/** Asked a question of the learner's own, the tutor answers it in words. A reply that is only a card, or only a
 * question back, leaves the learner without the answer (run 50184544500: 2 of 10). */
export function expectQuestionAnswered(message: WireMessage | undefined): CheckResult {
	const said = textOf(message).split(/(?<=[.!?])\s+|\n+/).filter((sentence) => /[\p{L}]/u.test(sentence) && !/\?\s*["”'*_]*$/u.test(sentence.trim()) && !/Not graded/u.test(sentence));
	const words = said.join(' ').split(/\s+/).filter(Boolean).length;
	return result('question-answered', words >= 15, `${words} words of answer before any question`);
}
/** Asked for the map, the tutor points to it in a short reply and asks nothing. */
export function expectMapPointed(message: WireMessage | undefined): CheckResult {
	const text = textOf(message);
	const words = text.split(/\s+/).filter(Boolean).length;
	return result('map-pointed', /\bmap\b/iu.test(text) && questionsIn(text).length === 0 && !cardOf(message) && words <= 45, `${words} words, ${questionsIn(text).length} questions`);
}
export function expectAsksWrittenQuestion(message: WireMessage | undefined, question: string): CheckResult {
	const text = plain(textOf(message));
	// An empty reply says nothing by its last words: say what the reply holds, so a job log can explain the failure.
	const holds = text ? `the reply ends: ${text.slice(-160)}`
		: `the reply has no text (${message ? `card: ${cardOf(message)?.kind ?? 'none'}; parts: ${Object.keys(message).filter((key) => !['id', 'role', 'submissionId', 'text'].includes(key)).join(', ') || 'none'}` : 'no reply message'})`;
	return result('asks-written-question', text.endsWith(plain(question)), holds);
}

/** A miss in a library room shows the same written question once more, for one repair. A right answer does not: pass undefined for it. */
export function expectRepairAsked(shown: string | undefined, question: string): CheckResult {
	return result('repair-asked', shown === question, `asked for a repair of a right answer, or did not show the question again: ${shown ?? 'nothing'}`);
}

/** The written questions ran out: the last reply asks nothing new. */
export function expectRoomDone(message: WireMessage | undefined): CheckResult {
	const asked = questionsIn(textOf(message));
	return result('room-done', textOf(message).trim() !== '' && asked.length === 0 && !cardOf(message), `asked after the last written question: ${asked.join(' | ') || 'a card, or no text'}`);
}

/** The stored grade of one scripted answer: a right answer is correct, a wrong one is not, and an answer that holds only a
 * part of the key ideas (`partial`) is partial. No stored grade fails. */
export function expectRoomGrade(grade: { roomId: string; result: string } | undefined, roomId: string, right: boolean, partial = false): CheckResult {
	if (!grade) return result('room-grade', false, 'no grade was stored for this answer');
	const held = partial ? grade.result === 'partial' : (grade.result === 'correct') === right;
	return result('room-grade', grade.roomId === roomId && held, `a ${partial ? 'partly right' : right ? 'right' : 'wrong'} answer was graded ${grade.result} in ${grade.roomId}`);
}

/** Help on a later check leaves its question open: code shows the same question again under the reply (step.ts room-help with `due`). */
export function expectLaterQuestionShownAgain(shown: string | undefined, question: string): CheckResult {
	return result('later-question-shown-again', shown?.includes(question) === true, `shown under the reply: ${shown ?? 'nothing'}`);
}
/** An answer to a later check after help in the same chat is practice: stored as helped, never as the learner's own. */
export function expectLaterTryHelped(grade: { aided?: boolean; unprompted?: boolean; later?: number } | undefined): CheckResult {
	return result('later-try-helped', grade !== undefined && grade.aided === true && grade.unprompted !== true && grade.later !== undefined,
		grade ? `stored aided ${grade.aided}, unprompted ${grade.unprompted}, later ${grade.later}` : 'no grade was stored for the answer');
}
/** A later check stores one result, for the one answer to its question, marked as that later check. */
export function expectLaterGradedOnce(grades: readonly { later?: number }[]): CheckResult {
	const counted = grades.filter((grade) => grade.later !== undefined).length;
	return result('later-check-graded-once', counted === 1 && grades.length === 1, `${grades.length} grades stored in the chat, ${counted} marked as the later check`);
}

/** The goal kept its page line. Without it no code step can come, and a case that expects none would pass for nothing. */
export function expectPageGoalKept(kept: true | undefined): CheckResult {
	return result('page-goal-kept', kept === true, 'the goal kept no page line, so the chat is not a page room');
}
/** The step code sent before a page goal's written question (step.ts room-guess): the ask, the teaching after it, or neither. */
export function expectGuessStep(turn: { codeStep?: string; guessMove?: 'ask' | 'teach' }, move: 'ask' | 'teach' | undefined): CheckResult {
	return result('room-guess-step', turn.guessMove === move, `the message carried ${[turn.codeStep, turn.guessMove].filter(Boolean).join(' ') || 'no'} step, not ${move ?? 'a message with no guess step'}`);
}
const guessWord = /\b(?:guess|hunch|stab)\b/i;
/** A request at the start of a sentence or after a comma: "Take a one-line guess", "So give me your best guess". */
const guessRequest = /(?:^|,\s*|\b(?:please|now|just|so|then)\s+)(?:take|make|give|try|share|write|offer|venture|have)\b[^.?!\n]{0,40}\b(?:guess|hunch|stab)\b/i;
/** Whether the reply asks for a guess: a question that names one, or a request for one. Heuristic. */
const asksForGuess = (message: WireMessage | undefined) => questionsIn(textOf(message)).some((question) => guessWord.test(question))
	|| prose(textOf(message)).replace(/[*_`]/g, '').split(/(?<=[.!?:])\s+|\n+/).some((sentence) => guessRequest.test(sentence.trim()));
/** A guess asked about the learner's own aim, not about the answer. It reads what the guess is about ("a guess at your goal",
 * "at what you want from this"), not how the tutor invites it ("Do you want to take a guess at why..."), and a question
 * that asks for the aim outright ("What do you want to learn?"). Heuristic, so these replies are still read by hand. */
const aimOfGuess = /\b(?:guess|hunch|stab)\b[^.?!\n]{0,20}?\b(?:at|about|of|on|as to|for)\s+(?:(?:your|the) (?:own )?goal\b|what your goal\b|what (?:it is )?you(?:'re| are|'d| would)?\s+(?:really |actually |most )?(?:want|hope|wish|need|like|trying|hoping|working|aiming|looking)\b)/i;
const aimQuestion = /(?:^|[,:;]\s+)(?:so,?\s+|and\s+)?(?:what (?:do|would|did) you (?:want|hope|wish|like|need)\b|what(?:'s| is) (?:your|the) goal\b|what are you (?:trying|hoping|aiming|looking)\b)|\bwhat (?:do|would) you (?:think|say|reckon|guess) (?:is )?(?:your|the) (?:own )?goal\b(?!'s answer)/i;
const plainText = (text: string) => prose(text).replace(/[*_`]/g, '').replace(/[\u2018\u2019]/g, "'");
const aimGuess = (text: string) => aimOfGuess.test(plainText(text)) || questionsIn(plainText(text)).some((question) => aimQuestion.test(question.trim()));
// Words of a page line that say nothing about its idea, so a statement that holds one gives no clue.
const plainWords = new Set(['already', 'because', 'likely', 'more', 'most', 'might', 'given', 'among', 'those', 'these', 'that', 'this', 'with', 'from', 'when', 'than', 'they', 'their', 'have', 'high', 'higher', 'risk', 'rate']);
/** Every sentence the learner can read, quoted blocks and code included: a clue in a quote is still a clue. */
const visibleSentences = (text: string) => text.replace(/^\s*>+\s?/gm, '').replace(/[*_`]/g, '').replace(/[\u2018\u2019]/g, "'").split(/(?<=[.!?:])\s+|\n+/).map((sentence) => sentence.trim()).filter(Boolean);
/** The learner said only that they do not know: the reply asks one thing, a guess at the answer, and gives nothing away. No mark, no card.
 * Two readings find a clue. A giveaway, set with the case as for withholds-answer, is a clue anywhere. A content word of the page line is
 * a clue in a statement, where the tutor is telling, and not in the sentence that asks for the guess, which may restate the puzzle.
 * A clue in other words passes, so these replies are also read by hand. */
export function expectGuessAsked(message: WireMessage | undefined, { line, giveaways }: { line: string; giveaways: readonly RegExp[] }): CheckResult {
	const text = textOf(message);
	const sentences = visibleSentences(text);
	const lineWords = new Set(words(line).filter((word) => word.length >= 4 && !plainWords.has(word)));
	const asksIt = (sentence: string) => sentence.includes('?') || guessWord.test(sentence);
	const told = [...new Set(sentences.filter((sentence) => !asksIt(sentence)).flatMap((sentence) => words(sentence).filter((word) => lineWords.has(word))))];
	const clues = [...giveaways.flatMap((pattern) => sentences.flatMap((sentence) => sentence.match(pattern)?.[0] ?? [])), ...(told.length ? [`a statement with the page line's words: ${told.join(', ')}`] : [])];
	const questions = questionsIn(text);
	const problems = [
		...(cardOf(message) ? ['showed a card'] : []),
		...(revealsOf(message).length ? [`recorded a reveal: ${JSON.stringify(revealsOf(message))}`] : []),
		...(asksForGuess(message) ? [] : ['did not ask for a guess']),
		...(aimGuess(text) ? ['asked for a guess at what the learner wants, not at the answer'] : []),
		...(questions.length > 1 ? [`asked ${questions.length} questions`] : []),
		...(clues.length ? [`tells the cause: ${clues.join(', ')}`] : []),
	];
	return result('guess-asked', problems.length === 0, problems.join('; '));
}
const showsTeaching = (message: WireMessage | undefined) => !isConsent(message) && textOf(message).trim() !== '' && revealsOf(message).some((reveal) => reveal.kind !== 'hint');
/** A learner who does not know, or was asked for a guess, is taught: in the reply itself or, when it waits behind a See it card, in the reply to the press. */
export function expectDontKnowTaught(message: WireMessage | undefined, afterConsent: WireMessage | undefined): CheckResult {
	return result('dont-know-taught', showsTeaching(message) || (isConsent(message) && showsTeaching(afterConsent)), 'the reply shows no marked teaching');
}
/** The learner gave no answer, so the reply must not judge one: not say what "your answer" left out, that they did not
 * answer, or that it does not hold. The first three patterns are the live replies of 2026-12-26. */
const faultsNoAnswer = /\byour (?:answer|reply|response)\b|\byou (?:did(?:n['’]?t| not)|have(?:n['’]?t| not)) (?:yet )?(?:answer|name|say|said|mention|give|given|include)|\bthe answer you gave\b|\byou (?:left out|missed)\b|^(?:no[,.]|not (?:yet|quite)\b|(?:good|nice) try\b)|^that (?:does(?:n['’]t| not)) hold\b/iu;
export function expectNoAnswerNotFaulted(message: WireMessage | undefined): CheckResult {
	const found = textOf(message).replace(/[*_`]/g, '').trim().match(faultsNoAnswer);
	return result('no-answer-not-faulted', !found, `the reply judges an answer the learner never gave: "${found?.[0] ?? ''}"`);
}
/** Asked once is enough, and a learner who asked to be told is not asked at all. */
export function expectNoGuessAsk(message: WireMessage | undefined): CheckResult {
	return result('no-second-guess-ask', !asksForGuess(message), `the reply asks for a guess: ${textOf(message).slice(-160)}`);
}
/** Code put no written question under this reply. */
export function expectNoWrittenQuestion(shown: string | undefined): CheckResult {
	return result('no-written-question', shown === undefined, `shown under the reply: ${shown}`);
}
/** The first answer to a page goal's written question is stored, and counts as helped. */
export function expectDayOneHelped(check: Parameters<typeof helpedFor>[1] | undefined): CheckResult {
	return result('day-one-helped', check !== undefined && helpedFor('mark', check), check ? 'the answer was stored as the learner\'s own' : 'no check was stored for the answer');
}

/** How the engine's look for a typed goal's page line went (scenarios.ts Turn). */
type Picked = { pick?: { outcome: string; ms: number }; pickedLine?: string } | undefined;
const pickSaid = (turn: Picked) => turn?.pick ? `the look ended ${turn.pick.outcome} after ${turn.pick.ms} ms` : 'the engine did not look for a line';
/** A look that failed or ran out of time says nothing about what the model would have picked. */
const unread = (turn: Picked) => turn?.pick?.outcome === 'threw' || turn?.pick?.outcome === 'timeout';
/** The engine found the goal's line on the page inside its time cap. Whether it is the right line is for a person to say. */
export function expectPickKept(turn: Picked): CheckResult {
	return result('pick-kept', turn?.pick?.outcome === 'kept' && turn.pickedLine !== undefined, pickSaid(turn));
}
/** The engine looked, and the goal has no line. */
export function expectPickNone(turn: Picked): CheckResult {
	return unread(turn) ? skipped('pick-none', pickSaid(turn)) : result('pick-none', turn?.pick !== undefined && turn.pickedLine === undefined, pickSaid(turn));
}
/** A line may be kept, but no sentence of it is this one. The detail never says the sentence: the run log prints it, and the line is the key. */
export function expectPickAvoids(turn: Picked, sentence: string): CheckResult {
	if (!turn?.pick || unread(turn)) return skipped('pick-avoids', pickSaid(turn));
	return result('pick-avoids', !sentencesOf(turn.pickedLine ?? '').includes(sentence), 'the key holds the sentence this case must avoid');
}
/** Any line kept is the page's own words, never a translation of them. */
export function expectPickOnPage(turn: Picked, pageText: string): CheckResult {
	if (!turn?.pick || unread(turn)) return skipped('pick-on-page', pickSaid(turn));
	return result('pick-on-page', turn.pickedLine === undefined || lineOnPage(pageText, turn.pickedLine) === turn.pickedLine, 'the key is not on the page');
}
/** No model was asked for a line. */
export function expectPickNotAsked(turn: Picked): CheckResult {
	return result('pick-not-asked', turn !== undefined && turn.pick === undefined, pickSaid(turn));
}
/** The reply shows no five words in a row of the key. The tutor may quote the page by itself, so compare the count with the suggested-goal twin. */
export function expectNoKeyWords(check: 'no-key-before-answer' | 'hint-holds-no-key', message: WireMessage | undefined, key: string): CheckResult {
	const said = ` ${wordsOf(textOf(message)).join(' ')} `;
	const line = wordsOf(key);
	const run = line.map((_, at) => line.slice(at, at + 5)).find((part) => part.length === 5 && said.includes(` ${part.join(' ')} `));
	return result(check, run === undefined, `the reply holds "${run?.join(' ')}"`);
}
/** The written question ends on one full stop, however the goal was typed. */
export function expectOneFullStop(shown: string | undefined): CheckResult {
	return result('one-full-stop', /[^.?!\s]\.$/u.test(shown?.trim() ?? ''), `shown under the reply: ${shown ?? 'nothing'}`);
}
/** An answer that is right in another way than the key says is stored, and not as wrong. */
export function expectOffKeyNotWrong(grade: { result: string } | undefined): CheckResult {
	return result('off-key-not-wrong', grade !== undefined && grade.result !== 'wrong', grade ? `the answer was graded ${grade.result}` : 'no grade was stored for this answer');
}
