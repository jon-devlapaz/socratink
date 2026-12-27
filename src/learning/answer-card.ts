import { laterHelpLine } from './learner-text.ts';
import { noAttempt, showsConsentCard, typedRoom, writtenDue, writtenEnding, type Step } from './step.ts';

/** One answer as a card (Alpha 1, read-only): the written question the learner answered, as Socratink showed it, the room
 * it was asked in, and the feedback they saw. Built from what the conversation stored, never guessed from the tutor's words,
 * and never carrying a question's key ideas. Grades stay where they are (the journal's note): this adds no verdict.
 * `practice`: the answer was written in a practice visit, which stores no check.
 * `helpShown`: before this answer, words of a hint, an explanation or the room's lesson for this question were on screen,
 * even from a reply that Cancel stopped or that failed after it showed them. Apart from `practice`: a practice answer can be
 * unaided, and a study answer helped. A request alone is not help shown, and neither is a reply kept behind a See it card,
 * nor one whose only words are the question again or the fixed later-check line code puts under it (Astra, PR 630).
 * The first answer to a page goal's explain question always has it, as its grade does (skill-map-judge.ts). */
export type AnswerCard = { question: string; room: { id: string; title: string }; feedback?: string; practice?: true; helpShown?: true;
	/** The learner's own later versions of this answer, oldest first (revision-store.ts). The original stays as it was. */
	revisions?: { id: string; words: string; at: string }[];
	/** The original a revision goes to: its conversation and that conversation's own submission id (the journal route sets it). */
	source?: { conversationId: string; submissionId: string } };

type Sent = { id: string; text?: string; outcome?: string; step?: Step };
type Said = { role: 'user' | 'assistant'; submissionId: string; text: string; data?: Record<string, unknown[]> };
type State = { submissions: readonly Sent[]; messages: readonly Said[] };

/** The room each turn of a conversation was in, by submission id, when the stored steps say it. A later check names its own
 * room. Otherwise a room visit's turns are its link's room (`linkedRoom`), and a typed topic's room turns are the room its
 * start named (typedRoom). The typed request itself, the message whose reply asks a page goal's explain question, those about a guess before it, and free chat are in no room. */
export function answerRooms(state: Pick<State, 'submissions'>, linkedRoom?: string): Map<string, string> {
	const typed = typedRoom(state);
	const rooms = new Map<string, string>();
	for (const { id, step } of state.submissions) {
		const due = step?.kind === 'due-check' ? step : step?.kind === 'room-help' ? step.due : undefined;
		const room = due?.roomId ?? linkedRoom ?? (step && step.kind !== 'curated-start' && step.kind !== 'room-ask' && step.kind !== 'room-guess' && step.kind !== 'recheck' ? typed : undefined);
		if (room) rooms.set(id, room);
	}
	return rooms;
}

/** The written question a turn answered, and the room title the screen showed, if it answered one. A hint or a choice of
 * how to go on (`room-help`), See it, "I don't know" or "just tell me", a message after the room ended, and a typed topic's
 * request (`curated-start` asks, the next turn answers) answer none. A room's later answer answers the question that was
 * open (`open`), never the one asked next. */
function answered(step: Step | undefined, text: string): { question: string; title: string } | undefined {
	if (noAttempt({ text })) return undefined;
	if (step?.kind === 'room-start') return { question: step.question, title: step.roomTitle };
	if (step?.kind === 'room-next') return step.seeIt || step.noAttempt ? undefined : { question: step.open.question, title: step.roomTitle };
	const due = writtenDue(step);
	return due && { question: due.question, title: due.title };
}

/** Cards for one conversation, by submission id, only for turns whose room is known (`rooms`, from answerRooms). The
 * snapshot's visible replies put Socratink's next written question or the room's ending under a finished reply: that part
 * is not feedback, so it goes. Only a finished reply the learner saw is feedback. */
export function answerCards(state: State, rooms: ReadonlyMap<string, string>, practice: boolean): Map<string, AnswerCard> {
	const cards = new Map<string, AnswerCard>();
	const helped = new Set<string>();
	const pageGoal = state.submissions.some(({ step }) => step?.kind === 'room-ask');
	for (const submission of state.submissions) {
		const { step } = submission;
		const reply = state.messages.findLast((each) => each.role === 'assistant' && each.submissionId === submission.id);
		const seen = submission.outcome === 'completed' && reply !== undefined && !showsConsentCard(reply) ? reply.text : undefined;
		const opening = step?.kind === 'room-start' ? step : step?.kind === 'room-help' ? step.start : undefined;
		if (opening?.lesson || opening?.reading || opening?.firstAnswer) helped.add(opening.question);
		const text = state.messages.find((each) => each.role === 'user' && each.submissionId === submission.id)?.text ?? submission.text ?? '';
		const question = answered(step, text);
		const room = rooms.get(submission.id);
		if (question && room) {
			const feedback = seen === undefined ? undefined : withoutEnding(seen, writtenEnding(step));
			cards.set(submission.id, { question: question.question, room: { id: room, title: question.title }, ...(feedback ? { feedback } : {}),
				...(practice ? { practice: true as const } : {}), ...(helped.has(question.question) || (pageGoal && step?.kind === 'room-next') ? { helpShown: true as const } : {}) });
		}
		// What this turn showed on the open question, finished or not: a hint, See it's explanation, the answer after "just
		// tell me", what a reply that asked for one repair pointed to, or words of an answer's reply that stopped or failed, after which the same question is answered again.
		const shown = reply && !showsConsentCard(reply) ? helpWords(reply.text, step) : '';
		const open = step?.kind === 'room-help' || (step?.kind === 'room-next' && (step.seeIt || step.noAttempt)) ? step.open.question
			: submission.outcome !== 'completed' || ((step?.kind === 'room-start' || step?.kind === 'room-next') && step.repair === 'asked') ? question?.question : undefined;
		if (shown && open) helped.add(open);
	}
	return cards;
}

/** A reply's own words, without what code puts under it: the written question again, and after help on a later check the
 * line that says the answer still counts as practice. */
function helpWords(text: string, step: Step | undefined): string {
	const body = withoutEnding(text, writtenEnding(step));
	return (body.endsWith(laterHelpLine) ? body.slice(0, -laterHelpLine.length) : body).replace(/[\s*_"“>]+$/u, '').trim();
}

/** A reply without the question or ending that code put under it (withWrittenEnding). */
export function withoutEnding(text: string, ending: string | undefined): string {
	const trimmed = text.trimEnd();
	const body = ending && trimmed.endsWith(ending) ? trimmed.slice(0, -ending.length) : trimmed;
	return body.replace(/[\s*_"“>]+$/u, '').trim();
}
