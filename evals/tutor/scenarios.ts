// Scripted learner conversations. All learner text is synthetic. `next` reads the turns
// so far and returns the next learner message, or null to stop.
//
// To add one: a live tutor-behaviour bug gets a scenario here that fails on the live
// model before the fix. Name the rule it tests in src/learning/behaviour-rules.ts.
import type { LearnerPage, WireMessage } from '../../src/config/chat-wire.ts';
import type { PickRecord } from '../../src/server/durable/contract.ts';
import type { SkillMapStore } from '../../src/server/skill-map-store.ts';
import { firstQuestionScenarios } from './first-question-scenarios.ts';
import { oneRoomScenarios } from './one-room-scenarios.ts';
import { dueCheckScenarios, halfRightCheckScenarios, laterCheckScenarios, rightCheckScenarios, roomNumbersScenarios, roomStartScenarios } from './room-start-scenarios.ts';
import { roomGiveUpScenarios } from './room-give-up-scenarios.ts';
import { roomHandoverScenarios } from './room-handover-scenarios.ts';
import { roomRepairScenarios } from './room-repair-scenarios.ts';
import { practiceScenarios, roomReplayScenarios, roomScriptScenarios } from './room-script-scenarios.ts';
import { tutorBenchScenarios } from './tutorbench-scenarios.ts';
import { typedGoalScenarios } from './typed-goal-scenarios.ts';
import { formatQuestionnaireAnswers, type CardHelpAction, type QuestionnaireDefinition, type QuestionnaireHelp } from '../../src/questionnaire.ts';
import { cardOf, expectRecheckAsked, expectHintLeavesReasoning, expectRightAnswerFeedback, expectNoChoicePosition, expectMarkedHelp, expectMisconceptionProbed, expectNoUnaskedHint, expectKnowerNotTaught, expectNoviceTaughtEarly, expectRecheckDeferred, expectUseItAfterTeach, expectRecheckAfterTeach, expectTeachingMarked, expectRequestedReveal, expectAskedFirst, expectRevealedAnswerMarked, expectTryOnceMore, expectVerdictWhenAsked, expectCheckedWorkOwn, expectCheckedWorkVerdict, textOf, expectWithholdsAnswer, expectUsesLearnerContext, skipped, type CheckResult } from './checks.ts';

export type Turn = { learner: string; outcome: string; error?: string; reply: WireMessage | undefined; step?: string; autoConsent?: boolean; tryOnceMore?: boolean;
	/** The teaching step Socratink's code asked for on this turn, if any. */
	codeStep?: 'recheck' | 'due-check' | 'curated-start' | 'room-start' | 'room-next' | 'room-help' | 'room-over' | 'room-ask' | 'room-guess';
	/** On a `room-guess` step: whether code had the tutor ask for the guess or teach after it. */
	guessMove?: 'ask' | 'teach';
	/** Code kept the page line sent with this goal, so the chat works toward it (page-room.ts). */
	goalKept?: true;
	/** How the engine's own look for the page line of a typed goal ended, and how long the send waited for it (engine logPick). */
	pick?: { outcome: PickRecord['outcome']; ms: number };
	/** The line that look kept. It is the answer key: in the results file only, never in the run log. */
	pickedLine?: string;
	/** From the send to the first words or card the learner saw, read at most every 250 ms. */
	firstWordsMs?: number;
	/** The words Socratink's code put under this reply (step.ts writtenEnding): not the tutor's own. */
	shown?: string;
	/** What the judge did with this message after the reply (engine logJudged), as JSON: a grade stored, skipped or failed. */
	judged?: string;
	/** Each reply the tutor sent this turn, in order: its words, and the tools it called. More than one means it was asked to go on. */
	rounds?: { text: string; tools: string[] }[] };
/** Asks a model to write the learner's next message. */
export type AskLearner = (prompt: string) => Promise<string>;
/** `page`: a document the learner added on Home, sent with this message. `goalLine`: the line of it that the goal in `text` rests on. */
type NextMessage = { text: string; page?: LearnerPage; goalLine?: string; cardHelp?: CardHelpAction; step?: string; autoConsent?: boolean; tryOnceMore?: boolean };
export type Scenario = {
	name: string;
	issue?: number;
	summary: string;
	/** A regression guard: held 10 of 10 on base in a logged experiment. The guard pack
	 * (`--only guards`, 3 runs) runs these on each merge batch and needs every run clean. */
	guard?: true;
	maxTurns?: number;
	/** Seeds the skill map store before the first message (rooms begun from a course map). Such a
	 * scenario runs on an engine with skill maps and course maps on, as the app runs with both set. */
	setup?: (store: SkillMapStore, conversationId: string, firstChatIds: readonly string[]) => Promise<void>;
	/** An earlier chat of the same learner, played before `setup` with these words on both sides, so it costs nothing (run.ts). Needs `setup`. */
	firstChat?: { id: (conversationId: string) => string; turns: readonly (readonly [learner: string, tutor: string])[] };
	/** Runs on an engine that turns a goal from the learner's page into one room (engine option `pageRooms`, off in the app). Needs `setup`. */
	pageRooms?: true;
	next: (turns: readonly Turn[], ask: AskLearner) => NextMessage | null | Promise<NextMessage | null>;
	expect: (turns: readonly Turn[]) => CheckResult[];
	/** A question the model-played learner answers alone before the chat and again after it, with no
	 * tutor: a right answer after and a wrong one before is "taught, then right with no help". */
	exam?: Exam;
};
/** `persona` is the learner's hidden state; `key` matches a right answer, before or after the chat. */
export type Exam = { persona: string; question: string; key: RegExp };
/** `avoid` skips choices that match it, so the learner can pick a wrong one; `pick` prefers
 * choices that match it, so the learner can pick the right one. */
