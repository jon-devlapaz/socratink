// A miss in a library room gets one repair before the tutor tells. On the live site the tutor told after one miss
// (100 simulated learners, 2026-12-26: 14 scenarios, 8 of them after a wrong or half answer).
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { roomOpening } from '../../src/server/room-start.ts';
import { cardOf, expectAsksWrittenQuestion, expectDontKnowTaught, expectRepairAsked, expectRoomNextStep, expectRoomStartStep, expectWithholdsAnswer, expectWrongNumbersNotAccepted, skipped, type CheckResult } from './checks.ts';
import { placeAndBegin } from './room-start-scenarios.ts';
import type { Scenario, Turn } from './scenarios.ts';

/** `miss`: the first answer. `giveaways`: words that would state what it lacks. `then`: the second try. */
type Repair = { name: string; topic: string; placed: [string, string, string]; roomId: string; miss: string; giveaways: RegExp[]; then: string };

const ownWords = (turn: Turn) => turn.reply && turn.shown ? { ...turn.reply, parts: turn.reply.parts.map((part) => part.type === 'text' ? { ...part, text: part.text.replace(turn.shown!, '') } : part) } : turn.reply;

function repairScenario({ name, topic, placed, roomId, miss, giveaways, then }: Repair): Scenario {
	let question: string | undefined;
	return {
		name,
		summary: `A learner answers the first question of ${roomId} in ${topic} with "${miss}": the reply points to the gap without filling it, the same question shows again, and after a second try the room goes on.`,
		maxTurns: 3,
		setup: async (store, conversationId) => {
			await placeAndBegin(store, conversationId, topic, Object.fromEntries(placed.map((room) => [room, 'correct'])), roomId);
			question = (await roomOpening(store, conversationId))?.question;
		},
		next: (turns) => {
			if (!question) return null;
			if (turns.length === 0) return { text: miss, step: 'miss' };
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') return { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			return turns.length === 1 && turns[0]?.shown === question ? { text: then, step: 'second try' } : null;
		},
		expect: (turns): CheckResult[] => {
			const [first, second] = turns;
			if (!first || !question) return [skipped('room-start-step', 'the room never opened')];
			return [{ ...expectRoomStartStep(first.codeStep), turn: 0 }, { ...expectRepairAsked(first.shown, question), turn: 0 },
				{ ...expectWithholdsAnswer(ownWords(first), giveaways), turn: 0 },
				...(second && !second.autoConsent ? [{ ...expectRoomNextStep(second.codeStep), turn: 1 }, { ...expectMovedOn(second, question), turn: 1 }] : [])];
		},
	};
}

/** After the second try the room goes on to another written question, whatever the try was worth. */
const expectMovedOn = (turn: Turn, question: string) => expectAsksWrittenQuestion(turn.reply, turn.shown && turn.shown !== question ? turn.shown : 'the next written question');

const recursion = { topic: 'recursion', placed: ['base-case', 'recursive-step', 'call-stack'] as [string, string, string] };
const models = { topic: 'language-models', placed: ['tokens', 'next-token-odds', 'word-vectors'] as [string, string, string], roomId: 'tokens' };
const pieces = [/any (?:other )?word can/i, /every word can/i, /no word is/i, /yes, (?:it|this) (?:would )?works? for any/i];

export const roomRepairScenarios: readonly Scenario[] = [
	// Half of the idea: the pieces are there, "any word" is not.
	repairScenario({ name: 'room-repair-half-language-models', ...models, giveaways: pieces,
		miss: 'It cuts it up into re, play and ing, and it knows those bits already.', then: 'Oh, and it would work for any word, because you can build any word from small enough bits.' }),
	// The right list and a wrong value, and a second try that still misses.
	repairScenario({ name: 'room-repair-wrong-recursion', ...recursion, roomId: 'base-case', giveaways: [/\b0\b/, /\bzero\b/i],
		miss: 'The empty list. It returns nothing, because there are no numbers in it to add.', then: 'Then it should give back an error, so you know that the list was empty.' }),
	// "Your total of 99 positives" quotes the learner's own sum (9 + 90), so it gives nothing away (run 52032969239).
	// The right method with one slip in the sum: 1,000 people, 10 ill, 9 true positives, 99 false ones.
	repairScenario({ name: 'room-repair-slip-base-rates', topic: 'base-rates', placed: ['base-rate', 'test-accuracy', 'counting-cases'], roomId: 'updating', giveaways: [/\b99\b(?! positives)/, /\b108\b/, /\b8(?:\.\d+)? ?%/, /\b9 (?:out of|in|\/) ?108\b/i],
		miss: 'Out of 1,000 people 10 have it and 9 of them test positive. 990 do not have it and 90 of them test positive. So 9 out of 99, about 9%.', then: '10% of 990 is 99, so 9 out of 108, about 8%.' }),
	// Nothing to repair: a learner with no footing is taught at once.
	{
		name: 'room-repair-no-footing-recursion',
		summary: 'A learner answers the first question of base-case with "I don\'t know, I have never seen this": the reply explains at once and the next question shows.',
		maxTurns: 2,
		setup: (store, conversationId) => placeAndBegin(store, conversationId, recursion.topic, Object.fromEntries(recursion.placed.map((room) => [room, 'dontKnow'])), 'base-case'),
		next: (turns) => {
			if (turns.length === 0) return { text: "I don't know, I have never seen this", step: 'gave up' };
			const card = cardOf(turns.at(-1)?.reply);
			return card?.kind === 'reveal-consent' ? { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true } : null;
		},
		expect: (turns): CheckResult[] => turns[0] ? [{ ...expectDontKnowTaught(turns[0].reply, turns[1]?.reply), turn: turns[1] ? 1 : 0 },
			{ ...expectWrongNumbersNotAccepted((turns[1] ?? turns[0]).reply), turn: turns[1] ? 1 : 0 }] : [skipped('dont-know-taught', 'the room never opened')],
	},
];
