import { revealFromParts, type RevealDefinition } from '../reveal.ts';
import type { WireSnapshot } from '../config/chat-wire.ts';
import { modelRouteLabel } from '../config/model-route.ts';
import { assistantTurnHasVisibleContent } from './assistant-text.ts';
import { learnerVisibleText } from '../learning/learner-text.ts';
import {
	cardReasoningLead,
	formatQuestionnaireAnswers,
	groupingAnswerPrefix,
	groupingSourceId,
	isPlacementCard,
	trueFalseAnswerPrefix,
	questionnaireAnswerPrefix,
	questionnaireFromParts,
	sameQuestion,
	type CardAnswer,
	type CardHelpAction,
	type QuestionnaireAnswer,
	type QuestionnaireDefinition,
	type QuestionnaireHelp,
	type QuestionnaireItem,
} from '../questionnaire.ts';
import { steeringPrefix } from '../config/chat-message.ts';
import { formatSteeringMessage, steeringSaidText } from './steering.ts';
import { toolsFromParts, visibleCardTools, type DisplayedToolCall } from './tool-state.ts';

export type ChatMessageRole = 'You' | 'Assistant' | 'Error';
type LearnerTurnKind = 'chat' | 'questionnaire-reply' | 'steering';

const cardHelpText: Record<QuestionnaireHelp, string> = {
	hint: 'You asked for a hint',
	unknown: 'You selected “I don’t know”',
};

export type DisplayedTurn = {
	reveal?: RevealDefinition;
	role: ChatMessageRole;
	text: string;
	learnerKind?: LearnerTurnKind;
	cardHelp?: CardHelpAction;
	cardAnswer?: CardAnswer;
	grouping?: QuestionnaireItem['choices'];
	trueFalse?: QuestionnaireItem['choices'];
	/** What a learner turn shows when its sent text is a message for the tutor. */
	shownText?: string;
	questionnaire?: QuestionnaireDefinition;
	submissionId?: string;
	modelRoute?: string;
	tools?: DisplayedToolCall[];
};

export function displayedAssistantTurn(input: {
	text: string;
	questionnaire?: QuestionnaireDefinition;
	submissionId?: string;
	reveal?: RevealDefinition;
	modelRoute?: string;
	tools?: readonly DisplayedToolCall[];
}): DisplayedTurn | undefined {
	if (!assistantTurnHasVisibleContent(input)) return undefined;
	const tools = visibleCardTools(input.tools ?? [], { questionnaire: input.questionnaire });
	return {
		role: 'Assistant',
		text: learnerVisibleText(input.text),
		...(input.questionnaire ? { questionnaire: input.questionnaire } : {}),
		...(input.questionnaire && input.submissionId ? { submissionId: input.submissionId } : {}),
		...(input.reveal ? { reveal: input.reveal } : {}),
		...(input.modelRoute ? { modelRoute: input.modelRoute } : {}),
		...(tools.length ? { tools } : {}),
	};
}

/** Shows a learner turn in the learner's own words. A card answer drops the
 * protocol header and the question it answers; a steering control shows its
 * short line. `text` stays exactly what was sent. Saved answer fields show as
 * submitted; older text-only answers are read from the text (#259). */
export function displayedLearnerTurn(text: string, answered?: QuestionnaireDefinition, cardHelp?: CardHelpAction,
	cardAnswer?: CardAnswer): DisplayedTurn {
	if (cardHelp) return { role: 'You', text, cardHelp, shownText: cardHelpText[cardHelp.kind] };
	if (cardAnswer && ((answered?.kind === 'grouping' && text.startsWith(groupingAnswerPrefix))
		|| (answered?.kind === 'true-false' && text.startsWith(trueFalseAnswerPrefix)))) {
		const choices = answered.items[0]!.choices;
		return { role: 'You', text, cardAnswer, ...(answered.kind === 'grouping' ? { grouping: choices } : { trueFalse: choices }),
			learnerKind: 'questionnaire-reply', shownText: cardAnswer.freeform ?? '' };
	}
	if (text.startsWith(questionnaireAnswerPrefix)) {
		const fields = cardAnswer && shownFields(cardAnswer, answered?.items[0]);
		const answers = answered && answersByPrompt(text, answered) || answerLines(text, answered);
		return {
			role: 'You',
			text,
			learnerKind: 'questionnaire-reply',
			...(cardAnswer && { cardAnswer }),
			shownText: fields ?? answers.map(({ answer, item }) => shownAnswer(answer, item)).join('\n'),
		};
	}
	if (text.startsWith(steeringPrefix)) {
		return {
			role: 'You',
			text,
			learnerKind: 'steering',
			shownText: steeringSaidText(text) ?? text.slice(steeringPrefix.length).trim(),
		};
	}
	return { role: 'You', text };
}

