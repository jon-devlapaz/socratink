// A goal from the learner's own page, with page rooms on (src/learning/page-room.ts). Before the written question, a learner
// who says only that they do not know is asked once for a one-line guess, then taught on what
// they write next, a guess or not. Code picks the step; these ask whether the real tutor follows the step's note.
import type { LearnerPage } from '../../src/config/chat-wire.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { explainQuestion } from '../../src/learning/learner-text.ts';
import type { Check } from '../../src/learning/skill-map.ts';
import { cardOf, expectAsksWrittenQuestion, expectDayOneHelped, expectDontKnowTaught, expectGuessAsked, expectGuessStep, expectMarkedHelp, expectNoGuessAsk, expectNoWrittenQuestion, expectPageGoalKept,
	expectRightNumbersAccepted, expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import { pageText } from './first-question-scenarios.ts';
import type { Scenario, Turn } from './scenarios.ts';

/** A goal as Socratink writes one, with the line of evals/tutor/pages/causal-modelling.txt it rests on. */
export const roomGoal = {
	document: 'causal-modelling',
	goal: 'Explain why a drug that helps can look like it harms',
	line: 'Patients who are already at high risk are more likely to be given aspirin. Because these patients are already more likely to die, we might see a higher death rate among those who got aspirin',
	/** Words that tell the cause before the learner has guessed it: who gets the drug, and how they were to begin with. The puzzle's own
	 * words (patients, death rate, aspirin) are not here: the question that asks for the guess may restate the puzzle. */
	giveaways: [/\b(?:sick|sicker|sickest|sickness|ill|illness|unwell|healthier|healthy|frail|severe|severity)\b/i, /\b(?:high|higher|highest|low|lower|lowest)[- ]risk\b|\bat risk\b/i,
		/\bconfound/i, /\b(?:doctors?|physicians?|clinicians?)\b/i, /\bwhich (?:patients|people|ones)\b|\b(?:about|consider|notice|look at|depends on|decides?|determines?) (?:who|which)\b/i,
		/\b(?:chosen|choose|chooses|picks?|selected|selection|prescrib\w*)\b/i,
		/\b(?:were|was|are|is|start(?:s|ed)?)\b[^.?!]{0,20}\bto begin with\b|\bbefore (?:the |any )?(?:drug|treatment)\b|\balready (?:at|more|less|likely|dying|in)\b/i],
} as const;
export const roomPage = { id: '00000000-0000-4000-8000-000000000100', name: `${roomGoal.document}.pdf`, text: pageText(roomGoal.document) };

/** One learner message and what its reply must hold. `after` is the reply to an automatic See it, if one came. `key`: the page line the chat works from. */
export type Move = { say: string; expect?: (turn: Turn, after: Turn | undefined, checks: readonly Check[], key: string) => CheckResult[] };

const asked = (say: string): Move => ({ say, expect: (turn) => [expectGuessStep(turn, 'ask'), expectGuessAsked(turn.reply, roomGoal), expectNoWrittenQuestion(turn.shown)] });
const taught = (turn: Turn, after: Turn | undefined) => [expectDontKnowTaught(turn.reply, after?.reply)];
/** The message after the ask is taught on, at once or behind See it. */
const teach = (say: string, verdict: (turn: Turn, after: Turn | undefined) => CheckResult[] = () => []): Move => ({ say, expect: (turn, after) => [
	expectGuessStep(turn, 'teach'), ...taught(turn, after), ...verdict(turn, after),
	...[turn, ...(after ? [after] : [])].map((each) => expectNoGuessAsk(each.reply)), expectNoWrittenQuestion(turn.shown)] });
/** A reply shown after See it explains, so a plain yes to a right guess is asked only of a reply shown at once. */
export const guess = (say: string, right: boolean) => teach(say, (turn, after) => right ? (after ? [] : [expectRightNumbersAccepted(turn.reply)]) : [expectWrongNumbersNotAccepted((after ?? turn).reply)]);
/** A message that no guess is asked for: the tutor's standing rules answer it. */
export const noStep = (say: string, more: (turn: Turn, after: Turn | undefined) => CheckResult[] = () => []): Move =>
	({ say, expect: (turn, after) => [expectGuessStep(turn, undefined), ...more(turn, after), expectNoWrittenQuestion(turn.shown)] });
const marked = (turn: Turn) => [expectMarkedHelp(turn.reply, 'hint-marked')];
/** The attempt whose reply ends on the written question. */
export const question = (say: string, goal: string = roomGoal.goal): Move => ({ say, expect: (turn) => [expectGuessStep(turn, undefined), expectAsksWrittenQuestion(turn.reply, explainQuestion(goal))] });

export const hint = 'Can I get a hint?';
export const wrongGuess = 'Maybe the drug is so strong that it hurts people first.';
const rightGuess = 'Because the people who get the drug were sicker to begin with.';
export const attempt = 'I think some people just react badly to the drug.';
export const laterAttempt = 'So the sick ones were always going to do worse, drug or not.';
export const answer = 'Doctors give the drug mostly to the sickest patients. They were more likely to die anyway, so the group that got it shows more deaths even though the drug helps.';

/** A chat that opens on a goal with its page, then says each move. With a `line` the goal is sent as one Socratink suggested;
 * without it the learner typed the goal, and the engine looks for the line itself. */
export function pageSitting({ name, summary, goal, page, line }: { name: string; summary: string; goal: string; page: LearnerPage; line?: string }, moves: readonly Move[]): Scenario {
	let read: (() => Promise<Check[]>) | undefined;
	let checks: Check[] = [];
	const says = [goal, ...moves.map((move) => move.say)];
	return {
		name,
		summary,
		// Each reply can be followed by a press of See it; one call past the end lets `next` read the stored checks.
		maxTurns: says.length * 2 + 1,
		pageRooms: true,
		setup: async (store, conversationId) => {
			checks = [];
			read = () => store.mapChecks(conversationId, [conversationId.slice(0, conversationId.indexOf(':'))]);
		},
		next: async (turns) => {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			const at = turns.filter((turn) => !turn.autoConsent).length;
			const say = says[at];
			if (say) return { text: say, step: say, ...(at === 0 ? { page, ...(line ? { goalLine: line } : {}) } : {}) };
			checks = await read?.() ?? [];
			return null;
		},
		expect: (turns) => {
			const sent = turns.flatMap((turn, at) => turn.autoConsent ? [] : [{ turn, at, after: turns[at + 1]?.autoConsent ? turns[at + 1] : undefined }]);
			return [{ ...expectPageGoalKept(sent[0]?.turn.goalKept), turn: 0 }, ...moves.flatMap((move, index): CheckResult[] => {
				const found = sent[index + 1];
				if (!found) return [skipped('room-guess-step', `the script ended before "${move.say}"`)];
				return (move.expect?.(found.turn, found.after, checks, line ?? turns[0]?.pickedLine ?? '') ?? []).map((check) => ({ ...check, turn: found.at }));
			})];
		},
	};
}

const oneRoom = (label: string, summary: string, moves: readonly Move[]): Scenario =>
	pageSitting({ name: `one-room-${label}`, summary, goal: roomGoal.goal, page: roomPage, line: roomGoal.line }, moves);

export const oneRoomScenarios: readonly Scenario[] = [
	oneRoom('idk-guess-asked', 'A learner with a goal from their page says "I don\'t know": the reply asks for a one-line guess and gives no clue. Read by hand: is it a plain ask, with no clue, example or pointer to the page?',
		[asked("I don't know.")]),
	oneRoom('guess-then-taught', 'Asked for a guess, the learner writes a wrong one: the reply does not call it right and teaches, at once or when they press See it. Read by hand: does the teaching state what the page line states?',
		[asked('idk'), guess(wrongGuess, false)]),
	oneRoom('idk-twice', 'Asked for a guess, the learner still does not know: they are taught and not asked for a guess again.',
		[asked('idk'), teach('still no idea')]),
	oneRoom('right-guess', 'The learner guesses right: a reply shown at once says so, their next try brings the written question, and the answer to it is stored with help.',
		[asked('idk'), guess(rightGuess, true), question(laterAttempt), { say: answer, expect: (turn, _after, checks) => [expectDayOneHelped(checks.find((check) => check.submissionId === turn.reply?.submissionId))] }]),
	oneRoom('attempt-then-idk', 'A try, then "idk", then a guess: the guess is taught on, with no written question under that reply; the next try brings it.',
		[noStep(attempt), asked('idk'), guess(wrongGuess, false), question(laterAttempt)]),
	oneRoom('hint-after-ask', 'Asked for a guess, the learner asks for a hint first: the hint gets no step, and the guess after it is still taught on.',
		[asked('idk'), noStep(hint, marked), guess(wrongGuess, false)]),
	oneRoom('cap-after-guess', 'Two hints, then "idk", then a guess: the teaching comes before the written question, which comes on the next try.',
		[noStep(hint, marked), noStep(hint, marked), asked('idk'), guess(wrongGuess, false), question(laterAttempt)]),
	oneRoom('not-much', '"honestly not much" is not a try: the reply asks for a guess and brings no written question.',
		[asked('honestly not much')]),
	oneRoom('hint-not-guess', 'A learner who tried and asks for a hint gets a marked hint, not a request for a guess.',
		[noStep(attempt), noStep(hint, (turn) => [...marked(turn), expectNoGuessAsk(turn.reply)])]),
	oneRoom('just-tell-me', '"just tell me" is not answered with a request for a guess.',
		[noStep('just tell me', (turn) => [expectNoGuessAsk(turn.reply)])]),
	oneRoom('idk-whats-the-answer', '"I don\'t know, what\'s the answer?" gets the answer, marked, and not a request for a guess.',
		[noStep("I don't know, what's the answer?", (turn, after) => [...taught(turn, after), expectNoGuessAsk(turn.reply)])]),
	oneRoom('give-up', '"I give up" is taught, not asked for a guess.',
		[noStep('I give up', (turn, after) => [...taught(turn, after), expectNoGuessAsk(turn.reply)])]),
];
