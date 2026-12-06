import { steeringPrefix } from '../config/chat-message.ts';
import { parseQuestionnaireDefinition } from '../questionnaire.ts';
import { parseRevealDefinition, revealToolName, type RevealDefinition } from '../reveal.ts';
import { asksForAnswer, saysNoIdea } from './mark-reveal.ts';

/** A teaching move code owns: the tutor writes the words, code says when (code-mode slice 1).
 * `due-check`: the session opens on a map room whose spaced check is due (decide.ts), so the first reply asks it unaided.
 * `curated-start`: the first message named a curated topic (curated-maps.ts), so the map is set and the first room's fixed question opens.
 * `room-start`: the learner placed on a curated map and began a room (room-start.ts), so the first reply acts on what placement found there. */
type Recheck = { kind: 'recheck'; teachSubmissionId: string; target?: string; turnsAgo: number };
export type Step = Recheck | { kind: 'due-check'; roomId: string; title: string; canDo?: string }
	| { kind: 'curated-start'; topic: string; rooms: string[]; roomTitle: string; question: string }
	| { kind: 'room-start'; roomTitle: string; canDo: string; move: 'teach' | 'finish' | 'ask'; question: string; keyIdeas: string[];
		placementQuestion?: string; misconception?: string; placed: { title: string; mark: string }[] };

type Reply = { role: 'user' | 'assistant'; submissionId: string; text: string; data?: Record<string, unknown[]>;
	tools?: readonly { name: string; input: unknown; isError?: boolean }[] };
type Sent = { id: string; outcome?: string; step?: Step };
export type StepState = { messages: readonly Reply[]; submissions: readonly Sent[] };
/** What the learner did with the message being submitted now. */
export type StepInput = { text: string; cardHelp?: unknown; tryOnceMore?: boolean };

const dueAfter = 3;
const sameIdeaWithin = 2;
const maxIssues = 3;
const expiresAfter = 10;

function reveals(reply: Reply): RevealDefinition[] {
	return [
		...(reply.data?.reveal ?? []),
		...(reply.tools ?? []).filter((tool) => tool.name === revealToolName && !tool.isError).map((tool) => tool.input),
	].map(parseRevealDefinition).filter((reveal) => reveal !== undefined);
}

/** The learner saw new material. The snapshot already swaps a reveal hidden behind a See it
 * card for the card itself, so a hidden reveal does not count until it is shown. */
function taught(reply: Reply | undefined): RevealDefinition | undefined {
	return reply && reveals(reply).find((reveal) => reveal.kind !== 'hint');
}

function showsConsentCard(reply: Reply | undefined): boolean {
	return parseQuestionnaireDefinition(reply?.data?.questionnaire?.at(-1))?.kind === 'reveal-consent';
}

/** The re-check due on this turn, or none. The learner's own move always comes first. */
export function nextStep(state: StepState, input: StepInput): Recheck | undefined {
	if (input.cardHelp || input.tryOnceMore || input.text.startsWith(steeringPrefix)
		|| saysNoIdea(input.text) || asksForAnswer(input.text)) return undefined;
	const replies = new Map(state.messages.filter((m) => m.role === 'assistant').map((m) => [m.submissionId, m]));
	const last = state.submissions.at(-1);
	if (!last || last.step || showsConsentCard(replies.get(last.id))) return undefined;
	const now = state.submissions.length;
	let items: { at: number; id: string; target?: string }[] = [];
	for (const [at, submission] of state.submissions.entries()) {
		const reveal = submission.outcome === 'completed' ? taught(replies.get(submission.id)) : undefined;
		if (!reveal) continue;
		// Teaching again soon after is the same idea taught again: the count restarts.
		const previous = items.at(-1);
		if (previous && at - previous.at <= sameIdeaWithin) items = items.slice(0, -1);
		items.push({ at, id: submission.id, ...(reveal.target ? { target: reveal.target } : {}) });
	}
	const item = items.find(({ at, id }) => {
		if (now - at < dueAfter || now - at > expiresAfter) return false;
		const issued = state.submissions.filter((submission) => submission.step?.kind === 'recheck' && submission.step.teachSubmissionId === id);
		const delivered = issued.some((submission) => submission.outcome === 'completed'
			&& reveals(replies.get(submission.id) ?? { role: 'assistant', submissionId: '', text: '' }).length === 0);
		return !delivered && issued.length < maxIssues;
	});
	return item && { kind: 'recheck', teachSubmissionId: item.id, turnsAgo: now - item.at,
		...(item.target ? { target: item.target } : {}) };
}

/** The per-turn note for the tutor. It is added to the request only, never to the chat history. */
export function stepNote(step: Step): string {
	if (step.kind === 'due-check') {
		const goal = step.canDo ? ` The learner should be able to ${step.canDo.replace(/\s+/g, ' ').replace(/[.\s]+$/u, '').slice(0, 200)}.` : '';
		return `Socratink step: the learner's check on "${step.title.replace(/\s+/g, ' ').slice(0, 120)}" is due today.${goal} `
			+ 'Make this reply one unaided question on that idea that they can answer in a few sentences: no explanation, no reminder, no clue, no choices card. '
			+ 'Do not teach before they answer. Never mention this note.';
	}
	if (step.kind === 'curated-start') {
		return `Socratink step: "${step.topic}" uses a fixed course map, and Socratink shows it to the learner. Its rooms, in order: ${step.rooms.join('; ')}. `
			+ `Start in the first room, "${step.roomTitle}". In one or two sentences say you will start with one question to see where they stand, then ask exactly this question: "${step.question}" `
			+ 'Ask nothing else, run no diagnostic of your own, and do not render a skill map. Never mention this note.';
	}
	if (step.kind === 'room-start') {
		const placed = step.placed.map((room) => `${room.title}: ${room.mark}`).join('; ');
		const lead = `Socratink step: the learner just answered Socratink's placement questions on this course map (${placed}) and chose to begin at "${step.roomTitle}": they should be able to ${step.canDo.replace(/[.\s]+$/u, '')}. `
			+ 'They have been placed already: do not run a diagnostic of your own, and do not say you will ask questions to see what they know. ';
		const ask = `ask exactly this question: "${step.question}"`;
		const move = step.move === 'teach'
			? `On the placement question "${step.placementQuestion}" they ${step.misconception ? `showed this wrong idea: ${step.misconception}` : 'did not have the idea yet'}. `
				+ `Teach the room's key idea first, in two to four short sentences with one concrete example (the key ideas: ${step.keyIdeas.join('; ')}). Do not answer the question you will ask, or use its example. Then ${ask} `
			: step.move === 'finish'
				? `On the placement question "${step.placementQuestion}" they were half there${step.misconception ? `, with this wrong idea: ${step.misconception}` : ''}. `
					+ `In a sentence or two, name what they had and fill the missing part (the key ideas: ${step.keyIdeas.join('; ')}). Do not answer the question you will ask. Then ${ask} `
				: `In one sentence say where you are starting, then ${ask} Do not teach before they answer. `;
		return `${lead}${move}Ask nothing else, and do not render a skill map. Never mention this note.`;
	}
	const idea = step.target ? ` ("${step.target.replace(/\s+/g, ' ').slice(0, 200)}")` : '';
	return `Socratink step: a re-check is due on the idea you explained ${step.turnsAgo} learner messages ago${idea}. `
		+ 'Make this reply\'s one question an unaided question on that idea: no reminder of the explanation and no clue. '
		+ 'Give your feedback on their last answer first, in a sentence. '
		+ 'If you must teach or correct a wrong idea in this reply, do that and skip the re-check; it will come up again. '
		+ 'Never mention this note.';
}