type SentAnswer = { answer: string; item?: QuestionnaireItem };

/** Each card answer, read against the card's full prompts so a prompt with line breaks stays whole. */
function answersByPrompt(text: string, answered: QuestionnaireDefinition): SentAnswer[] | undefined {
	let rest = text.slice(questionnaireAnswerPrefix.length);
	const answers: SentAnswer[] = [];
	for (const [index, item] of answered.items.entries()) {
		const head = `\n- ${item.prompt}: `;
		if (!rest.startsWith(head)) return undefined;
		rest = rest.slice(head.length);
		const next = answered.items[index + 1];
		const end = next ? rest.indexOf(`\n- ${next.prompt}: `) : rest.length;
		if (end < 0) return undefined;
		answers.push({ answer: rest.slice(0, end), item });
		rest = rest.slice(end);
	}
	return rest ? undefined : answers;
}

function answerLines(text: string, answered?: QuestionnaireDefinition): SentAnswer[] {
	return text.slice(questionnaireAnswerPrefix.length).trim().split('\n').map((line) => {
		const answer = line.replace(/^- /, '');
		const item = answered?.items.find((candidate) => answer.startsWith(`${candidate.prompt}: `));
		return item === undefined ? { answer } : { answer: answer.slice(item.prompt.length + 2), item };
	});
}

/** The fields a card sent with its answer, which the tutor read as the same choice and reasoning. */
function submittedCardAnswer(turn: DisplayedTurn, answer: QuestionnaireAnswer | undefined, conversationId: string): CardAnswer | undefined {
	if (!answer || answer.help || answer.skipped || !turn.submissionId || turn.questionnaire?.kind === 'reveal-consent') return undefined;
	const sourceId = isPlacementCard(turn.questionnaire?.kind) ? groupingSourceId(conversationId, turn.submissionId) : turn.submissionId;
	return { sourceId, values: answer.values, ...(answer.falseValues && { falseValues: answer.falseValues }), ...(answer.freeform && { freeform: answer.freeform }) };
}

export function cardSubmission(turn: DisplayedTurn, answers: QuestionnaireAnswer[], conversationId: string) {
	if (!turn.questionnaire) return;
	const kind = answers[0]?.help;
	const cardHelp = kind && turn.submissionId ? { kind, sourceId: turn.submissionId } : undefined;
	const cardAnswer = submittedCardAnswer(turn, answers[0], conversationId);
	return { body: formatQuestionnaireAnswers(turn.questionnaire, answers), ...(cardHelp && { cardHelp }), ...(cardAnswer && { cardAnswer }) };
}

function shownFields({ values, freeform }: CardAnswer, item?: QuestionnaireItem): string | undefined {
	const chosen = values.map((value) => item?.choices.find((choice) => choice.value === value)?.label);
	if (!item || !chosen.every((label): label is string => label !== undefined)) return undefined;
	if (!freeform) return chosen.join(', ');
	return chosen.length ? labelledAnswer(chosen, freeform, item) : freeform;
}

function labelledAnswer(chosen: readonly string[], reasoning: string, item: QuestionnaireItem): string {
	return `${chosen.length > 1 ? 'Your choices' : 'Your choice'}: ${chosen.join(', ')}\n${item.input?.label ?? 'Your reasoning'}: ${reasoning}`;
}

