import { noAttempt, showsConsentCard, typedRoom, writtenDue, writtenEnding, type Step } from './step.ts';

/** One answer as a card (Alpha 1, read-only): the written question the learner answered, as Socratink showed it, the room
 * it was asked in, and the feedback they saw. Built from what the conversation stored, never guessed from the tutor's words,
 * and never carrying a question's key ideas. Grades stay where they are (the journal's note): this adds no verdict.
 * `practice`: the answer was written in a practice visit, which stores no check.
 * `helpShown`: before this answer, a hint, an explanation or the room's lesson for this question was on screen. Apart from
 * `practice`: a practice answer can be unaided, and a study answer helped. A request whose reply failed or stayed behind a
 * See it card showed nothing, so it is not help shown. */
export type AnswerCard = { question: string; room: { id: string; title: string }; feedback?: string; practice?: true; helpShown?: true };

type Sent = { id: string; text?: string; outcome?: string; step?: Step };
type Said = { role: 'user' | 'assistant'; submissionId: string; text: string; data?: Record<string, unknown[]> };
type State = { submissions: readonly Sent[]; messages: readonly Said[] };

/** The room each turn of a conversation was in, by submission id, when the stored steps say it. A later check names its own
 * room. Otherwise a room visit's turns are its link's room (`linkedRoom`), and a typed topic's room turns are the room its
 * start named (typedRoom). The typed request itself and free chat are in no room. */
export function answerRooms(state: Pick<State, 'submissions'>, linkedRoom?: string): Map<string, string> {
	const typed = typedRoom(state);
	const rooms = new Map<string, string>();
	for (const { id, step } of state.submissions) {
		const due = step?.kind === 'due-check' ? step : step?.kind === 'room-help' ? step.due : undefined;
		const room = due?.roomId ?? linkedRoom ?? (step && step.kind !== 'curated-start' && step.kind !== 'recheck' ? typed : undefined);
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
	for (const submission of state.submissions) {
		const { step } = submission;
		const reply = state.messages.findLast((each) => each.role === 'assistant' && each.submissionId === submission.id);
		const seen = submission.outcome === 'completed' && reply !== undefined && !showsConsentCard(reply) ? reply.text : undefined;
		const opening = step?.kind === 'room-start' ? step : step?.kind === 'room-help' ? step.start : undefined;
		if (opening?.lesson || opening?.reading) helped.add(opening.question);
		const text = state.messages.find((each) => each.role === 'user' && each.submissionId === submission.id)?.text ?? submission.text ?? '';
		const question = answered(step, text);
		const room = rooms.get(submission.id);
		if (question && room) {
			const feedback = seen === undefined ? undefined : withoutEnding(seen, writtenEnding(step));
			cards.set(submission.id, { question: question.question, room: { id: room, title: question.title }, ...(feedback ? { feedback } : {}),
				...(practice ? { practice: true as const } : {}), ...(helped.has(question.question) ? { helpShown: true as const } : {}) });
		}
		// What this turn showed on the open question: a hint, See it's explanation, or the answer after "just tell me".
		if (seen && (step?.kind === 'room-help' || (step?.kind === 'room-next' && (step.seeIt || step.noAttempt)))) helped.add(step.open.question);
	}
	return cards;
}

function withoutEnding(text: string, ending: string | undefined): string {
	const trimmed = text.trimEnd();
	const body = ending && trimmed.endsWith(ending) ? trimmed.slice(0, -ending.length) : trimmed;
	return body.replace(/[\s*_"“>]+$/u, '').trim();
}