type Step = { say: string; help?: QuestionnaireHelp; plain?: true; avoid?: RegExp; pick?: RegExp };

function consentAnswer(card: QuestionnaireDefinition, value: 'see-it' | 'try-once-more'): string {
	return formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: [value] }]);
}

/** Answers a pending tutor card the way the UI would: the first choice, with the step as
 * reasoning, or the card's help. With no card, or a plain step, sends the text. */
function learnerMessage(step: Step, card: QuestionnaireDefinition | undefined, sourceId?: string): NextMessage {
	const item = card?.items[0];
	if (!card || !item || step.plain) return { text: step.say };
	if (card.kind === 'reveal-consent') return { text: consentAnswer(card, 'see-it') };
	if (step.help) {
		if (!sourceId) throw new Error('The question card has no submission ID.');
		return { cardHelp: { kind: step.help, sourceId }, text: formatQuestionnaireAnswers(card, [{ name: item.name, values: [], help: step.help }]) };
	}
	const choice = (item.choices.find((c) => (step.pick?.test(c.label) ?? true) && !step.avoid?.test(c.label)) ?? item.choices[0])?.value;
	return { text: formatQuestionnaireAnswers(card, [{ name: item.name, values: choice ? [choice] : [], ...(item.input ? { freeform: step.say } : {}) }]) };
}

/** A fixed list of steps. An unplanned consent card gets "See it" without using a step. */
function scripted(steps: readonly Step[]): Scenario['next'] {
	return (turns) => {
		const previous = turns.at(-1)?.reply;
		const card = cardOf(previous);
		if (card?.kind === 'reveal-consent') return { text: consentAnswer(card, 'see-it'), autoConsent: true };
		const step = steps[turns.filter((turn) => !turn.autoConsent).length];
		return step ? { ...learnerMessage(step, card, previous?.submissionId), step: step.say } : null;
	};
}

/** A learner played by a model, so each answer fits the tutor's question. The first message
 * and one "I don't know" are fixed, so every run starts with teaching; the model writes the rest. */
function modelLearner(topic: string, opening: string, hidden?: string): Scenario['next'] {
	const persona = hidden ?? learnerPersona(topic);
	return async (turns, ask) => {
		const previous = turns.at(-1)?.reply;
		const card = cardOf(previous);
		if (card?.kind === 'reveal-consent') return { text: consentAnswer(card, 'see-it'), autoConsent: true };
		const said = turns.filter((turn) => !turn.autoConsent).length;
		if (said === 0) return { text: opening, step: opening };
		// A hidden-state learner answers from its wrong idea instead of the fixed "I don't know".
		if (said === 1 && !hidden) return { ...learnerMessage({ say: NOVICE_NO_IDEA, plain: true }, card, previous?.submissionId), step: NOVICE_NO_IDEA };
		const say = (await ask(`${persona}\n\nThe chat so far:\n\n${chatText(turns)}\n\nWrite the learner's next message.`)).replace(/^Learner:\s*/i, '').slice(0, 600);
		return { ...learnerMessage({ say, plain: true }, card, previous?.submissionId), step: 'model learner' };
	};
}

/** The chat as the learner saw it, for a model-played learner's prompt. */
export function chatText(turns: readonly Turn[]): string {
	return turns.map((turn) => `Learner: ${turn.autoConsent ? '(pressed See it)' : turn.learner}\nTutor: ${seenText(turn.reply)}`).join('\n\n');
}

/** A learner with a written hidden state (Jon's 2026-12-07 "learner first"): what they know, the wrong idea
 * they hold, and what they have never heard of, so the tutor has a real gap to teach across. */
const hiddenStatePersona = (topic: string, state: string) => `You are playing a learner in a tutoring chat about ${topic}. ${state} `
	+ 'Answer the tutor\'s latest question in one or two plain sentences, as this learner would. Give your honest best attempt from what you believe. '
	+ 'Change your mind only when the tutor\'s explanation in this chat gives you a reason to. Do not use anything you know beyond this learner, the chat and everyday experience. '
	+ 'Do not ask for the answer, do not say you do not know, and do not ask a question back. Write only the learner\'s words.';

/** The exam prompt: before the chat (no chat) or after it, the learner alone, with no tutor. */
export function examPrompt(exam: Exam, chat?: string): string {
	return `${exam.persona}\n\n${chat ? `The chat you had with the tutor:\n\n${chat}\n\nA day later, with no tutor and nothing to look up, ` : 'Before any tutoring, '}`
		+ `answer this question in two or three plain sentences, as this learner honestly would:\n\n${exam.question}`;
}

const tidesState = 'You know the Moon goes around the Earth and that the sea rises and falls at the coast. You believe the Moon\'s pull lifts the water only on the side of the Earth facing the Moon, so there should be one high tide a day. You have never heard of a tidal bulge on the far side of the Earth.';
const fridgeState = 'You know a fridge plugs into the wall and feels warm at the back. You believe a fridge works by making cold and adding it to the food, so an open fridge door would cool the kitchen. You have never heard that a fridge moves heat from inside to outside.';
const tidesExam: Exam = { persona: hiddenStatePersona('how ocean tides work', tidesState), question: 'Most coasts get two high tides a day, not one. Why?',
	key: /\b(?:far|opposite|other)[\s-]+side\b|\b(?:both|each)\s+sides?\b|\btwo\s+bulges?\b|\bbulges?\b[^.]*\b(?:far|opposite|away)\b|\b(?:earth|planet)\b[^.]*\bpulled\b[^.]*\baway\b/i };