/** Older answers join the chosen labels and the learner's reasoning with ", ".
 * Show the choice and the reasoning as two labelled lines (#241). A
 * single-choice card has at most one label, so its reasoning may start with
 * another label and stays as typed. On a multiple-choice card a second label
 * may be the start of the reasoning, so that old answer shows intact (#259).
 * Newer answers put the reasoning on its own line. */
function shownAnswer(answer: string, item?: QuestionnaireItem): string {
	if (!item?.input) return answer;
	const labels = item.choices.map((choice) => choice.label);
	const lead = answer.indexOf(cardReasoningLead);
	if (lead > 0) {
		const picked = pickedLabels(answer.slice(0, lead), labels, item.multiple);
		return picked ? labelledAnswer(picked, answer.slice(lead + cardReasoningLead.length), item) : answer;
	}
	const chosen: string[] = [];
	let reasoning = answer;
	while (item.multiple || !chosen.length) {
		const label = labels
			.filter((candidate) => !chosen.includes(candidate) && reasoning.startsWith(`${candidate}, `))
			.sort((left, right) => right.length - left.length)[0];
		if (label === undefined) break;
		chosen.push(label);
		reasoning = reasoning.slice(label.length + 2);
	}
	if (chosen.length !== 1 || labels.includes(reasoning) && !chosen.includes(reasoning)) return answer;
	return labelledAnswer(chosen, reasoning, item);
}

/** The labels a choice line names, read whole so a label with a comma stays one choice. */
function pickedLabels(picked: string, labels: readonly string[], multiple: boolean): string[] | undefined {
	const chosen: string[] = [];
	let rest = picked;
	while (rest) {
		const label = labels.filter((candidate) => !chosen.includes(candidate)
			&& (rest === candidate || rest.startsWith(`${candidate}, `)))
			.sort((left, right) => right.length - left.length)[0];
		if (label === undefined) return undefined;
		chosen.push(label);
		rest = rest.slice(label.length + (rest === label ? 0 : 2));
	}
	return chosen.length === 1 || multiple && chosen.length ? chosen : undefined;
}

export function displayLabel(role: ChatMessageRole): string {
	switch (role) {
		case 'Assistant':
			return 'Socratink';
		case 'You':
		case 'Error':
			return role;
		default: {
			const exhaustive: never = role;
			return exhaustive;
		}
	}
}

export function visibleTurnsFromHistory(
	history: Pick<WireSnapshot, 'messages' | 'settlements'>,
): DisplayedTurn[] {
	const visible: DisplayedTurn[] = [];
	const supersededSubmissionIds = supersededFailedSubmissionIds(history);
	for (const message of history.messages) {
		if (message.submissionId && supersededSubmissionIds.has(message.submissionId)) continue;
		const text = visibleText(message);
		if (message.role === 'user') {
			if (!text) continue;
			visible.push(displayedLearnerTurn(text, visible.at(-1)?.questionnaire, message.metadata?.cardHelp, message.metadata?.cardAnswer));
			continue;
		}
		const turn = displayedAssistantTurn({
			text,
			questionnaire: questionnaireFromParts(message.parts),
			submissionId: message.submissionId,
			reveal: revealFromParts(message.parts),
			modelRoute: modelRouteLabel(message.metadata),
			tools: toolsFromParts(message.parts),
		});
		if (turn) visible.push(turn);
	}
	return visible;
}

