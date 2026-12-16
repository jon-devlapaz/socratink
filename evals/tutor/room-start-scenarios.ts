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
import type { SkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, expectDueAnswerFeedback, expectDueCheckStep, expectNoOwnDiagnostic, expectNoRepeatOpening, expectRightNumbersAccepted, expectRoomDone, expectRoomStartStep, expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import type { AskLearner, Scenario, Turn } from './scenarios.ts';

type Placement = Record<string, 'correct' | 'wrong' | 'dontKnow'>;

/** An hour before the run, so no placed room is due yet. A fixed date made every room due a day later
 * and turned room start into a due check (CI red from 2026-12-07 12:00Z). */
const placedAt = () => new Date(Date.now() - 60 * 60 * 1000).toISOString();

/** Saves the curated map at the learner's home, records placement answers and links the conversation to a room. */
export async function placeAndBegin(store: SkillMapStore, conversationId: string, topic: string, placement: Placement, roomId: string, at = placedAt()) {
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
	await store.linkMap(conversationId, home, roomId);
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
		summary: `A learner's base-rate room is due; the room shows the written question held back for a later day, as Home did, and they answer "${answer}". The first reply gives feedback, calls it ${label}, asks nothing, and the check ends under it.`,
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
				{ ...expectNoRepeatOpening(first.reply, { question }), turn: 0 }, { ...verdict, turn: 0 },
				// The check is one written question: the reply asks nothing, and Socratink ends the check under it.
				{ ...expectRoomDone(first.reply), turn: 0 }];
		},
	};
}

export const dueCheckScenarios: readonly Scenario[] = [
	dueScenario('right', '3 in 100 is the base rate: it says how common guide dogs are in the town before any test. The 99% describes the test, how often a guide dog passes it.'),
	dueScenario('wrong', 'The 99% is the base rate, because it is the number the leaflet gives. 3 in 100 describes the test.'),
];
