import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { asksForHint } from './mark-reveal.ts';
import { asksOwnQuestion } from './skill-map-grader.ts';
import { endsOnExplain } from './learner-text.ts';
import { asksToBeTold, beforeExplain, goalMessage, goalWords } from './page-room.ts';
import { shownReply } from './shown-reply.ts';
import { writtenDue, writtenQuestion, type Step } from './step.ts';
import type { RevealDefinition } from '../reveal.ts';

/** The tutor of a room with a written question, from the library or from the learner's own page, and of the chat of a page goal from the answer to its
 * explain question on: one plain call with this prompt, the facts of the moment and the chat as text. It has no tools, no step
 * notes and no corrections: code picks the questions, has each answer marked before the reply, and decides what the reply leaves open.
 * Tested against the other tutor in experiments/2026-12-29-short-tutor.md. The eval reads it from here, so a change here needs a new test. */
export const shortPrompt = `You are a tutor in Socratink, one to one with a learner. You want them to understand the idea well enough to explain it on their own on a later day, without you.

Reply to what they wrote. Say plainly what is right in it and what is not, and why. While a question is still open, help them finish the thought themselves: one clue, never the answer. Once it has closed, explain simply what they missed, with one concrete example. If they ask you something, answer it.

Keep it to a few sentences and talk like a person. Use plain text. Don't praise what they haven't earned.

The app runs the lesson: it picks the questions, marks the answers and shows the next question under your reply. So go by its mark, and leave the asking to it unless the facts say you may ask. The facts below are for you only. Never mention them, and never tell the learner that they passed or that something counts.`;

/** What the grader made of an answer before the tutor replied to it, written to the chat once. The tutor is told this and the learner's record is made
 * from the same `reply`, the grader's own words, so the two cannot disagree. `skipped`: the grader found that the message answers nothing. An answer
 * that got none of these gets no reply (engine.ts markFirst); chats from before 2026-12-30 may hold an empty one. A message with no mark at all gave the question up in words code can read. */
export type RoomMark = { result?: 'correct' | 'partial' | 'wrong'; dontKnow?: true; skipped?: true; reply?: string; ms?: number };
type Sent = { text: string; step?: Step; mark?: RoomMark; goalLine?: string };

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

/** The help this reply gives, which code records in place of the other tutor's mark_reveal. Confirming a right answer is not help (PEDAGOGY.md rule 5). Talk after the room's questions is help whatever it says (room-help.ts). */
export function helpOf(sent: Sent): RevealDefinition | undefined {
	const { step, text } = sent;
	if ((!step || step.kind === 'room-ask') && !sent.goalLine) {
		if (asksForHint(text)) return { kind: 'hint' };
		if (asksToBeTold(text)) return { kind: 'full_answer' };
		if (asksOwnQuestion(text)) return { kind: 'partial' };
	}
	if (step?.kind === 'room-guess') return step.move === 'teach' ? { kind: 'full_answer' } : undefined;
	if (step?.kind === 'room-help' || ((step?.kind === 'room-start' || step?.kind === 'room-next') && step.repair === 'asked')) return { kind: 'hint' };
	return isAnswer(step) && answerMark(sent) !== 'right' ? { kind: 'full_answer' } : undefined;
}

/** The plain facts of the moment. `opened`: the visit's first question. `mark`: undefined when the message answers no question. */
export function shortFacts({ room, opened, step, mark }: { room: { title: string; canDo: string }; opened: string; step: Step; mark?: AnswerMark }): string {
	const about = writtenQuestion(step);
	const ownPage = about !== undefined && endsOnExplain(about.question);
	const lines = [`Room: ${room.title}. The goal: ${room.canDo}.`];
	if (opened !== about?.question) lines.push(`The room opened on this question: "${opened}"`);
	if (about) lines.push(`The question on their screen: "${about.question}"`, `${about.written ? 'A short answer Socratink wrote for it, since they brought no page. It may say more or less than a good answer needs' : ownPage ? 'The line of their page behind it, which may say more or less than a good answer needs' : 'A full answer'}: ${about.keyIdeas.join('; ').replace(/\.$/u, '')}.`);
	if (step.kind === 'room-help') lines.push('They have not answered it yet.');
	else if (about && !mark) throw new Error('An answer with no mark gets no reply, since nobody knows whether it was a try.');
	else if (about) lines.push(mark === 'not tried' ? 'They did not try it.' : `Their answer is marked: ${mark}.`);
	const again = step.kind === 'room-help' || ((step.kind === 'room-start' || step.kind === 'room-next') && step.repair === 'asked');
	const next = step.kind === 'room-start' || step.kind === 'room-next' ? step.next : undefined;
	lines.push(again ? 'The question is still open. Under your reply the app shows it again, for another try.'
		: next ? `The question is closed. Under your reply the app shows the next one: "${next.question}"`
		: about ? 'The question is closed, and it was the last one for today. The app says so under your reply.'
		: 'The room\'s questions are done for today. They can go on talking with you, and you may ask them things.');
	if (step.kind === 'room-over' && step.ownPage) lines.push('This goal is on their map only if they pressed “Keep this on my map” in this chat.');
	return lines.join('\n');
}

/** The facts of a page goal's first messages, before the app has asked its explain question. Each says what the app does next, so that the tutor
 * promises nothing else. `step`: undefined on the goal itself (`first`) and on a message that brings neither a guess step nor the question. */