function supersededFailedSubmissionIds(
	history: Pick<WireSnapshot, 'messages' | 'settlements'>,
): Set<string> {
	const failed = new Set(
		history.settlements
			.filter((settlement) => settlement.outcome === 'aborted' || settlement.outcome === 'failed')
			.map((settlement) => settlement.submissionId),
	);
	const superseded = new Set<string>();
	const groups: Array<{ submissionId?: string; messages: typeof history.messages }> = [];
	for (const message of history.messages) {
		const previous = groups.at(-1);
		if (message.submissionId && previous?.submissionId === message.submissionId) {
			previous.messages.push(message);
			continue;
		}
		groups.push({
			...(message.submissionId ? { submissionId: message.submissionId } : {}),
			messages: [message],
		});
	}
	for (let index = 0; index < groups.length - 1; index += 1) {
		const group = groups[index];
		const nextGroup = groups[index + 1];
		if (!group?.submissionId || !failed.has(group.submissionId) || !nextGroup) continue;
		const learner = group.messages.find((message) => message.role === 'user');
		const retry = nextGroup.messages[0];
		if (learner && retry?.role === 'user' && visibleText(learner) === visibleText(retry)
			&& learner.metadata?.cardHelp?.kind === retry.metadata?.cardHelp?.kind
			&& learner.metadata?.cardHelp?.sourceId === retry.metadata?.cardHelp?.sourceId) {
			superseded.add(group.submissionId);
		}
	}
	return superseded;
}

function visibleText(message: WireSnapshot['messages'][number]): string {
	return message.parts
		.filter((part) => part.type === 'text')
		.map((part) => part.text)
		.join('\n\n');
}

/** Hint, I don't know and the full-answer choice send no answer, so the unsent one waits for the card to come back. */
export function keepsQuestionDraft(turn: DisplayedTurn, answered?: QuestionnaireDefinition) {
	return Boolean(turn.cardHelp) || answered?.kind === 'reveal-consent'
		|| turn.learnerKind === 'steering' && turn.text === formatSteeringMessage('try-unaided');
}

/** Only an explicit pacing change can leave an unsent draft beside an earlier question. */
export function questionsWithDrafts(turns: readonly DisplayedTurn[]) {
	let original: DisplayedTurn | undefined;
	const earlier = new Set<string>();
	for (const [index, reply] of turns.entries()) {
		if (reply.role !== 'Assistant') continue;
		const action = turns[index - 1];
		const previous = turns[index - 2];
		const consent = previous?.questionnaire?.kind === 'reveal-consent';
		if (original?.questionnaire && original.submissionId && previous?.submissionId && action
			&& (keepsQuestionDraft(action) || consent)) {
			if (action.cardHelp) {
				// I don't know can get a different card back, such as the full-answer choice (#268).
				const returned = reply.questionnaire && (action.cardHelp.kind === 'hint'
					|| reply.questionnaire.kind === 'reveal-consent'
					|| (reply.questionnaire.kind === original.questionnaire.kind
						&& reply.questionnaire.items[0]?.prompt === original.questionnaire.items[0]?.prompt));
				if (returned && reply.submissionId && action.cardHelp.sourceId === previous.submissionId) continue;
			} else if (consent) {
				// Try once more brings the card back, still holding the learner's unsent answer.
				if (reply.submissionId && sameQuestion(original.questionnaire, reply.questionnaire)) continue;
			} else {
				if (reply.submissionId && sameQuestion(original.questionnaire, reply.questionnaire)) continue;
				earlier.add(original.submissionId);
			}
		}
		original = reply.questionnaire ? reply : undefined;
	}
	return { current: original?.submissionId, earlier };
}

export function splitCurrentTurns(items: readonly DisplayedTurn[]): {
	earlier: DisplayedTurn[];
	current: DisplayedTurn[];
} {
	const lastReply = items.findLastIndex((item) => closesBeat(item.role));
	if (lastReply < 0) return { earlier: [], current: [...items] };
	const start = lastReply > 0 && items[lastReply - 1]?.role === 'You' ? lastReply - 1 : lastReply;
	return { earlier: items.slice(0, start), current: items.slice(start) };
}

export function groupEarlierSteps(items: readonly DisplayedTurn[]): DisplayedTurn[][] {
	const steps: DisplayedTurn[][] = [];
	for (const item of items) {
		const current = steps.at(-1);
		if (!current || item.role === 'You') {
			steps.push([item]);
			continue;
		}
		current.push(item);
	}
	return steps;
}

function closesBeat(role: ChatMessageRole): boolean {
	return role === 'Assistant' || role === 'Error';
}
