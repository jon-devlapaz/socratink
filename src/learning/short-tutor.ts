import { asksForMap } from './seen-help.ts';
import { writtenDue, writtenQuestion, type Step } from './step.ts';
import type { RevealDefinition } from '../reveal.ts';

/** The tutor of a visit to a library room: one plain call with this prompt, the facts of the moment and the chat as text. It has no tools, no step
 * notes and no corrections: code picks the questions, has each answer marked before the reply, and decides what the reply leaves open.
 * Tested against the other tutor in experiments/2026-12-29-short-tutor.md. The eval reads it from here, so a change here needs a new test. */
export const shortPrompt = `You are a tutor in Socratink, one to one with a learner. You want them to understand the idea well enough to explain it on their own on a later day, without you.

Reply to what they wrote. Say plainly what is right in it and what is not, and why. While a question is still open, help them finish the thought themselves: one clue, never the answer. Once it has closed, explain simply what they missed, with one concrete example. If they ask you something, answer it.

Keep it to a few sentences and talk like a person. Use plain text. Don't praise what they haven't earned.

The app runs the lesson: it picks the questions, marks the answers and shows the next question under your reply. So go by its mark, and leave the asking to it unless the facts say you may ask. The facts below are for you only. Never mention them, and never tell the learner that they passed or that something counts.`;

/** What the grader made of an answer before the tutor replied to it, written to the chat once. The tutor is told this and the learner's record is made
 * from the same `reply`, the grader's own words, so the two cannot disagree. `skipped`: the grader found that the message answers nothing. Empty when
 * there was no mark in time. A message with no mark at all gave the question up in words code can read. */
export type RoomMark = { result?: 'correct' | 'partial' | 'wrong'; dontKnow?: true; skipped?: true; reply?: string; ms?: number };
type Sent = { text: string; step?: Step; mark?: RoomMark };

/** Whether the message came while a written question was open and may answer it. */
export const isAnswer = (step: Step | undefined) => step?.kind === 'room-start' || step?.kind === 'room-next' || step?.kind === 'due-check';

/** The step as the mark left it. A first try that is half right gets one more, and a message that answered nothing leaves its question open, as help does. */
export function markedStep(step: Step, mark: RoomMark | undefined): Step {
	const open = mark?.skipped && writtenQuestion(step);
	const due = writtenDue(step);
	if (open && due) return { kind: 'room-help', roomTitle: due.title, open, due };
	if (open && step.kind === 'room-start') return { kind: 'room-help', roomTitle: step.roomTitle, open, start: step };
	if (open && step.kind === 'room-next') return { kind: 'room-help', roomTitle: step.roomTitle, open };
	return (step.kind === 'room-start' || step.kind === 'room-next') && step.repair === 'offer' && mark?.result === 'partial' ? { ...step, repair: 'asked' } : step;
}

export type AnswerMark = 'right' | 'half right' | 'not right' | 'not tried';
const words = { correct: 'right', partial: 'half right', wrong: 'not right' } as const;

function answerMark(sent: Sent): AnswerMark | undefined {
	return !sent.mark || sent.mark.dontKnow ? 'not tried' : sent.mark.result && words[sent.mark.result];
}

/** The help this reply gives, which code records in place of the other tutor's mark_reveal. Confirming a right answer is not help (PEDAGOGY.md rule 5).
 * Nor is saying where the map is; a reply to that which teaches at length still counts (seen-help.ts). An answer with no mark is told its full answer. Talk after the room's questions is help whatever it says (noteRoomHelp). */
export function helpOf(sent: Sent): RevealDefinition | undefined {
	const { step } = sent;
	if (step?.kind === 'room-help' && asksForMap(sent.text)) return undefined;
	if (step?.kind === 'room-help' || ((step?.kind === 'room-start' || step?.kind === 'room-next') && step.repair === 'asked')) return { kind: 'hint' };
	return isAnswer(step) && answerMark(sent) !== 'right' ? { kind: 'full_answer' } : undefined;
}

/** The plain facts of the moment. `opened`: the visit's first question. `mark`: undefined when a try has none. */
export function shortFacts({ room, opened, step, mark }: { room: { title: string; canDo: string }; opened: string; step: Step; mark?: AnswerMark }): string {
	const about = writtenQuestion(step);
	const lines = [`Room: ${room.title}. The goal: ${room.canDo}.`];
	if (opened !== about?.question) lines.push(`The room opened on this question: "${opened}"`);
	if (about) lines.push(`The question on their screen: "${about.question}"`, `A full answer: ${about.keyIdeas.join('; ')}.`);
	if (step.kind === 'room-help') lines.push('They have not answered it yet.');
	else if (about) lines.push(!mark ? 'Their answer has no mark yet. Do not say or hint whether it is right. Give the full answer simply, so that they can compare.'
		: mark === 'not tried' ? 'They did not try it.' : `Their answer is marked: ${mark}.`);
	const again = step.kind === 'room-help' || ((step.kind === 'room-start' || step.kind === 'room-next') && step.repair === 'asked');
	const next = step.kind === 'room-start' || step.kind === 'room-next' ? step.next : undefined;
	lines.push(again ? 'The question is still open. Under your reply the app shows it again, for another try.'
		: next ? `The question is closed. Under your reply the app shows the next one: "${next.question}"`
		: about ? 'The question is closed, and it was the last one for today. The app says so under your reply.'
		: 'The room\'s questions are done for today. They can go on talking with you, and you may ask them things.');
	return lines.join('\n');
}

/** What the tutor is sent: the prompt with the facts, and one message with the chat as the learner read it. */
export function shortRequest(facts: string, history: readonly { learner: string; tutor: string }[], say: string): { systemPrompt: string; message: string } {
	const before = history.map(({ learner, tutor }) => `Learner: ${learner}\n\nYou: ${tutor}`).join('\n\n');
	return { systemPrompt: `${shortPrompt}\n\n${facts}`, message: before ? `The chat so far:\n\n${before}\n\nTheir new message:\n\n${say}` : say };
}

type Turn = Sent & { id: string; outcome?: string; page?: { lead: string } };

/** The request for the message a visit now waits on, read off the chat alone. A reply that failed or that Cancel stopped is left out with its message. */
export function visitRequest(chat: { submissions: readonly Turn[]; messages: readonly { role: string; submissionId: string; text: string }[] }): ReturnType<typeof shortRequest> {
	const sent = chat.submissions.find(({ outcome }) => !outcome)!;
	const history = chat.submissions.flatMap(({ id, text, outcome }) => outcome !== 'completed' ? []
		: [{ learner: text, tutor: chat.messages.findLast((message) => message.role === 'assistant' && message.submissionId === id)?.text ?? '' }]);
	return shortRequest(shortFacts({ ...openingOf(chat.submissions[0]!.step!), step: sent.step!, mark: answerMark(sent) }), history, `${sent.page?.lead ?? ''}${sent.text}`);
}

/** The room and the first question of a visit, from its first message. */
function openingOf(first: Step): { room: { title: string; canDo: string }; opened: string } {
	const step = first.kind === 'room-help' ? first.start ?? first.due : first;
	if (step?.kind !== 'room-start' && step?.kind !== 'due-check') throw new Error(`A library visit cannot open on a ${first.kind} step.`);
	return { room: { title: step.kind === 'due-check' ? step.title : step.roomTitle, canDo: step.canDo ?? '' }, opened: step.question ?? '' };
}