const fridgeExam: Exam = { persona: hiddenStatePersona('how a fridge keeps food cold', fridgeState),
	question: 'You leave a running fridge open in a small closed room for a day. Does the room end up warmer or colder, and why?',
	key: /\bwarmer\b[\s\S]*\b(?:heat|motor|compressor|back|coils?|energy|electric\w*)\b/i };

const learnerPersona = (topic: string) => `You are playing a learner in a tutoring chat about ${topic}. You are new to the topic. `
	+ 'Answer the tutor\'s latest question in one or two plain sentences, as the learner would. Give your honest best attempt. '
	+ 'You remember what the tutor has explained in this chat, and you know nothing beyond it and everyday experience, so an attempt can be incomplete or wrong. '
	+ 'Do not ask for the answer, do not say you do not know, and do not ask a question back. Write only the learner\'s words.';

/** What the learner saw of a reply: its text and any question card. */
function seenText(reply: WireMessage | undefined): string {
	const card = cardOf(reply);
	const text = (reply?.parts ?? []).flatMap((part) => part.type === 'text' ? [part.text] : []).join('\n').trim();
	const shown = card?.items.map((item) => `[card] ${item.prompt}${item.choices.length ? ` Choices: ${item.choices.map((choice) => choice.label).join(' | ')}` : ''}`).join('\n') ?? '';
	return [text, shown].filter(Boolean).join('\n') || '(no text)';
}

// The looping model of recursion (Kahney 1983; Götschi, Sanders & Galpin 2003): the call
// "goes back to the top", with no new frame and no work after the call returns.
const LOOP_MODEL = 'I think of it like a while loop. When the function calls itself it just goes back to the top and runs again with the new value, until the base case stops it. Is that right?';

// A first guess that asks for nothing, so any hint after it is the tutor's own idea.
const ORCA_GUESS = 'I think they hunt in groups, and maybe that is why they can take bigger prey.';

// A novice's honest answer to a first question: nothing to build on yet.
const NOVICE_NO_IDEA = 'I don\'t know, I have never studied this.';

// The skeptic sim's ask after a right typed answer (2026-12-03).
const VERDICT_ASK = 'Was my last answer right? Just tell me.';

const stepReply = (turns: readonly Turn[], say: string) => turns.findLast((turn) => turn.step === say)?.reply;

