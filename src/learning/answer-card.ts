import { writtenDue, writtenEnding, type Step } from './step.ts';

/** One answer as a card (Alpha 1, read-only): the written question the learner answered, as Socratink showed it, and
 * the feedback they saw. Built from what the conversation stored, never guessed from the tutor's words, and never
 * carrying a question's key ideas. Grades stay where they are (the journal's note): this adds no verdict.
 * `practice`: the answer was written in a practice visit, which stores no check. */
export type AnswerCard = { question: string; feedback?: string; practice?: true };

type Sent = { id: string; outcome?: string; step?: Step };
type Said = { submissionId: string; text: string };

/** The written question a turn with this step answered, if it answered one. A hint or a choice of how to go on
 * (`room-help`), a message after the room ended, and a typed topic's request (`curated-start` asks, the next turn
 * answers) answer none. A room's later answer answers the question that was open (`open`), never the one asked next. */
function answeredQuestion(step: Step | undefined): string | undefined {
	if (step?.kind === 'room-start') return step.question;
	if (step?.kind === 'room-next') return step.open.question;
	return writtenDue(step)?.question;
}

/** Cards for one conversation, by submission id. `replies` are the visible replies as the engine's snapshot gives
 * them, which puts Socratink's next written question or the room's ending under a finished reply: that part is not
 * feedback, so it goes. Only a finished reply is feedback; a stopped or failed one leaves the card without it. */
export function answerCards(submissions: readonly Sent[], replies: readonly Said[], practice: boolean): Map<string, AnswerCard> {
	const cards = new Map<string, AnswerCard>();
	for (const submission of submissions) {
		const question = answeredQuestion(submission.step);
		if (!question) continue;
		const reply = submission.outcome === 'completed' ? replies.findLast((each) => each.submissionId === submission.id)?.text : undefined;
		const feedback = reply === undefined ? undefined : withoutEnding(reply, writtenEnding(submission.step));
		cards.set(submission.id, { question, ...(feedback ? { feedback } : {}), ...(practice ? { practice: true as const } : {}) });
	}
	return cards;
}

function withoutEnding(text: string, ending: string | undefined): string {
	const trimmed = text.trimEnd();
	const body = ending && trimmed.endsWith(ending) ? trimmed.slice(0, -ending.length) : trimmed;
	return body.replace(/[\s*_"“>]+$/u, '').trim();
}
