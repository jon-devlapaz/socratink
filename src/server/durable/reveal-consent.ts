import type { Context } from '@earendil-works/chord/context';
import type { ContextEdit, Conversation, Cursor } from '@earendil-works/pi-durable';
import { formatQuestionnaireAnswers, parseQuestionnaireDefinition, questionnaireAnswerPrefix, questionnaireFromPresentQuestion, type QuestionnaireDefinition } from '../../questionnaire.ts';
import { parseRevealDefinition, revealToolName, type RevealDefinition } from '../../reveal.ts';
import { allowsAnswer, refusesAnswer, revealCue } from '../../learning/mark-reveal.ts';
import type { Step } from '../../learning/step.ts';
import { inputKind, type ProductMessage, type Snapshot } from './contract.ts';

const tryOnceMoreCorrection = 'The learner chose Try once more. Ask one short, open-ended question about the exact situation in their last substantive message. Ask them what their own idea predicts in that situation. Do not switch topics or examples. Use only the question, ending with a question mark. Give no new facts, hints, options, preface, or comment about the choice. Do not use tools.';

type Choice = 'see-it' | 'try-once-more';
const choiceText = (card: QuestionnaireDefinition, choice: Choice) => formatQuestionnaireAnswers(card, [{ name: card.items[0]!.name, values: [choice] }]);

/** Only the actual card authorizes a choice. Send again can reach it through an uninterrupted run of identical
 * failed or stopped presses, never through a different message or a completed turn. */
export function consentChoice(snapshot: Snapshot, text: string): Choice | undefined {
	if (!text.startsWith(questionnaireAnswerPrefix)) return;
	for (let index = snapshot.submissions.length - 1; index >= 0; index--) {
		const sent = snapshot.submissions[index]!;
		if (sent.outcome === 'failed' || sent.outcome === 'aborted') {
			if (sent.text !== text || sent.page) return;
			continue;
		}
		if (sent.outcome !== 'completed') return;
		const reply = snapshot.messages.findLast((message) => message.submissionId === sent.id && message.role === 'assistant');
		const card = parseQuestionnaireDefinition(reply?.data?.questionnaire?.at(-1));
		if (card?.kind !== 'reveal-consent') return;
		return (['see-it', 'try-once-more'] as const).find((choice) => text === choiceText(card, choice));
	}
}

function isTryOnceMoreQuestion(text: string): boolean {
	const question = text.trim().replace(/^\*\*(.+)\*\*$/u, '$1');
	const body = question.slice(0, -1);
	return /[?？]$/u.test(question) && /\p{L}/u.test(body) && !/[\n:!?：！？]|[.。](?:\s|$)/u.test(body)
		&& !revealCue.test(body);
}

/** In a scripted room Socratink shows the written question again under the reply, so the tutor only invites. */
const roomTryOnceMoreCorrection = 'The learner chose Try once more on the written question. Socratink shows that question again under your reply. Reply with one short sentence that invites them to try it again. Give no facts, hints, options or answer, and ask no question. Do not use tools.';

/** Shown in place of a room reply that still breaks the rule after its correction, so the key never ends in a failure. */
export const roomTryOnceMoreLine = 'Try it once more.';

function isRoomTryOnceMoreInvitation(text: string): boolean {
	const line = text.trim();
	return /\p{L}/u.test(line) && !/[\n?？:：]/u.test(line) && line.split(/\s+/u).length <= 30 && !revealCue.test(line);
}

/** What a Try once more reply must be: the correction the tutor gets, and the test its reply must pass. */
export function tryOnceMoreRule(step: Step | undefined): { correction: string; accepts: (text: string) => boolean; fallback?: string } {
	return step?.kind === 'room-help'
		? { correction: roomTryOnceMoreCorrection, accepts: isRoomTryOnceMoreInvitation, fallback: roomTryOnceMoreLine }
		: { correction: tryOnceMoreCorrection, accepts: isTryOnceMoreQuestion };
}

