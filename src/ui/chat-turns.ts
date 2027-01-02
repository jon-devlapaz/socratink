import { revealFromParts, type RevealDefinition } from '../reveal.ts';
import type { WireSnapshot } from '../config/chat-wire.ts';
import { modelRouteLabel } from '../config/model-route.ts';
import { assistantTurnHasVisibleContent } from './assistant-text.ts';
import { endsOnExplain, endsRoom, learnerVisibleText } from '../learning/learner-text.ts';
import {
	cardReasoningLead,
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
import { failedQuestionText, questionFailed, toolsFromParts, visibleCardTools, type DisplayedToolCall } from './tool-state.ts';

export type ChatMessageRole = 'You' | 'Assistant' | 'Error';
type LearnerTurnKind = 'chat' | 'questionnaire-reply' | 'steering' | 'hint-request';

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
	/** What a learner turn shows when its sent text is a message for the tutor. */
	shownText?: string;
	questionnaire?: QuestionnaireDefinition;
	submissionId?: string;
	modelRoute?: string;
	tools?: DisplayedToolCall[];
	/** The name of the page that went with a learner turn. */
	page?: string;
	/** That page's own id (LearnerPage). */
	pageId?: string;
	/** The first reply in a chat whose page has no line to check an answer against (chat-wire.ts). */
	noLine?: true;
	/** The reply to this turn, or this reply, was stopped or failed. Set on the last turn its message shows (#303). */
	stopped?: 'aborted' | 'failed';
};

