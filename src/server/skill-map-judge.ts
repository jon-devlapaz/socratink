import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { normalizeContext } from '@earendil-works/pi-ai/utils/transcript';
import { userIdFromConversationId } from '../config/session.ts';
import { draftMap, gradeAnswer, type Complete } from '../learning/skill-map-grader.ts';
import type { QuestionnaireDefinition } from '../questionnaire.ts';
import type { ModelConfig, ProductMessage, Snapshot } from './durable/contract.ts';
import { operatorApiModel } from './durable/provider.ts';
import type { SkillMapStore } from './skill-map-store.ts';

/** After a learner turn completes, draws the conversation's first skill map if it has none, then
 * grades the learner's answer to the tutor's previous message and stores the check (#290 slice 2).
 * Runs beside the tutor, never inside it: the tutor's prompt and tools are unchanged, and nothing
 * here is shown to the learner yet. Learner text goes only to the conversation's own model. */

export type Judged = { map?: 'drawn' | 'skipped' | 'failed'; grade?: 'recorded' | 'skipped' | 'failed' | 'already' };

export async function judgeSubmission(options: { store: SkillMapStore; complete: Complete; conversationId: string;
	snapshot: Snapshot; submissionId: string; now?: Date }): Promise<Judged> {
	const { store, complete, conversationId, snapshot, submissionId } = options;
	const now = options.now ?? new Date();
	const owner = userIdFromConversationId(conversationId);
	const index = snapshot.submissions.findIndex((entry) => entry.id === submissionId);
	const submission = snapshot.submissions[index];
	if (!owner || submission?.outcome !== 'completed') return {};
	const judged: Judged = {};
	let map = await store.latestMap(conversationId, [owner]);
	if (!map) {
		const drafted = await draftMap(complete, snapshot.submissions.slice(0, index + 1).map((entry) => entry.text));
		if (!drafted.ok) return { map: 'failed' };
		if ('skipped' in drafted) return { map: 'skipped' };
		await store.saveMap(conversationId, drafted.map, now);
		// Another tab may have saved its own first map at the same moment; grade against the stored one.
		map = await store.latestMap(conversationId, [owner]) ?? drafted.map;
		judged.map = 'drawn';
	}
	const previous = snapshot.submissions[index - 1];
	const question = previous && snapshot.messages.findLast((message) => message.role === 'assistant' && message.submissionId === previous.id);
	if (!question) return judged;
	const checks = await store.checks(conversationId, [owner]);
	if (checks.some((check) => check.submissionId === submissionId)) return { ...judged, grade: 'already' };
	const graded = await gradeAnswer(complete, { map, checks, reveals: [], question: questionOf(question), answer: submission.text,
		submissionId, callId: `grade-${submissionId}`, turn: index, at: now.toISOString() });
	if (!graded.ok) return { ...judged, grade: 'failed' };
	if ('skipped' in graded) return { ...judged, grade: 'skipped' };
	await store.recordCheck(conversationId, graded.check);
	return { ...judged, grade: 'recorded' };
}

/** What the learner read: the reply text, and a card's prompt and choices. */
function questionOf(message: ProductMessage): string {
	const item = (message.data?.questionnaire?.[0] as QuestionnaireDefinition | undefined)?.items[0];
	return [message.text, ...(item ? [item.prompt, ...item.choices.map((choice) => `- ${choice.label}`)] : [])].join('\n');
}

/** One plain completion on the conversation's model, for the map and grade calls. */
export function completeWith(config: ModelConfig): Complete {
	const model = operatorApiModel(config);
	return async (prompt) => {
		const reply = await openAICompletionsApi().streamSimple(model,
			normalizeContext({ messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] }),
			{ apiKey: config.apiKey, maxTokens: model.maxTokens, signal: AbortSignal.timeout(60_000) }).result();
		// The provider's reason, never the prompt: the app logs only that a judge call failed.
		if (reply.stopReason === 'error' || reply.stopReason === 'aborted') {
			throw new Error(`The skill map call did not complete (${reply.stopReason}: ${reply.errorMessage ?? 'no reason given'}).`);
		}
		return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
	};
}