export async function rejectedTryOnceMoreEdits(root: Conversation, previous: Snapshot['submissions'][number] | undefined,
	context: Context): Promise<ContextEdit[]> {
	if (!previous?.tryOnceMore) return [];
	// The browser projection accepts only the last candidate of a completed guarded turn.
	let keepQuestion = previous.outcome === 'completed';
	const edits: ContextEdit[] = [];
	let cursor: Cursor | undefined;
	do {
		const page = await root.entries({ order: 'descending' }, 100, cursor, context);
		for (const entry of page.items) {
			if (entry.kind === inputKind) return edits;
			if (entry.kind === 'pi.assistant' && keepQuestion) {
				keepQuestion = false;
			} else if (entry.model?.some((message) => message.role !== 'system')) {
				edits.push({ action: 'omit', target: entry.id });
			}
		}
		cursor = page.next;
	} while (cursor);
	return edits;
}

function protectedReveal(message: ProductMessage, permission: boolean, refused: boolean): RevealDefinition | undefined {
	// The learner chose See it or asked for the answer in words, so no card stands between
	// them and the next reveal, even when the tutor renames its target.
	if (permission) return undefined;
	const reveals = [
		...(message.data?.reveal ?? []),
		...(message.tools ?? []).filter((tool) => tool.name === revealToolName && !tool.isError).map((tool) => tool.input),
	].map(parseRevealDefinition);
	return reveals.find((reveal) => reveal && (refused || !reveal.requested) && (reveal.kind === 'full_answer' || reveal.kind === 'worked_example'));
}

function consentCard(reveal: RevealDefinition): QuestionnaireDefinition {
	return {
		...questionnaireFromPresentQuestion({
			prompt: reveal.kind === 'full_answer' ? 'I can show a full answer.' : 'I can show a worked example.',
			choices: [{ value: 'see-it', label: 'See it' }, { value: 'try-once-more', label: 'Try once more' }],
		}),
		kind: 'reveal-consent',
	};
}

export function withRevealConsent(snapshot: Snapshot, consentRequired: ReadonlySet<string>): Snapshot {
	let pending: string | undefined;
	let permission = false;
	let refused = false;
	const completed = new Set(snapshot.submissions.filter((s) => s.outcome === 'completed').map((s) => s.id));
	const attempts = new Map(snapshot.submissions.filter((s) => s.tryOnceMore).map((s) => [s.id, tryOnceMoreRule(s.step)]));
	const failed = new Set<string>();
	const messages = snapshot.messages.flatMap((message): ProductMessage[] => {
		if (message.role === 'user') {
			// Keep only the exact See it response while interrupted. A new request in words grants no permission for later.
			const pressed = pending === message.text && !message.metadata?.page;
			permission = pressed || allowsAnswer(message.text);
			refused = refusesAnswer(message.text);
			if (!pressed || completed.has(message.submissionId)) pending = undefined;
			return [message];
		}
		const rule = attempts.get(message.submissionId);
		if (rule) {
			if (!completed.has(message.submissionId)) return [];
			if (!message.tools?.length && !message.data?.reveal?.length && rule.accepts(message.text)) return [message];
			if (rule.fallback) return [{ role: 'assistant', submissionId: message.submissionId, text: rule.fallback, metadata: message.metadata }];
			failed.add(message.submissionId);
			return [];
		}
		if (!consentRequired.has(message.submissionId)) return [message];
		const reveal = protectedReveal(message, permission, refused);
		if (reveal) {
			if (completed.has(message.submissionId)) {
				const card = consentCard(reveal);
				pending = choiceText(card, 'see-it');
				return [{ role: 'assistant', submissionId: message.submissionId, text: '',
					data: { questionnaire: [card] }, metadata: message.metadata }];
			}
			return [{ role: 'assistant', submissionId: message.submissionId, text: '' }];
		}
		return [message];
	});
	return { ...snapshot, messages, submissions: snapshot.submissions.map((s) => failed.has(s.id)
		? { ...s, outcome: 'failed', error: 'Socratink could not prepare a question. Try again.' } : s) };
}
