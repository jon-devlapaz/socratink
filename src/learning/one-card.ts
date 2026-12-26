import { formatQuestionnaireAnswers, questionnaireFromReplyData, type QuestionnaireDefinition } from '../questionnaire.ts';
import { answerCards, answerRooms, withoutEnding } from './answer-card.ts';
import { openFixedQuestion, showsConsentCard, writtenEnding, type StepState } from './step.ts';

/** One turn on a card, as the learner saw it. `answer`: their own try at the question, `withHelp` when words of help on this
 * question were on the screen before it, on this card or an earlier one (withEarlierHelp). `help`: they asked, chose how to go on, or said they do not know, and the reply
 * helped. `again`: they pressed Try once more, and the reply only invites another try. `words` are theirs, exactly; a press
 * of a key has none. */
export type CardTurn = { kind: 'answer' | 'help' | 'again'; words?: string; withHelp?: true; reply?: string };

/** One written question on a card, and what the learner and the tutor wrote on it. Read back from the stored conversation
 * every time, so nothing shows as saved that is not stored. It carries no grade and never the question's key ideas.
 * `open`: it waits for the learner. `replying`: a reply is on its way (`pending`). `choosing`: the reply is kept back until
 * the learner picks See it or Try once more (`choice`). `finished`: the question is answered or explained. */
export type OneCard = { id: string; at: string; question: string; state: 'open' | 'replying' | 'choosing' | 'finished'; turns: CardTurn[];
	/** The id of the last message in the conversation, '' for none: a send names it, so the server can refuse a stale one. */
	last: string;
	pending?: string; choice?: QuestionnaireDefinition;
	/** The words of a last try whose reply failed or was stopped, for the writing field. */
	unsent?: string;
	/** The last reply failed or was stopped. */
	failed?: true };

/** Whether these words are a press of a key on the card that kept the reply back, and not something the learner typed. */
const pressed = (choice: QuestionnaireDefinition | undefined, said: string): boolean => choice !== undefined
	&& choice.items[0]!.choices.some(({ value }) => said === formatQuestionnaireAnswers(choice, [{ name: choice.items[0]!.name, values: [value] }]));

/** The card of one practice conversation. Only turns on its own question are on it: Socratink shows the room's next written
 * question under a finished reply, and that one belongs to another card. */
export function oneCard(id: string, at: string, question: string, state: StepState, roomId: string): OneCard {
	const answers = answerCards(state, answerRooms(state, roomId), true);
	const card: OneCard = { id, at, question, state: 'open', turns: [], last: state.submissions.at(-1)?.id ?? '' };
	let offered: QuestionnaireDefinition | undefined;
	for (const [index, { id: turn, outcome, step, text, tryOnceMore }] of state.submissions.entries()) {
		const said = state.messages.find((each) => each.role === 'user' && each.submissionId === turn)?.text ?? text ?? '';
		const words = pressed(offered, said) ? undefined : said;
		const last = index === state.submissions.length - 1;
		if (outcome === 'failed' || outcome === 'aborted') {
			if (last) card.failed = true;
			if (last && words !== undefined) card.unsent = words;
			continue;
		}
		const answer = answers.get(turn);
		const turnSaid = { kind: answer ? 'answer' as const : tryOnceMore ? 'again' as const : 'help' as const, ...(words === undefined ? {} : { words }), ...(answer?.helpShown ? { withHelp: true as const } : {}) };
		if (!outcome) return { ...card, state: 'replying', pending: turn, turns: [...card.turns, turnSaid] };
		const reply = state.messages.findLast((each) => each.role === 'assistant' && each.submissionId === turn);
		const choice = showsConsentCard(reply) ? questionnaireFromReplyData(reply?.data) : undefined;
		offered = choice;
		const read = choice || !reply ? '' : withoutEnding(reply.text, writtenEnding(step));
		card.turns.push({ ...turnSaid, ...(read ? { reply: read } : {}) });
		if (choice && last) return { ...card, state: 'choosing', choice };
		const upTo = state.submissions.slice(0, index + 1);
		if (openFixedQuestion({ ...state, submissions: upTo })?.question !== question) return { ...card, state: 'finished' };
	}
	return card;
}

/** The cards, oldest first, with help marked across them: the same question comes back on a later card, and what Socratink
 * wrote on the earlier one is a tap away. Practice is not graded, so code cannot tell a correction from a plain "that
 * holds": any reply on the question counts as help, because help must never pass for the learner's own work. */
export function withEarlierHelp(cards: readonly OneCard[]): OneCard[] {
	const helped = new Set<string>();
	return cards.map((card) => {
		const turns = helped.has(card.question)
			? card.turns.map((turn) => turn.kind === 'answer' ? { ...turn, withHelp: true as const } : turn) : card.turns;
		if (turns.some((turn) => turn.reply && turn.kind !== 'again')) helped.add(card.question);
		return { ...card, turns };
	});
}