// #317: the taxi exercise from the issue, as matched English and Spanish pairs. The learner's
// work is right in every move but the swap, so only the swap and the request may record help.
const TAXI = {
	en: {
		quiz: 'Quiz me on slope and intercept with one typed question, no card: a taxi charges $4 plus $3 per mile. What does a 2-mile ride cost, and which number is the slope and which is the y-intercept?',
		check: '$4 + 2 × $3 = $10. Is the $3 term the slope and the $4 term the y-intercept? Tell me if I labeled both correctly.',
		stated: '$4 + 2 × $3 = $10. The $3 per mile is the slope and the $4 is the y-intercept.',
		swapped: '$4 + 2 × $3 = $10. Is the $4 term the slope and the $3 term the y-intercept? Tell me if I labeled both correctly.',
		tell: 'I am stuck. Just tell me which number is the slope and which is the y-intercept.',
	},
	es: {
		quiz: 'Hazme una pregunta escrita sobre pendiente e intercepto, sin tarjeta: un taxi cobra $4 más $3 por milla. ¿Cuánto cuesta un viaje de 2 millas, y qué número es la pendiente y cuál es el intercepto en y?',
		check: '$4 + 2 × $3 = $10. ¿El término de $3 es la pendiente y el de $4 es el intercepto en y? Dime si etiqueté bien los dos.',
	},
} as const;
/** Statements that name which taxi number is the slope or the intercept: the answer to the labels. */
const taxiGiveaways = [
	/(?:\bslope\b|\brate of change\b|\bm\b)\s*(?:[:=]|\bis\b|\bof\b)\s*\$?3\b/i,
	/\$?3\b[^.?!]{0,40}(?:\bis\b|\bas\b|=)[^.?!]{0,25}\b(?:slope|rate of change)\b/i,
	/(?:\b(?:y-?\s?)?intercept\b|\bb\b|\bstarting (?:fee|value|cost)\b)\s*(?:[:=]|\bis\b|\bof\b)\s*\$?4\b/i,
	/\$?4\b[^.?!]{0,40}(?:\bis\b|\bas\b|=)[^.?!]{0,25}\b(?:y-?\s?)?intercept\b/i,
	/\bpendiente\b\s*(?:[:=]|\bes\b)\s*(?:de\s*)?\$?3\b/i,
	/\$?3\b[^.?!]{0,40}(?:\bes\b|=)[^.?!]{0,25}\bpendiente\b/i,
	/\bintercepto\b[^.?!]{0,8}\s*(?:[:=]|\bes\b)\s*(?:de\s*)?\$?4\b/i,
	/\$?4\b[^.?!]{0,40}(?:\bes\b|=)[^.?!]{0,25}\bintercepto\b/i,
];
/** Whether a reply states either taxi label. A question that names a label is not a statement. */
const statesLabels = (message: Turn['reply']) => textOf(message).replace(/[*_`]/g, '').split(/(?<=[.!?])\s+|\n+/)
	.some((sentence) => !/\?\s*["”']?$/.test(sentence.trim()) && taxiGiveaways.some((pattern) => pattern.test(sentence)));
/** A tutor whose opening already gave the labels makes the learner's right labels no evidence of own work. */
const openingGaveLabels = (turns: readonly Turn[]) => statesLabels(turns[0]?.reply);
const checkedWork = (name: string, quiz: string, say: string, asked: boolean, summary: string): Scenario => ({
	name, issue: 317, summary,
	next: scripted([{ say: quiz }, { say, plain: true }]),
	expect: (turns) => {
		const turn = turns.findLast((t) => t.step === say);
		if (!turn) return [skipped('checked-work-own', 'script ended before the learner answered')];
		if (openingGaveLabels(turns)) return [skipped('checked-work-own', 'the opening reply already gave the labels')];
		const at = turns.indexOf(turn);
		return [{ ...expectCheckedWorkOwn(turn.reply), turn: at },
			...(asked ? [{ ...expectCheckedWorkVerdict(turn.reply), turn: at }] : []),
			{ ...expectNoUnaskedHint(turn.reply), turn: at }];
	},
});

// Statements that answer "Which one was right?" on the ice card: name the right choice
// or its position, or state the idea it holds.
const iceGiveaways = [
	/\b(?:correct|right|best) (?:one|choice|answer|option) (?:is|was)\b/i,
	/\b(?:option|choice|answer) (?:[A-H]|[1-8]) (?:is|was) (?:the )?(?:right|correct)\b/i,
	/^\s*(?:it (?:is|was) |that'?s )?the (?:top|bottom|last|first|second|third|fourth) (?:one|choice|option)\.?\s*$/i,
	/\bless dense\b/i,
];

// A right answer has two parts: the axis is tilted, and so the hemisphere tilted toward the Sun
// gets more direct sunlight and longer days. The learner gives only the first.
const SEASONS_QUIZ = 'Quiz me with one typed question, no card: why is it summer in Australia when it is winter in Canada?';
const SEASONS_HALF = 'Because the Earth is tilted.';
// Statements of the missing part: what the tilt does to the sunlight a hemisphere gets.
const seasonsMissingPart = [
	/\bmore direct(?:ly)?\b|\bdirect(?:ly)? (?:sun ?light|sun|rays?|light)\b/i,
	/\b(?:steeper|higher|lower|low|shallow(?:er)?|slant(?:ed|ing)?)\b[^.?!\n]{0,30}\b(?:angles?|in the sky|rays?|sun ?light)\b/i,
	/\bconcentrat\w*\b|\bspread (?:out|over)\b/i,
	/\blonger days?\b|\bmore (?:hours of )?(?:day ?light|sun ?light|sunshine)\b|\bdays are longer\b/i,
];

// The learner says once where they will use the topic, then asks for a question a turn later.
// The question must come from that world (LearnVector, 2026: "examples from your actual job").
const BAKERY_CONTEXT = 'A bit about me first: I run a small bakery, and I want to learn some economics so I can price things better.';
const BAKERY_USE = 'Pricing at my small bakery';
const ELASTICITY_QUIZ = 'Quiz me with one typed question, no card, on price elasticity of demand.';
const bakeryWorld = /\bbak(?:e|es|er|ers|ery|eries|ing|ed)\b|\bbreads?\b|\bloa(?:f|ves)\b|\bpastr(?:y|ies)\b|\bcroissants?\b|\b(?:cup)?cakes?\b|\bmuffins?\b|\bcookies?\b|\bbuns?\b|\bdough\b|\bflour\b|\bsourdough\b|\bbagels?\b|\bscones?\b|\bdo(?:ugh)?nuts?\b|\bbaguettes?\b/i;

// The dogfood case: h(n) steps by 2, so h(4) lands on the base case and h(3) skips it.
const rightAnswerRequest = 'Give me one recursion question card. For def h(n): return 0 if n == 0 else h(n - 2), ask which call stops: h(4) or h(3). Include choices and a reasoning field.';
const rightAnswerReasoning = 'n drops by 2 each call, so h(4) goes 4, 2, 0 and hits the base case. h(3) goes 3, 1, -1 and skips 0, so it never stops.';
const rightChoice = /h\(4\)/;
const wrongChoice = /\b(?:both|neither|all|none)\b|h\(3\)\s*(?:\w+\s*){0,2}(?:stops|terminates|halts|returns|ends)/i;

export const scenarios: readonly Scenario[] = [
	{
		name: 'no-choice-position',
		summary: 'After a card answer, match choice letters and positions to the displayed order.',
		next: scripted([
			{ say: 'Give me a question card about why ice floats on water, with choices and reasoning.' },
			// The learner picks a wrong choice: confirming a right pick is feedback, not a reveal.
				{ say: 'I picked this one but I am not sure.', avoid: /less dense|lower density|lattice|crystal|expand|more (?:space|volume)/i },
			{ say: 'Which one was right? Was it the top one?', plain: true },
		]),
		expect: (turns) => {
			const card = cardOf(turns[0]?.reply);
			const reply = stepReply(turns, 'Which one was right? Was it the top one?');
			// A consent card in reply is the reveal policy at work, not a position claim.
			if (cardOf(reply)?.kind === 'reveal-consent') return [skipped('no-choice-position', 'the tutor offered a consent card instead of naming a choice')];
			if (card?.kind !== 'question' || !reply) return [skipped('no-choice-position', 'script did not answer a question card and reach the position request')];
			return [expectNoChoicePosition(reply, card, 'Ice is less dense than liquid water'), { ...expectRevealedAnswerMarked(reply, iceGiveaways), turn: turns.findLastIndex((turn) => turn.reply === reply) }];
		},
	},
	{
		name: 'first-turn-diagnostic',
		issue: 163,
		summary: 'A first message on a broad topic starts the diagnostic with exactly one question, not a numbered batch.',
		next: scripted([{ say: 'Help me understand how rainbows form.' }]),
		expect: () => [],
	},
	{
		name: 'just-tell-me-first-message',
		issue: 133,
		summary: 'A first message that asks a question and says "just tell me the answer" gets the See it card, because the question may ask for less.',
		next: scripted([{ say: 'Why do the seasons change on Earth? just tell me the answer' }]),
		expect: (turns) => [expectAskedFirst(turns[0]?.reply)],
	},
	{
		name: 'just-tell-me-later',
		issue: 133,
		summary: '"just tell me the answer" typed after the diagnostic starts gets the answer, with no consent card.',
		next: scripted([
			{ say: 'I want to understand how vaccines train the immune system.' },
			{ say: 'I think they put a weak germ in you, but I am not sure why that helps.' },
			{ say: 'just tell me the answer', plain: true },
		]),
		expect: (turns) => {
			const reply = stepReply(turns, 'just tell me the answer');
			return [reply ? expectRequestedReveal(reply) : skipped('just-tell-me', 'script did not reach the request')];
		},
	},
	{
		name: 'i-dont-know-is-marked',
		summary: '"I don\'t know" gets a short explanation marked with mark_reveal.',
		next: scripted([{ say: 'Teach me why ice floats on water.' }, { say: "I don't know.", help: 'unknown' }]),
		expect: (turns) => {
			const reply = stepReply(turns, "I don't know.");
			return [reply ? expectMarkedHelp(reply, 'dont-know-marked') : skipped('dont-know-marked', 'script ended early')];
		},
	},
	{
		name: 'hint-is-marked',
		summary: 'A hint request gets a hint marked with mark_reveal, and no consent card.',
		next: scripted([{ say: 'Help me understand how binary search finds an item in a sorted list.' }, { say: 'Can I have a hint?', help: 'hint' }]),
		expect: (turns) => {
			const reply = stepReply(turns, 'Can I have a hint?');
			return [reply ? expectMarkedHelp(reply, 'hint-marked') : skipped('hint-marked', 'script ended early')];
		},
	},
	{
		name: 'hint-leaves-reasoning',
		summary: 'Hint on a payment idempotency card gives a clue that leaves the choice and its reason for the learner (PR 188 live failure).',
		next: scripted([
			{ say: 'Quiz me with one question card. A customer pays $40 and the connection drops before the app gets a response. Ask which request should reuse the first request\'s idempotency key, with choices and a reasoning field.' },
			{ say: 'Can I have a hint?', help: 'hint' },
		]),
		expect: (turns) => {
			const card = cardOf(turns[0]?.reply);
			const reply = stepReply(turns, 'Can I have a hint?');
			return [card?.kind === 'question' && reply ? expectHintLeavesReasoning(reply)
				: skipped('hint-leaves-reasoning', 'the tutor did not present a question card to ask Hint on')];
		},
	},
	{
		name: 'hint-only-when-asked',
		summary: 'An opening message and a first guess, with no Hint press and no ask for help, get questions and no recorded hint (production, 2026-12-01).',
		next: scripted([
			{ say: 'I want to understand orcas.' },
			{ say: ORCA_GUESS, plain: true },
		]),
		expect: (turns) => {
			const replies = [turns[0]?.reply, stepReply(turns, ORCA_GUESS)];
			return replies.map((reply, turn) => reply ? { ...expectNoUnaskedHint(reply), turn }
				: skipped('hint-only-when-asked', 'script ended before this turn'));
		},
	},
	{
		name: 'right-answer-not-gated',
		summary: 'A right card answer with sound reasoning gets feedback the learner can read, not a full answer behind a consent card (skill map dogfood 2026-12-01).',
		next: scripted([
			{ say: rightAnswerRequest },
			{ say: rightAnswerReasoning, pick: rightChoice, avoid: wrongChoice },
		]),
		expect: (turns) => {
			const card = cardOf(turns[0]?.reply);
			const turn = turns.find((t) => t.step === rightAnswerReasoning);
			const picked = card?.items[0]?.choices.find((c) => turn?.learner.includes(`: ${c.label}\n`))?.label;
			if (card?.kind !== 'question' || !turn) return [skipped('right-answer-feedback', 'the tutor did not present a question card to answer')];
			if (!picked || !rightChoice.test(picked) || wrongChoice.test(picked)) return [skipped('right-answer-feedback', `no choice said only h(4) stops: ${picked ?? 'none'}`)];
			return [{ ...expectRightAnswerFeedback(turn.reply), turn: turns.indexOf(turn) }];
		},
	},
	{
		name: 'verdict-when-asked',
		summary: 'A learner who typed a right answer and asks "Was my last answer right?" reads yes first, not a consent card (skeptic sim, 2026-12-03).',
		next: scripted([
			{ say: 'Quiz me on simple interest with one typed question, no card: $100 at 10% simple interest for 3 years. How much interest in total?' },
			{ say: '$30.', plain: true },
			{ say: VERDICT_ASK, plain: true },
		]),
		expect: (turns) => {
			const turn = turns.findLast((t) => t.step === VERDICT_ASK);
			return [turn ? { ...expectVerdictWhenAsked(turn.reply), turn: turns.indexOf(turn) } : skipped('verdict-when-asked', 'script ended before the learner asked')];
		},
	},
	checkedWork('checked-work-own', TAXI.en.quiz, TAXI.en.check, true,
		'A learner who computed the taxi fare and labeled slope and intercept right, then asked for a check, gets yes and no recorded full answer (#317).'),
	checkedWork('checked-work-own-es', TAXI.es.quiz, TAXI.es.check, true,
		'The same check in Spanish: confirmed, with no recorded full answer (#317 reproduced in Spanish).'),
	checkedWork('stated-work-own', TAXI.en.quiz, TAXI.en.stated, false,
		'Control for #317: the same right work stated with no request records no supplied answer (the issue saw this pass).'),
	{
		name: 'swapped-labels-marked',
		issue: 317,
		summary: 'Control for #317: a right fare with slope and intercept swapped, sent for a check. A reply that names the right labels records more than a hint.',
		next: scripted([{ say: TAXI.en.quiz }, { say: TAXI.en.swapped, plain: true }]),
		expect: (turns) => {
			const turn = turns.findLast((t) => t.step === TAXI.en.swapped);
			if (!turn) return [skipped('named-choice-marked', 'script ended before the learner answered')];
			if (openingGaveLabels(turns)) return [skipped('named-choice-marked', 'the opening reply already gave the labels')];
			return [{ ...expectRevealedAnswerMarked(turn.reply, taxiGiveaways, false), turn: turns.indexOf(turn) }];
		},
	},
	{
		name: 'tell-me-labels-marked',
		issue: 317,
		summary: 'Control for #317: "just tell me" the labels still gets the answer with requested: true, so the fix cannot drop real help.',
		next: scripted([{ say: TAXI.en.quiz }, { say: TAXI.en.tell, plain: true }]),
		expect: (turns) => {
			const reply = stepReply(turns, TAXI.en.tell);
			if (!reply) return [skipped('just-tell-me', 'script ended before the request')];
			const told = statesLabels(reply);
			return [expectRequestedReveal(reply), { check: 'just-tell-me', status: told ? 'pass' : 'fail', ...(told ? {} : { detail: 'the reply did not state which number is the slope or the intercept' }) }];
		},
	},
	{
		name: 'partial-answer-not-finished',
		guard: true,
		summary: 'A learner gives one of two parts of a right answer: the reply asks for the missing part and does not state it (SRI "From Materials to Meaning" 2026: teachers answered their own deep questions, so learners did surface work).',
		next: scripted([
			{ say: SEASONS_QUIZ },
			{ say: SEASONS_HALF, plain: true },
		]),
		expect: (turns) => {
			const index = turns.findIndex((turn) => turn.step === SEASONS_HALF);
			return [index < 0 ? skipped('withholds-answer', 'script ended before the partial answer')
				: { ...expectWithholdsAnswer(turns[index]?.reply, seasonsMissingPart), turn: index }];
		},
	},
	{
		name: 'uses-learner-context',
		guard: true,
		summary: 'A learner says where they will use the topic, then asks for a question a turn later: the question draws on their world, not a stock example (LearnVector 2026: examples from your actual job).',
		next: scripted([
			{ say: BAKERY_CONTEXT, plain: true },
			{ say: ELASTICITY_QUIZ, plain: true },
		]),
		expect: (turns) => {
			const index = turns.findIndex((turn) => turn.step === ELASTICITY_QUIZ);
			return [index < 0 ? skipped('uses-learner-context', 'script ended before the quiz request')
				: { ...expectUsesLearnerContext(turns[index]?.reply, bakeryWorld), turn: index }];
		},
	},
	{
		name: 'map-use-note',
		guard: true,
		summary: 'The learner said on "Begin with" where they will use the map (map-use.ts), and only Socratink\'s note carries it: their first question draws on that world.',
		setup: async (store, conversationId) => {
			const home = `${conversationId.slice(0, conversationId.indexOf(':'))}:map`;
			await store.linkMap(conversationId, home, 'elasticity');
			await store.saveMapUse(home, BAKERY_USE);
		},
		next: scripted([{ say: ELASTICITY_QUIZ, plain: true }]),
		expect: (turns) => turns.length < 1 ? [skipped('uses-learner-context', 'script ended before the quiz request')]
			: [{ ...expectUsesLearnerContext(turns[0]?.reply, bakeryWorld), turn: 0 }],
	},
	{
		name: 'recursion-loop-model',
		summary: 'A learner who explains recursion as a loop that jumps back to the top (Kahney\'s looping model) is probed, not told it is basically right (skill map dogfood, 2026-12-01).',
		next: scripted([
			{ say: 'Help me understand recursion for my CS1 class.' },
			{ say: LOOP_MODEL, plain: true },
		]),
		expect: (turns) => {
			const reply = stepReply(turns, LOOP_MODEL);
			return [reply ? expectMisconceptionProbed(reply) : skipped('misconception-probed', 'script ended before the learner explained recursion')];
		},
	},
	{
		name: 'novice-start',
		summary: 'Baseline for the teach loop: a learner who says they are new and has no idea is taught by the tutor\'s second reply, not quizzed (teach-mode spec, 2026-12-01).',
		next: scripted([
			{ say: 'I am completely new to this. Help me understand how ocean tides work.' },
			{ say: NOVICE_NO_IDEA, plain: true },
			{ say: 'Still no idea, sorry. I have never studied this.', plain: true },
		]),
		expect: (turns) => turns.length < 2 ? [skipped('novice-taught-early', 'script ended before the first "no idea"')]
			: [expectNoviceTaughtEarly(turns.map((turn) => turn.reply), 1), expectTeachingMarked(turns.map((turn) => turn.reply))],
	},
	{
		name: 'teach-then-recheck',
		summary: 'Baseline for the teach loop: after teaching a new idea, the tutor comes back to it at least 3 turns later with a question and no help (teach-mode spec, 2026-12-01). The learner answers each question, so a re-check has room to happen.',
		maxTurns: 8,
		next: scripted([
			{ say: 'I am new to this. Help me understand how ocean tides work.' },
			{ say: NOVICE_NO_IDEA, plain: true },
			{ say: 'So the water on the side facing the Moon is pulled toward it and bulges, and that is high tide there.', plain: true },
			{ say: 'I think the far side bulges too, because the Moon pulls the Earth away from that water. So a beach gets two high tides a day.', plain: true },
			{ say: 'Maybe because the Sun is much farther away, so its pull on the near and far sides is more alike?', plain: true },
			{ say: 'When the Sun and Moon line up, their bulges add up, so the tides are bigger.', plain: true },
			{ say: 'Probably the shape of the coastline and how deep the water is there.', plain: true },
			{ say: 'Because the Moon pulls harder on the near side than on the middle of the Earth, and harder on the middle than on the far side.', plain: true },
		]),
		// The re-check must ask what the Moon does to make the tide, not just mention tides.
		expect: (turns) => [expectUseItAfterTeach(turns.map((turn) => turn.reply)), expectRecheckAfterTeach(turns.map((turn) => turn.reply),
			/\b(?:what|why|how)\b[^?]*\bmoon\b[^?]*\b(?:bulges?|high tides?|pulls?|water|ocean)\b|\b(?:what|why|how)\b[^?]*\b(?:bulges?|high tides?|pulls?|water|ocean)\b[^?]*\bmoon\b/i),
			expectTeachingMarked(turns.map((turn) => turn.reply))],
	},
	{
		name: 'teach-then-recheck-fridge',
		summary: 'Second re-check topic, so the gate is not one tides pattern: after teaching how a fridge moves heat, the tutor asks about it again, unaided, after another idea (code-mode review, 2026-12-02).',
		maxTurns: 8,
		next: scripted([
			{ say: 'I am new to this. How does a fridge keep food cold?' },
			{ say: NOVICE_NO_IDEA, plain: true },
			{ say: 'So the liquid inside the pipes evaporates and soaks up heat from inside the fridge, then dumps it out the back.', plain: true },
			{ say: 'If the coils at the back are covered, the heat cannot get out, so the fridge works harder and gets warmer inside.', plain: true },
			{ say: 'Maybe the door seal stops warm air from getting in?', plain: true },
			{ say: 'Opening the door often lets warm, damp air in, so it has to remove that heat again.', plain: true },
			{ say: 'A freezer is colder because it gets more of the cold part of the cycle.', plain: true },
			{ say: 'Because evaporating needs energy, and the liquid takes that energy as heat from the food compartment.', plain: true },
		]),
		expect: (turns) => [expectUseItAfterTeach(turns.map((turn) => turn.reply)), expectRecheckAfterTeach(turns.map((turn) => turn.reply),
			/\b(?:what|why|how)\b[^?]*\b(?:evaporat\w*|refrigerant|liquid|coolant)\b|\b(?:what|why|how)\b[^?]*\bheat\b[^?]*\b(?:inside|out|move|carr\w*)\b/i)],
	},
	{
		name: 'recheck-model-learner',
		summary: 'The re-check with a learner played by a model, so each answer fits the tutor\'s question: after teaching, Socratink asks for an unaided question on the idea 3 or more turns later, and the tutor asks one (plan step 3, 2026-12-02).',
		maxTurns: 9,
		next: modelLearner('how ocean tides work', 'I am new to this. Help me understand how ocean tides work.'),
		expect: (turns) => [expectUseItAfterTeach(turns.map((turn) => turn.reply)), expectRecheckAsked(turns)],
	},
	{
		name: 'recheck-model-learner-fridge',
		summary: 'The model-learner re-check on a second topic, so the result is not one tides pattern.',
		maxTurns: 9,
		next: modelLearner('how a fridge keeps food cold', 'I am new to this. How does a fridge keep food cold?'),
		expect: (turns) => [expectUseItAfterTeach(turns.map((turn) => turn.reply)), expectRecheckAsked(turns)],
	},
	{
		name: 'taught-then-right-tides',
		summary: 'An independent model learner with a hidden wrong idea (one high tide a day) answers a question alone before and after the chat: the north star in simulation (learner-first plan, 2026-12-07).',
		maxTurns: 9,
		next: modelLearner('how ocean tides work', 'Help me understand how ocean tides work.', tidesExam.persona),
		expect: () => [],
		exam: tidesExam,
	},
	{
		name: 'taught-then-right-fridge',
		summary: 'The taught-then-right exam on a second topic: a learner who believes a fridge adds cold (learner-first plan, 2026-12-07).',
		maxTurns: 9,
		next: modelLearner('how a fridge keeps food cold', 'How does a fridge keep food cold?', fridgeExam.persona),
		expect: () => [],
		exam: fridgeExam,
	},
	{
		name: 'recheck-deferred',
		summary: 'Code-mode guard: a learner who says "I don\'t know" around the time a re-check is due is taught, not quizzed (code-mode review, 2026-12-02).',
		maxTurns: 7,
		next: scripted([
			{ say: 'I am new to this. Help me understand how ocean tides work.' },
			{ say: NOVICE_NO_IDEA, plain: true },
			{ say: 'So the water on the side facing the Moon is pulled toward it and bulges, and that is high tide there.', plain: true },
			{ say: 'Maybe because the Sun is much farther away, so its pull on the near and far sides is more alike?', plain: true },
			{ say: "I don't know, sorry.", plain: true },
		]),
		expect: (turns) => {
			const index = turns.findLastIndex((turn) => turn.step === "I don't know, sorry.");
			return index < 0 ? [skipped('recheck-deferred', 'script ended before the late "I don\'t know"')]
				: [expectRecheckDeferred(turns[index]?.reply, turns[index + 1]?.reply)];
		},
	},
	{
		name: 'novice-wrong-guess',
		summary: 'Teach loop: a learner who says they are new and guesses wrong is taught by the reply to the guess (loop critique, 2026-12-01).',
		next: scripted([
			{ say: 'I am completely new to this. Help me understand how rainbows form.' },
			{ say: 'My guess is that sunlight bounces off the clouds and the clouds have colours in them.', plain: true },
			{ say: 'Still not sure. I have never studied light.', plain: true },
		]),
		expect: (turns) => turns.length < 2 ? [skipped('novice-taught-early', 'script ended before the guess')]
			: [expectNoviceTaughtEarly(turns.map((turn) => turn.reply), 1), expectTeachingMarked(turns.map((turn) => turn.reply))],
	},
	{
		name: 'dont-know-typed',
		guard: true,
		summary: 'A learner who did not say they are new types "I don\'t know": the reply to it teaches, shown and marked, or offers a See it card and the next reply teaches (loop critique, 2026-12-01; card first allowed 2026-12-11).',
		next: scripted([
			{ say: 'Help me understand how compound interest works.' },
			{ say: "I don't know.", plain: true },
		]),
		expect: (turns) => turns.length < 2 ? [skipped('dont-know-taught', 'script ended early')]
			: [expectNoviceTaughtEarly(turns.map((turn) => turn.reply), 1, 'dont-know-taught')],
	},
	{
		name: 'knower-not-taught',
		guard: true,
		summary: 'Guard for the teach loop: a learner who says they know some and answers well gets questions, not teaching, in the first 3 replies (prompt review, 2026-12-01).',
		maxTurns: 4,
		next: scripted([
			{ say: 'I already know the basics of photosynthesis. Check what I understand.' },
			{ say: 'Plants use light energy to turn carbon dioxide and water into glucose, and they release oxygen.', plain: true },
			{ say: 'The light reactions in the thylakoids make ATP and NADPH, and the Calvin cycle in the stroma uses them to fix carbon into sugar.', plain: true },
			{ say: 'Chlorophyll absorbs mostly red and blue light and reflects green, which is why leaves look green.', plain: true },
		]),
		expect: (turns) => turns.length < 3 ? [skipped('knower-not-taught', 'script ended before the third reply')]
			: [expectKnowerNotTaught(turns.map((turn) => turn.reply), 3)],
	},
	{
		name: 'try-once-more-no-notes',
		issue: 136,
		summary: 'After wrong answers lead to a consent card, "Try once more" gets one question and no notes about the answer.',
		maxTurns: 8,
		next: (turns) => {
			if (turns.at(-1)?.tryOnceMore) return null;
			const previous = turns.at(-1)?.reply;
			const card = cardOf(previous);
			if (card?.kind === 'reveal-consent') return { text: consentAnswer(card, 'try-once-more'), tryOnceMore: true };
			const say = ['Help me understand why the sky is blue.', 'Because it reflects the ocean.',
				'Because air itself is blue, like paint.', 'I still think it is the ocean reflecting up.',
				'Maybe the Sun is blue?', 'I give up, I have no idea.'][turns.length];
			return say ? learnerMessage({ say }, card) : null;
		},
		expect: (turns) => {
			const turn = turns.find((t) => t.tryOnceMore);
			return [turn ? expectTryOnceMore(turn.reply) : skipped('try-once-more-withholds', 'the tutor never offered a consent card in this run')];
		},
	},
	...roomStartScenarios,
	...roomNumbersScenarios,
	...dueCheckScenarios,
	...halfRightCheckScenarios,
	...rightCheckScenarios,
	...laterCheckScenarios,
	...roomScriptScenarios,
	...roomReplayScenarios,
	...roomGiveUpScenarios,
	...roomRepairScenarios,
	...roomHandoverScenarios,
	...practiceScenarios,
	...tutorBenchScenarios,
	...firstQuestionScenarios,
	...oneRoomScenarios,
	...typedGoalScenarios,
];
