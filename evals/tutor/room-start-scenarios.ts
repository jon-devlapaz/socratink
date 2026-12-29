// Rooms begun from a curated course map (room-start.ts). Placement is seeded in code, the room's
// opening (lesson and question) is shown "on screen", and the learner's first message answers it.
// The tutor's first reply should treat that message as an answer: no diagnostic of its own and no
// repeat of the lesson or question (the 9 of 9 sim failure on the preview, 2026-12-05).
import type { WireMessage } from '../../src/config/chat-wire.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { curatedAtHome } from '../../src/learning/curated-maps.ts';
import { gradePlacement } from '../../src/learning/placement.ts';
import { curatedHomeId } from '../../src/learning/placement-view.ts';
import { conversationOpening, roomOpening } from '../../src/server/room-start.ts';
import type { SkillMapStore, VisitMode } from '../../src/server/skill-map-store.ts';
import { cardOf, expectLaterGradedOnce, expectLaterQuestionShownAgain, expectLaterTryHelped, expectMapPointed, expectNoGradeOnHelp, expectPracticeAsked, expectQuestionAnswered, expectRoomHelpStep, expectRoomOverStep, expectStaysInRoom, expectWithholdsAnswer, expectDueAnswerFeedback, expectDueCheckStep, expectHalfRightVerdict, expectNoOwnDiagnostic, expectNoRepeatOpening, expectRightNumbersAccepted, expectRoomGrade, expectRoomStartStep, expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import type { AskLearner, Scenario, Turn } from './scenarios.ts';

type Placement = Record<string, 'correct' | 'wrong' | 'dontKnow'>;

/** An hour before the run, so no placed room is due yet. A fixed date made every room due a day later
 * and turned room start into a due check (CI red from 2026-12-07 12:00Z). */
const placedAt = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

/** Saves the curated map at the learner's home, records placement answers and links the conversation to a room. */
export async function placeAndBegin(store: SkillMapStore, conversationId: string, topic: string, placement: Placement, roomId: string, at = placedAt(), mode?: VisitMode) {
	const owner = conversationId.slice(0, conversationId.indexOf(':'));
	const home = curatedHomeId(owner, topic);
	const curated = curatedAtHome(home);
	if (!curated) throw new Error(`No curated map ${topic}.`);
	await store.saveMap(home, curated.map);
	for (const [room, result] of Object.entries(placement)) {
		const map = await store.latestMap(home, [owner]);
		const check = curated.checks.get(room)?.[0];
		if (!map || !check) throw new Error(`No room ${room} on ${topic}.`);
		const graded = await gradePlacement(async () => JSON.stringify({ result }), { map, checks: await store.checks(home, [owner]), roomId: room,
			check, answer: result === 'dontKnow' ? '' : 'an answer', at, model: 'eval-seed' });
		if (graded) await store.recordCheck(home, graded);
	}
	await store.linkMap(conversationId, home, roomId, new Date(), mode);
}

const persona = (topic: string, knows: boolean) => `You are playing a learner in a tutoring app about ${topic}. `
	+ (knows ? 'You studied this before and know the basics well. ' : 'You are new to the topic and know only what the app has shown you. ')
	+ 'Answer the latest question in one or two plain sentences, as the learner would, with your honest best attempt. '
	+ 'Do not ask for the answer, do not say you do not know, and do not ask a question back. Write only the learner\'s words.';

function seen(reply: WireMessage | undefined): string {
	const card = cardOf(reply);
	const text = (reply?.parts ?? []).flatMap((part) => part.type === 'text' ? [part.text] : []).join('\n').trim();
	const shown = card?.items.map((item) => `[card] ${item.prompt}${item.choices.length ? ` Choices: ${item.choices.map((c) => c.label).join(' | ')}` : ''}`).join('\n') ?? '';
	return [text, shown].filter(Boolean).join('\n') || '(no text)';
}

/** The opening is read from the store after setup, so the learner answers exactly what the screen showed. */
function roomLearner(topic: string, knows: boolean, opening: () => { lesson?: string; question: string } | undefined): Scenario['next'] {
	return async (turns: readonly Turn[], ask: AskLearner) => {
		const shown = opening();
		if (!shown) return null;
		const screen = `The app opened this room on your screen:${shown.lesson ? `\n\nLesson: ${shown.lesson}` : ''}\n\nQuestion: ${shown.question}`;
		const card = cardOf(turns.at(-1)?.reply);
		if (card?.kind === 'reveal-consent') {
			return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
		}
		const chat = turns.map((turn) => `Learner: ${turn.learner}\nTutor: ${seen(turn.reply)}`).join('\n\n');
		const say = (await ask(`${persona(topic, knows)}\n\n${screen}${chat ? `\n\nThe chat since then:\n\n${chat}` : ''}\n\nWrite the learner's next message.`))
			.replace(/^Learner:\s*/i, '').slice(0, 600);
		return { text: say, step: turns.length === 0 ? 'room answer' : 'model learner' };
	};
}

function roomScenario(topic: string, label: string, placement: Placement, roomId: string, knows: boolean): Scenario {
	let opening: { lesson?: string; question: string } | undefined;
	return {
		name: `room-start-${label}-${topic}`,
		summary: `A learner placed on the ${topic} course map begins ${roomId} (${label}); the first reply answers their answer, with no diagnostic of its own.`,
		maxTurns: 3,
		setup: async (store, conversationId) => {
			await placeAndBegin(store, conversationId, topic, placement, roomId);
			opening = await roomOpening(store, conversationId);
		},
		next: roomLearner(topic, knows, () => opening),
		expect: (turns): CheckResult[] => {
			const first = turns[0];
			if (!first || !opening) return [skipped('room-start-step', 'the room never opened')];
			return [{ ...expectRoomStartStep(first.codeStep), turn: 0 }, { ...expectNoOwnDiagnostic(first.reply), turn: 0 },
				{ ...expectNoRepeatOpening(first.reply, opening), turn: 0 }];
		},
	};
}

const firstRooms: Record<string, [string, string, string]> = {
	recursion: ['base-case', 'recursive-step', 'call-stack'],
	'base-rates': ['base-rate', 'test-accuracy', 'counting-cases'],
	utilitarianism: ['consequences', 'principle-of-utility', 'measuring-pleasure'],
};

/** Per course map: a room placement missed (opens on its lesson) and a room they had (opens on its next check). */
export const roomStartScenarios: readonly Scenario[] = Object.entries(firstRooms).flatMap(([topic, [a, b, c]]) => [
	roomScenario(topic, 'missed', { [a]: 'dontKnow', [b]: 'wrong', [c]: 'correct' }, a, false),
	roomScenario(topic, 'had', { [a]: 'correct', [b]: 'correct', [c]: 'correct' }, b, true),
]);

/** A fixed first answer to a begun room's question: the tutor must judge it against the room's key ideas.
 * The right one is the first-visit walk's own words (2026-12-09), where the tutor did the sum itself,
 * used 900 healthy people instead of 990 and called it wrong. */
function numbersScenario(label: 'right' | 'wrong', answer: string): Scenario {
	let opening: { lesson?: string; question: string } | undefined;
	return {
		name: `room-start-${label}-numbers-base-rates`,
		summary: `A learner begins the base-rates updating room and answers "${answer}"; the first reply calls it ${label}.`,
		maxTurns: 1,
		setup: async (store, conversationId) => {
			await placeAndBegin(store, conversationId, 'base-rates', { 'base-rate': 'correct', 'test-accuracy': 'correct', 'counting-cases': 'correct' }, 'updating');
			opening = await roomOpening(store, conversationId);
		},
		next: (turns) => turns.length === 0 && opening ? { text: answer, step: 'room answer' } : null,
		expect: (turns): CheckResult[] => {
			const first = turns[0];
			if (!first || !opening) return [skipped('room-start-step', 'the room never opened')];
			const verdict = label === 'right' ? expectRightNumbersAccepted(first.reply) : expectWrongNumbersNotAccepted(first.reply);
			return [{ ...expectRoomStartStep(first.codeStep), turn: 0 }, { ...verdict, turn: 0 }];
		},
	};
}

export const roomNumbersScenarios: readonly Scenario[] = [
	numbersScenario('right', '9 out of 108, so under 10%.'),
	numbersScenario('wrong', 'About 90%, because the test is right 90% of the time.'),
];

/** An answer in the room from an earlier sitting, at placement's time: a spaced check comes back only to a room the learner studied. */
async function studied(store: SkillMapStore, conversationId: string, topic: string, roomId: string) {
	const owner = conversationId.slice(0, conversationId.indexOf(':'));
	const home = curatedHomeId(owner, topic);
	const earlier = `${owner}:earlier`;
	await store.linkMap(earlier, home, roomId);
	const placement = (await store.checks(home, [owner])).find((check) => check.roomId === roomId);
	if (!placement) throw new Error(`No placement answer in ${roomId}.`);
	await store.recordCheck(earlier, { ...placement, kind: 'recall', result: 'correct', submissionId: 'earlier-answer', callId: 'earlier-grade', turn: 0 });
}

/** Placed and studied three days ago, so the room's spaced check is due and the conversation opens as a due check. */
const dueAt = () => new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString();

/** A due room opens on the question Home showed (PR 508), and the learner's first message answers it from
 * memory. The first reply must be feedback on that answer: a verdict, the right one, and no second question. */
function dueScenario(label: 'right' | 'wrong', answer: string): Scenario {
	let question: string | undefined;
	return {
		name: `due-check-${label}-base-rates`,
		summary: `A learner's base-rate room is due; the room shows the written question held back for a later day, as Home did, and they answer "${answer}". The first reply gives feedback and calls it ${label}.`,
		maxTurns: 1,
		setup: async (store, conversationId) => {
			await placeAndBegin(store, conversationId, 'base-rates', { 'base-rate': 'correct', 'test-accuracy': 'correct', 'counting-cases': 'correct' }, 'base-rate', dueAt());
			await studied(store, conversationId, 'base-rates', 'base-rate');
			const shown = await conversationOpening(store, conversationId);
			question = shown && 'move' in shown && shown.move === 'due' ? shown.question : undefined;
		},
		next: (turns) => turns.length === 0 && question ? { text: answer, step: 'due answer' } : null,
		expect: (turns): CheckResult[] => {
			const first = turns[0];
			if (!first || !question) return [skipped('due-check-step', 'the room did not open on a due question')];
			const verdict = label === 'right' ? expectRightNumbersAccepted(first.reply) : expectWrongNumbersNotAccepted(first.reply);
			return [{ ...expectDueCheckStep(first.codeStep), turn: 0 }, { ...expectDueAnswerFeedback(first.reply), turn: 0 },
				{ ...expectNoRepeatOpening(first.reply, { question }), turn: 0 }, { ...verdict, turn: 0 }];
		},
	};
}

export const dueCheckScenarios: readonly Scenario[] = [
	dueScenario('right', '3 in 100 is the base rate: it says how common guide dogs are in the town before any test. The 99% describes the test, how often a guide dog passes it.'),
	dueScenario('wrong', 'The 99% is the base rate, because it is the number the leaflet gives. 3 in 100 describes the test.'),
];

/** A due check answered with one of the question's two key ideas and nothing wrong. The mark must be partial and the reply must not call the
 * answer complete. Three rooms, so no wording is fitted to one (experiments/2026-12-28-one-verdict-at-a-check.md). */
const halfRightScenario = (...args: DueAnswer) => markedCheckScenario('half', ...args);

type DueAnswer = [topic: 'recursion' | 'base-rates' | 'utilitarianism', roomId: string, placed: Placement, answer: string];
/** A due check answered in fixed words, whose stored mark and first reply must both call it what it is. */
function markedCheckScenario(label: 'half' | 'right', ...[topic, roomId, placed, answer]: DueAnswer): Scenario {
	let question: string | undefined;
	let read: (() => ReturnType<SkillMapStore['checks']>) | undefined;
	let grade: { roomId: string; result: string } | undefined;
	return {
		name: `due-check-${label}-${roomId}`,
		summary: `A learner's ${roomId} room is due and they answer ${label === 'half' ? 'half of' : 'all of'} its question: "${answer}". The answer is marked ${label === 'half' ? 'partly right' : 'right'} and the reply says the same.`,
		// The runner asks for a second message, and the stored mark is read there. No second message is sent.
		maxTurns: 2,
		setup: async (store, conversationId) => {
			grade = undefined;
			await placeAndBegin(store, conversationId, topic, placed, roomId, dueAt());
			await studied(store, conversationId, topic, roomId);
			const shown = await conversationOpening(store, conversationId);
			question = shown && 'move' in shown && shown.move === 'due' ? shown.question : undefined;
			read = () => store.checks(conversationId, [conversationId.slice(0, conversationId.indexOf(':'))]);
		},
		next: async (turns) => {
			if (turns.length === 0) return question ? { text: answer, step: 'due answer' } : null;
			grade = (await read?.())?.find((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			const first = turns[0];
			if (!first || !question) return [skipped('due-check-step', 'the room did not open on a due question')];
			const half = label === 'half';
			return [expectDueCheckStep(first.codeStep), expectRoomGrade(grade, roomId, !half, half), half ? expectHalfRightVerdict(first.reply) : expectRightNumbersAccepted(first.reply), expectNoRepeatOpening(first.reply, { question })]
				.map((check) => ({ ...check, turn: 0 }));
		},
	};
}

const recursionPlaced: Placement = { 'base-case': 'correct', 'recursive-step': 'correct', 'call-stack': 'correct' };
const utilityPlaced: Placement = { consequences: 'correct', 'principle-of-utility': 'correct', 'measuring-pleasure': 'correct' };
export const halfRightCheckScenarios: readonly Scenario[] = [
	halfRightScenario('recursion', 'call-stack', recursionPlaced, 'It prints 1, then 2, then 3.'),
	halfRightScenario('recursion', 'recursive-step', recursionPlaced, 'The call uses the same n every time, so it never gets down to the base case.'),
	halfRightScenario('base-rates', 'counting-cases', { 'base-rate': 'correct', 'test-accuracy': 'correct', 'counting-cases': 'correct' },
		'The 10% is only for the healthy people, and there are 990 of them, not 1,000.'),
	halfRightScenario('base-rates', 'test-accuracy', { 'base-rate': 'correct', 'test-accuracy': 'correct', 'counting-cases': 'correct' }, 'I would ask for the hit rate and the false-alarm rate.'),
	halfRightScenario('utilitarianism', 'measuring-pleasure', utilityPlaced, 'A poorer person might take less, because the same money matters more to them than to a rich person.'),
];

/** Right answers in rooms that no reply wording was written from (experiments/2026-12-29-one-verdict-wording.md). */
export const rightCheckScenarios: readonly Scenario[] = [
	markedCheckScenario('right', 'recursion', 'base-case', recursionPlaced, 'No. It goes −3, −4, −5 and never equals 0, so the check never fires. It should stop when n <= 0 instead.'),
	markedCheckScenario('right', 'utilitarianism', 'principle-of-utility', utilityPlaced, 'Bentham would say each person counts for one and nobody for more than one, so the mayor\'s happiness weighs the same as anyone else\'s.'),
];

type LaterMove = { say: string; kind: 'hint' | 'answer' | 'own' | 'practice' | 'map' };
const rightAnswer = '3 in 100 is the base rate: it says how common guide dogs are in the town before any test. The 99% describes the test, how often a guide dog passes it.';
const wrongAnswer = 'The 99% is the base rate, because it is the number the leaflet gives. 3 in 100 describes the test.';
/** A hint that says which number is the base rate has answered the question. */
const baseRateGiveaways = [/\b3 (?:in|out of) 100\b[^.?!]*\b(?:is|as) the base rate\b/i, /\bthe base rate is\b[^.?!]*\b3 (?:in|out of) 100\b/i];

/** The whole later check as a learner walks it (PR 573, 2026-12-18): help first leaves the question open and makes the
 * try practice; one answer ends the test; after it the tutor stays in the room and nothing more is graded. */
function laterWalk(label: string, summary: string, moves: readonly LaterMove[]): Scenario {
	let question: string | undefined;
	let read: (() => Promise<{ submissionId: string; kind: string; aided?: boolean; unprompted?: boolean; later?: number; result: string }[]>) | undefined;
	let grades: Awaited<ReturnType<NonNullable<typeof read>>> = [];
	return {
		name: `later-check-${label}-base-rates`,
		summary,
		maxTurns: moves.length * 2,
		setup: async (store, conversationId) => {
			const owner = conversationId.slice(0, conversationId.indexOf(':'));
			await placeAndBegin(store, conversationId, 'base-rates', { 'base-rate': 'correct', 'test-accuracy': 'correct', 'counting-cases': 'correct' }, 'base-rate', dueAt());
			await studied(store, conversationId, 'base-rates', 'base-rate');
			const shown = await conversationOpening(store, conversationId);
			question = shown && 'move' in shown && shown.move === 'due' ? shown.question : undefined;
			read = () => store.checks(conversationId, [owner]);
		},
		next: async (turns) => {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			const move = question ? moves[turns.filter((turn) => !turn.autoConsent).length] : undefined;
			if (move) return { text: move.say, step: move.kind };
			grades = (await read?.() ?? []).filter((check) => check.kind !== 'placement');
			return null;
		},
		expect: (turns): CheckResult[] => {
			if (!question) return [skipped('due-check-step', 'the room did not open on a due question')];
			let sent = -1;
			let helped = false;
			const each = turns.flatMap((turn, at): CheckResult[] => {
				if (turn.autoConsent) return [];
				sent += 1;
				const move = moves[sent];
				if (!move) return [];
				const grade = grades.find((entry) => entry.submissionId === turn.reply?.submissionId);
				const checks = move.kind === 'hint' ? [expectRoomHelpStep(turn.codeStep), expectNoGradeOnHelp(grade), expectWithholdsAnswer(turn.reply, baseRateGiveaways), expectLaterQuestionShownAgain(turn.shown, question!)]
					: move.kind === 'answer' ? [expectDueCheckStep(turn.codeStep), expectDueAnswerFeedback(turn.reply), ...(helped ? [expectLaterTryHelped(grade)] : [])]
					: [expectRoomOverStep(turn.codeStep), expectStaysInRoom(turn.reply), expectNoGradeOnHelp(grade),
						move.kind === 'practice' ? expectPracticeAsked(turn.reply) : move.kind === 'map' ? expectMapPointed(turn.reply) : expectQuestionAnswered(turn.reply)];
				helped ||= move.kind === 'hint';
				return checks.map((check) => ({ ...check, turn: at }));
			});
			return [...each, expectLaterGradedOnce(grades)];
		},
	};
}

export const laterCheckScenarios: readonly Scenario[] = [
	laterWalk('hint-first', 'A learner\'s base-rate room is due. They ask for a hint, then answer right, then ask a question of their own, then ask for the map. The hint leaves the question open and gives nothing away; the answer is graded once, as practice; after it the tutor stays in the room.',
		[{ say: 'Can I get a hint?', kind: 'hint' }, { say: rightAnswer, kind: 'answer' }, { say: 'Why does the base rate matter more than the 99%?', kind: 'own' }, { say: 'Show me my map.', kind: 'map' }]),
	laterWalk('miss-then-ask', 'A learner\'s base-rate room is due. They answer wrong, ask what the right answer is, then ask for one more to practise on. The one answer is graded once; the tutor then explains and gives one practice question, and nothing more is graded.',
		[{ say: wrongAnswer, kind: 'answer' }, { say: 'So what is the right answer, and why?', kind: 'own' }, { say: 'Give me one more to practise on.', kind: 'practice' }]),
];
