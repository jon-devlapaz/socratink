// The model that plays the learner in model-learner scenarios. By default it is the tutor's own model,
// so the tutor grades a learner it also writes. SOCRATINK_LEARNER_MODEL names a Claude model that plays
// the learner instead, called with ANTHROPIC_API_KEY, so student and teacher are different models.
import { appConfig } from '../../src/config/app.config.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';

export type LearnerEnvironment = { SOCRATINK_LEARNER_MODEL?: string; ANTHROPIC_API_KEY?: string };

/** The learner's model, undefined for the tutor's own, or a reason it cannot be used. */
export function learnerModel(environment: LearnerEnvironment): { config?: ModelConfig; problem?: string } {
	const modelId = environment.SOCRATINK_LEARNER_MODEL?.trim();
	if (!modelId) return {};
	if (!modelId.startsWith('claude-')) return { problem: `SOCRATINK_LEARNER_MODEL must name a claude- model, not ${modelId}.` };
	const apiKey = environment.ANTHROPIC_API_KEY?.trim();
	if (!apiKey) return { problem: 'SOCRATINK_LEARNER_MODEL is set, but ANTHROPIC_API_KEY is not.' };
	return { config: { provider: 'anthropic-learner', modelId, apiKey, baseUrl: appConfig.anthropicBaseUrl, api: 'anthropic-messages',
		reasoningEffort: 'low', reasoning: true, contextWindow: 200_000, maxTokens: 2_000 } };
}
