import { appConfig } from '../../config/app.config.ts';
import type { ModelConfig } from './contract.ts';

/** A small decision model reads each reply the tutor did not mark and says whether it taught.
 * The tutor writes; code keeps the record. The route has zero data retention and no training. */
export const observerModelId = 'typesafe-ai/jev';
const timeoutMs = 4_000;
// Decision models live under the AI SDK gateway path, not the OpenAI-compatible /v1 path.
export const observerUrl = 'https://ai-gateway.vercel.sh/v4/ai/decision-model';

export type Observe = (reply: { learnerText: string; assistantText: string }) => Promise<boolean>;

/** Option names carry the meaning: decision models follow the name more than its description. */
const criteria = {
	question_or_feedback_only: 'The reply only asks a question, or says whether the learner\'s answer was right, without explaining anything new.',
	hint: 'The reply nudges toward the idea, such as a clue or a narrower question, without stating it.',
	new_explanation: 'The reply states or explains content the learner had not given: part of the idea, a worked example, or the answer.',
} as const;

/** True when the observer judges the reply taught (a hint or more). Any failure answers false,
 * so the turn goes on as it would without the observer. */
export function teachingObserver(config: ModelConfig, request: typeof fetch = fetch,
	onError: (reason: string) => void = () => {}): Observe | undefined {
	if (config.baseUrl !== appConfig.vercelAiGatewayBaseUrl || !config.apiKey) return undefined;
	return async ({ learnerText, assistantText }) => {
		try {
			const response = await request(observerUrl, {
				method: 'POST',
				headers: { 'content-type': 'application/json', authorization: `Bearer ${config.apiKey}`,
					// A Vercel OIDC token is a JWT; an AI Gateway key is not.
					'ai-gateway-auth-method': config.apiKey!.split('.').length === 3 ? 'oidc' : 'api-key',
					'ai-gateway-protocol-version': '0.0.1',
					'ai-decision-model-specification-version': '4', 'ai-model-id': observerModelId },
				body: JSON.stringify({
					stateParts: [{ type: 'json', value: { learner_message: learnerText, tutor_reply: assistantText } }],
					questions: { taught: { type: 'choice',
						instructions: 'A tutor replied to a learner. What did the tutor reply give the learner?', criteria } },
				}),
				signal: AbortSignal.timeout(timeoutMs),
			});
			if (!response.ok) {
				onError(`HTTP ${response.status}`);
				return false;
			}
			const body = await response.json() as { answers?: { taught?: { type?: string; probabilities?: Record<string, number> } } };
			const answer = body.answers?.taught;
			if (answer?.type !== 'choice' || !answer.probabilities) {
				onError(answer?.type === 'refusal' ? 'refused' : 'no answer');
				return false;
			}
			return 1 - (answer.probabilities.question_or_feedback_only ?? 1) >= 0.5;
		} catch (error) {
			onError(error instanceof Error ? error.name : 'error');
			return false;
		}
	};
}