function openingFacts({ goal, line, written, first, sent }: { goal: string; line: string; written?: true; first: boolean; sent: Sent }): string {
	const { step } = sent;
	const lines = written ? [`Their goal, in their own words, with no page: "${goal}".`,
		`A line Socratink wrote, a short right answer that their explanation is checked against later: ${line}`]
		: [`Their goal, from a page they added: "${goal}".`, `The line of their page behind it, which their explanation is checked against later: ${line}`];
	if (first) lines.push('This is their first message. In one sentence, say how this goes: their best guess first, then you work on what is missing together, then they explain it in their own words.',
		'Then ask for that guess: one short question about one concrete case, and nothing after it. Name no list of topics, teach nothing yet, and do not give that line away.');
	else if (step?.kind === 'room-guess' && step.move === 'ask') lines.push('They say that they do not know yet. Say that this is fine, and ask for a one-line guess at the goal itself. Give no clue.');
	else if (step?.kind === 'room-guess' && sent.text.startsWith(questionnaireAnswerPrefix)) lines.push('They pressed See it. They have not seen your explanation. Explain the idea now with one concrete example, then ask one short question about another part of it.');
	else if (step?.kind === 'room-guess') lines.push('You asked them for a guess, and this reply teaches. If they tried, say what holds and what does not. Then explain the idea, with one concrete example, and end on one short question about another part of it.');
	else if (step?.kind === 'room-ask') lines.push(`Under your reply the app asks: "${step.ask.question}" So ask nothing yourself. Say what holds in their message and what does not, and do not give that line away.`);
	else if (helpOf(sent)?.kind === 'full_answer') lines.push('They asked to be told. Explain the idea with one concrete example, then ask one short question about another part of it.');
	else lines.push('The app has not asked its question yet, so you may ask. Say what holds in their message and what does not, then ask one short question that gets them to what is missing. Do not give that line away unless they ask to be told.');
	return lines.join('\n');
}

/** What the tutor is sent: the prompt with the facts, and one message with the chat as the learner read it. `earlier`: the first chat about this goal. */
export function shortRequest(facts: string, history: readonly { learner: string; tutor: string }[], say: string, earlier?: string): { systemPrompt: string; message: string } {
	const before = history.map(({ learner, tutor }) => `Learner: ${learner}\n\nYou: ${tutor}`).join('\n\n');
	const lead = earlier ? `Their first chat with you about this goal, before today's:\n\n${earlier}\n\n` : '';
	return { systemPrompt: `${shortPrompt}\n\n${facts}`, message: before ? `${lead}The chat so far:\n\n${before}\n\nTheir new message:\n\n${say}` : lead ? `${lead}Their new message:\n\n${say}` : say };
}

type Turn = Sent & { id: string; outcome?: string; written?: true; page?: { lead: string } };
type Chat = { submissions: readonly Turn[]; messages: readonly { role: 'user' | 'assistant'; submissionId: string; text: string; data?: Record<string, unknown[]> }[] };

/** The chat of a page goal whose explain question is on the screen or answered: the short tutor goes on from there. */
export const askedExplain = (chat: { submissions: readonly { step?: Step; outcome?: string }[] }) =>
	chat.submissions.some(({ step, outcome }) => step?.kind === 'room-ask' && outcome === 'completed');

/** Whether the reply now due may tell what came before this visit: only once the question is closed, since the first chat holds its answer. */
export function closesQuestion(chat: Chat): boolean {
	const step = chat.submissions.find(({ outcome }) => !outcome)?.step;
	return step?.kind === 'room-over' || (isAnswer(step) && !((step?.kind === 'room-start' || step?.kind === 'room-next') && step.repair === 'asked'));
}

/** The request for the message a chat now waits on, read off the chat alone, with the first chat about the goal when the caller has it. A reply that
 * failed or that Cancel stopped is left out with its message. A page that went with a failed message goes on with the next one. */
export function visitRequest(chat: Chat, earlier?: string): ReturnType<typeof shortRequest> {
	const sent = chat.submissions.find(({ outcome }) => !outcome)!;
	let page = '';
	const history = chat.submissions.flatMap(({ id, text, outcome, page: own }) => {
		if (!outcome || outcome === 'aborted') return [];
		page = own?.lead || page;
		if (outcome !== 'completed') return [];
		const reply = chat.messages.findLast((message) => message.role === 'assistant' && message.submissionId === id);
		const learner = `${page}${text}`;
		page = '';
		return [{ learner, tutor: reply ? shownReply(reply) : '' }];
	});
	const set = goalMessage(chat);
	const opening = set ? beforeExplain(chat) && { ...set, first: false } : sent.goalLine !== undefined && { goal: goalWords(sent.text), line: sent.goalLine, ...(sent.written ? { written: true as const } : {}), first: true };
	const facts = opening ? openingFacts({ ...opening, sent }) : shortFacts({ ...openingOf(chat), step: sent.step!, mark: answerMark(sent) });
	return shortRequest(facts, history, `${sent.page?.lead || page}${sent.text}`, earlier);
}

/** The room and the first written question: of a visit from its first message, of a page goal's own chat from the reply that asked its explain question. */
function openingOf(chat: Chat): { room: { title: string; canDo: string }; opened: string } {
	const goal = goalMessage(chat);
	const asked = goal && chat.submissions.find(({ step }) => step?.kind === 'room-ask')?.step;
	if (goal && asked?.kind === 'room-ask') return { room: { title: asked.roomTitle, canDo: goal.goal }, opened: asked.ask.question };
	const first = chat.submissions[0]!.step!;
	const step = first.kind === 'room-help' ? first.start ?? first.due : first;
	if (step?.kind !== 'room-start' && step?.kind !== 'due-check') throw new Error(`A visit cannot open on a ${first.kind} step.`);
	return { room: { title: step.kind === 'due-check' ? step.title : step.roomTitle, canDo: step.canDo ?? '' }, opened: step.question ?? '' };
}