export function displayedAssistantTurn(input: {
	text: string;
	questionnaire?: QuestionnaireDefinition;
	submissionId?: string;
	reveal?: RevealDefinition;
	modelRoute?: string;
	noLine?: boolean;
	tools?: readonly DisplayedToolCall[];
}): DisplayedTurn | undefined {
	if (!assistantTurnHasVisibleContent(input)) return undefined;
	const tools = visibleCardTools(input.tools ?? [], { questionnaire: input.questionnaire });
	return {
		role: 'Assistant',
		text: learnerVisibleText(input.text),
		...(input.questionnaire ? { questionnaire: input.questionnaire } : {}),
		...(input.submissionId ? { submissionId: input.submissionId } : {}),
		...(input.reveal ? { reveal: input.reveal } : {}),
		...(input.modelRoute ? { modelRoute: input.modelRoute } : {}),
		...(input.noLine ? { noLine: true } : {}),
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
	// The Hint button sends text a learner could type, but the press is an action, shown as the card's Hint is.
	if (text === hintRequestText) return { role: 'You', text, learnerKind: 'hint-request', shownText: cardHelpText.hint };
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

/** A Hint press sends the request a learner can already type, so the tutor's prompt is unchanged. */
export const hintRequestText = 'Can I get a hint?';

/** A Hint or "I don't know" press: shown as an action the learner took, not as words they wrote. */
export function isHelpAction(turn: DisplayedTurn): boolean {
	return Boolean(turn.cardHelp) || turn.learnerKind === 'hint-request';
}

/**
 * Offers Hint on a free-text question only after the learner has tried (UX dogfood item 4).
 * Retrieval comes first: no hint on the opening question, none while a card has its own
 * Hint, and none straight after a reply that already helped.
 */
export function offersHint(turns: readonly DisplayedTurn[]): boolean {
	const last = turns.at(-1);
	if (last?.role !== 'Assistant' || last.questionnaire || last.reveal) return false;
	if (!/\?[\s*_)\]"”’]*$/.test(last.text.trim()) && !endsOnExplain(last.text)) return false;
	const answers = turns.filter((turn) => turn.role === 'You' && turn.learnerKind !== 'steering');
	return answers.length >= 2;
}

/** The reply that ended this chat's room: its written questions ran out, so the way on is the map (dogfood 2026-12-15,
 * finding 5). It stays the ending when the learner writes again, so a goal can still be kept. */
export function roomEnding(turns: readonly DisplayedTurn[]): DisplayedTurn | undefined {
	return turns.findLast((turn) => turn.role === 'Assistant' && !turn.questionnaire && endsRoom(turn.text));
}

export function roomEnded(turns: readonly DisplayedTurn[]): boolean {
	return roomEnding(turns) !== undefined;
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
export function submittedCardAnswer(turn: DisplayedTurn, answer: QuestionnaireAnswer | undefined): CardAnswer | undefined {
	if (!answer || answer.help || answer.skipped || !turn.submissionId || turn.questionnaire?.kind === 'reveal-consent') return undefined;
	return { sourceId: turn.submissionId, values: answer.values, ...(answer.freeform && { freeform: answer.freeform }) };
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
	const lastShown = new Map<string | undefined, DisplayedTurn>();
	const finished = new Set(history.settlements.flatMap(({ submissionId, outcome }) => outcome === 'completed' ? [submissionId] : []));
	const stopped = new Map(history.settlements.flatMap(({ submissionId, outcome }) =>
		outcome === 'completed' ? [] : [[submissionId, outcome] as const]));
	const supersededSubmissionIds = supersededFailedSubmissionIds(history);
	for (const message of history.messages) {
		if (message.submissionId && supersededSubmissionIds.has(message.submissionId)) continue;
		const text = visibleText(message);
		if (message.role === 'user') {
			if (!text) continue;
			visible.push({ ...displayedLearnerTurn(text, visible.at(-1)?.questionnaire, message.metadata?.cardHelp, message.metadata?.cardAnswer),
				...(message.metadata?.page && { page: message.metadata.page.name, pageId: message.metadata.page.id }) });
			lastShown.set(message.submissionId, visible.at(-1)!);
			continue;
		}
		// A call its reply left unfinished runs no more, and has nothing to show.
		const tools = toolsFromParts(message.parts).filter((call) => call.state !== 'running' || !stopped.has(message.submissionId ?? ''));
		const turn = displayedAssistantTurn({
			text,
			questionnaire: questionnaireFromParts(message.parts),
			submissionId: message.submissionId,
			reveal: revealFromParts(message.parts),
			modelRoute: modelRouteLabel(message.metadata),
			noLine: message.metadata?.noLine === true,
			tools,
		});
		if (!turn) {
			// The tutor's question failed and it wrote nothing: without a line, a finished reply would leave the learner's words unanswered.
			if (finished.has(message.submissionId ?? '') && questionFailed(tools)) {
				visible.push({ role: 'Assistant', text: failedQuestionText });
			}
			continue;
		}
		visible.push(turn);
		lastShown.set(message.submissionId, turn);
	}
	for (const [submissionId, outcome] of stopped) {
		const turn = lastShown.get(submissionId);
		if (turn) turn.stopped = outcome;
	}
	return visible;
}

/** Each learner turn in the words the learner saw, with the visible question it answered, for the
 * journal (#395). Hint and "I don't know" presses and steering controls are not the learner's words, so
 * they stay out; a failed send that was sent again counts once, as the transcript shows it. */
export function learnerWordsFromHistory(
	history: Pick<WireSnapshot, 'messages' | 'settlements'>,
): { submissionId: string; words: string; question?: string }[] {
	const words: { submissionId: string; words: string; question?: string }[] = [];
	const supersededSubmissionIds = supersededFailedSubmissionIds(history);
	let last: DisplayedTurn | undefined;
	for (const message of history.messages) {
		if (message.submissionId && supersededSubmissionIds.has(message.submissionId)) continue;
		const text = visibleText(message);
		if (message.role === 'user') {
			if (!text) continue;
			const turn = displayedLearnerTurn(text, last?.questionnaire, message.metadata?.cardHelp, message.metadata?.cardAnswer);
			const question = last?.role === 'Assistant' ? plainQuestion(last.text, last.questionnaire?.items[0]?.prompt) : '';
			if (message.submissionId && !isHelpAction(turn) && turn.learnerKind !== 'steering') {
				words.push({ submissionId: message.submissionId, words: turn.shownText ?? turn.text, ...(question ? { question } : {}) });
			}
			last = turn;
			continue;
		}
		last = displayedAssistantTurn({ text, questionnaire: questionnaireFromParts(message.parts),
			reveal: revealFromParts(message.parts), tools: toolsFromParts(message.parts) }) ?? last;
	}
	return words;
}

/** The question a journal entry answered, in one plain line. The journal shows it whole, so it
 * keeps only the asking part: the card's own prompt when there is one, else the last bold span that asks
 * something, else the tutor's last paragraph that asks something (or its last paragraph). Feedback before it, code and the ASCII skill map stay out. */
function plainQuestion(text: string, prompt?: string): string {
	if (prompt) return plainLine(prompt);
	const prose = text.split(/```[\s\S]*?(?:```|$)/u);
	// The tutor bolds the question it is asking; that span is the question, without any lead-in.
	const bold = prose.flatMap((part) => [...part.matchAll(/(\*\*|__)([^\n]+?)\1/gu)].map((match) => match[2]!))
		.findLast((span) => span.includes('?'));
	if (bold) { const line = plainLine(bold); return line.charAt(0).toUpperCase() + line.slice(1); }
	const paragraphs = prose.flatMap((part) => part.split(/\n\s*\n/u)).map(plainLine).filter(Boolean);
	return askingPart(paragraphs.findLast((paragraph) => paragraph.includes('?')) ?? paragraphs.at(-1) ?? '');
}

/** A long paragraph often opens with feedback ("That's right. Now, …?"), which would fill the two lines
 * the journal shows. Drop leading sentences that ask nothing until the rest is short enough to show. */
function askingPart(paragraph: string): string {
	const sentences = paragraph.split(/(?<=[.!?])\s+(?=[A-Z"'(])/u);
	while (sentences.length > 1 && !sentences[0]!.includes('?') && sentences.join(' ').length > 160) sentences.shift();
	return sentences.join(' ');
}

function plainLine(markdown: string): string {
	// Emphasis marks come off outside code spans only, so `n * f(n - 1)` keeps its stars.
	return markdown.split(/(`[^`\n]*`)/u).map((part) => part.startsWith('`') && part.endsWith('`') && part.length > 1 ? part.slice(1, -1)
		: part.replace(/(\*\*|__)(.+?)\1/gu, '$2').replace(/\*(\S(?:.*?\S)?)\*/gu, '$1'))
		.join('').replace(/^\s{0,3}(?:#{1,6}\s+|>\s?|[-*]\s+)/gmu, '').replace(/\s+/gu, ' ').trim();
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
	let start = lastReply > 0 && items[lastReply - 1]?.role === 'You' ? lastReply - 1 : lastReply;
	// A hint answers the open question, so that question stays on screen above it, not in the earlier steps.
	while (items[start]?.role === 'You' && items[start]?.text === hintRequestText && items[start - 1] && closesBeat(items[start - 1]!.role)) {
		start -= 1;
		if (items[start - 1]?.role === 'You' && items[start - 1]?.text === hintRequestText) start -= 1;
	}
	return { earlier: items.slice(0, start), current: items.slice(start) };
}

/** A hint answers the open question, so it is written on the back of that question's card (Jon, 2027-01-02) instead of
 * standing as turns of its own. This finds the latest hint that folds so: the question it is for, the hint itself
 * ('waiting' while the tutor writes it) and the turns it replaces. A hint whose question ends on no card, or whose request
 * failed, stays as turns. */
export function foldedHint(current: readonly DisplayedTurn[], writing: boolean, carded: (turn: DisplayedTurn) => boolean):
	{ question: number; hint: { text: string } | 'waiting'; hidden: ReadonlySet<number> } | undefined {
	const asked = current.findLastIndex((turn) => turn.role === 'You' && turn.learnerKind === 'hint-request');
	const question = current[asked - 1];
	if (asked < 1 || question?.role !== 'Assistant' || !carded(question)) return undefined;
	if (asked === current.length - 1) return writing ? { question: asked - 1, hint: 'waiting', hidden: new Set([asked]) } : undefined;
	const hint = current[asked + 1];
	if (asked !== current.length - 2 || hint?.role !== 'Assistant' || !hint.text.trim() || hint.questionnaire) return undefined;
	return { question: asked - 1, hint: { text: hint.text }, hidden: new Set([asked, asked + 1]) };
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
