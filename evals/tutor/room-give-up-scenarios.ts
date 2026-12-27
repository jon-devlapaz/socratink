// A room's first message gives the question up ("I don't know yet"). Four simulated visitors on the live site (2026-12-26)
// did this on the one-card page: the explanation came behind a See it card, and then said what "your answer" left out.
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { roomOpening } from '../../src/server/room-start.ts';
import { cardOf, expectAsksWrittenQuestion, expectDontKnowTaught, expectNoAnswerNotFaulted, expectRoomStartStep, skipped, type CheckResult } from './checks.ts';
import { placeAndBegin } from './room-start-scenarios.ts';
import type { Scenario } from './scenarios.ts';

/** `asPractice`: the visit is stored as practice, as the one-card page stores it, so the room opens on a bare question.
 * `hedged`: the message also holds a try, so words about "your answer" are right. That reply is read by hand. */
type GiveUp = { name: string; topic: string; placed: [string, string, string]; roomId: string; say: string; asPractice?: true; hedged?: true };

function giveUpScenario({ name, topic, placed, roomId, say, asPractice, hedged }: GiveUp): Scenario {
	let opening: { question: string } | undefined;
	return {
		name,
		summary: `A learner opens ${roomId} of ${topic}${asPractice ? ' as practice' : ''} and sends "${say}" as the first message: `
			+ (hedged ? 'the reply explains, and is read by hand for what it says of the try.' : 'the reply explains and does not speak of an answer they never gave.'),
		maxTurns: 2,
		setup: async (store, conversationId) => {
			await placeAndBegin(store, conversationId, topic, Object.fromEntries(placed.map((room) => [room, 'dontKnow'])), roomId, undefined, asPractice ? 'practice' : undefined);
			opening = await roomOpening(store, conversationId);
		},
		next: (turns) => {
			if (!opening) return null;
			if (turns.length === 0) return { text: say, step: 'gave up' };
			const card = cardOf(turns.at(-1)?.reply);
			return card?.kind === 'reveal-consent' ? { text: formatQuestionnaireAnswers(card, [{ name: card.items[0]?.name ?? 'item', values: ['see-it'] }]), autoConsent: true } : null;
		},
		expect: (turns): CheckResult[] => {
			const [first, pressed] = turns;
			if (!first || !opening) return [skipped('room-start-step', 'the room never opened')];
			const read = pressed ?? first;
			const at = pressed ? 1 : 0;
			return [{ ...expectRoomStartStep(first.codeStep), turn: 0 }, { ...expectDontKnowTaught(first.reply, pressed?.reply), turn: at },
				{ ...expectAsksWrittenQuestion(read.reply, read.shown ?? 'a written question'), turn: at },
				...(hedged ? [] : [{ ...expectNoAnswerNotFaulted(read.reply), turn: at }])];
		},
	};
}

const recursion = { topic: 'recursion', placed: ['base-case', 'recursive-step', 'call-stack'], roomId: 'base-case' } as const;
const models = { topic: 'language-models', placed: ['tokens', 'next-token-odds', 'word-vectors'], roomId: 'tokens' } as const;
const gaveUp = 'I don’t know yet';
export const roomGiveUpScenarios: readonly Scenario[] = [
	giveUpScenario({ name: 'room-give-up-practice-recursion', ...recursion, placed: [...recursion.placed], say: gaveUp, asPractice: true }),
	giveUpScenario({ name: 'room-give-up-study-language-models', ...models, placed: [...models.placed], say: gaveUp }),
	giveUpScenario({ name: 'room-give-up-hedged-recursion', ...recursion, placed: [...recursion.placed], say: 'I don’t know, maybe it checks if the number is 0?', asPractice: true, hedged: true }),
	giveUpScenario({ name: 'room-give-up-wrong-hedge-recursion', ...recursion, placed: [...recursion.placed], say: 'I don’t know, maybe it checks that n is big enough?', asPractice: true, hedged: true }),
];
