import type { ChatModel, Tutor } from '../config/chat-model.ts';
import { appConfig } from '../config/app.config.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { resolveChatModel, type ChatModelEnvironment } from './operator.ts';
import type { ModelConfig, ModelSelection } from '../server/durable/contract.ts';

type InferenceRoute = 'gateway' | 'openai' | 'anthropic' | 'local';
export type InferenceStatus = { state: 'ready'; route: InferenceRoute } | { state: 'unconfigured' };

export class InferenceUnavailableError extends Error {
	constructor() { super('No model provider is configured.'); this.name = 'InferenceUnavailableError'; }
}

export function createInference(options: { operator: () => ChatModel | undefined; baseline?: () => ChatModel | undefined }) {
	function operatorModel(): ChatModel {
		const operator = options.operator();
		if (!operator) throw new InferenceUnavailableError();
		return operator;
	}

	return {
		operatorStatus(): InferenceStatus {
			const operator = options.operator();
			if (!operator) return { state: 'unconfigured' };
			if (operator.api === 'openai-responses') return { state: 'ready', route: 'openai' };
			if (operator.api === 'anthropic-messages') return { state: 'ready', route: 'anthropic' };
			return { state: 'ready', route: operator.baseUrl === appConfig.vercelAiGatewayBaseUrl ? 'gateway' : 'local' };
		},
		/** True when a baseline is configured, so a learner message may ask for tutor "b". */
		hasBaseline(): boolean {
			return options.baseline?.() !== undefined;
		},
		/** The selection stored with a learner message. Tutor "b" names the baseline when there is one. */
		async selection(tutor?: Tutor): Promise<ModelSelection> {
			const operator = operatorModel();
			const model = tutor === 'b' ? options.baseline?.() ?? operator : operator;
			return { provider: model.providerId, modelId: model.modelId };
		},
		/** A stored selection changes the route only when it names the baseline. Any other
		 * saved selection, old ones included, gets the operator's model. */
		async resolveModel(conversationId: string, selection?: ModelSelection): Promise<ModelConfig> {
			if (!userIdFromConversationId(conversationId)) throw new Error('Conversation must belong to a learner.');
			const operator = operatorModel();
			const baseline = options.baseline?.();
			const wantsBaseline = baseline && selection && selection.modelId !== operator.modelId
				&& selection.provider === baseline.providerId && selection.modelId === baseline.modelId;
			return modelConfig(wantsBaseline ? baseline : operator);
		},
	};
}

export function modelConfig(operator: ChatModel): ModelConfig {
	return { provider: operator.providerId, modelId: operator.modelId,
		apiKey: operator.apiKey, baseUrl: operator.baseUrl, reasoning: operator.reasoning,
		contextWindow: operator.contextWindow, maxTokens: operator.maxTokens,
		...(operator.fallbackModelIds?.length ? { fallbackModelIds: operator.fallbackModelIds } : {}),
		...(operator.api ? { api: operator.api, reasoningEffort: operator.reasoningEffort } : {}) };
}

export type Inference = ReturnType<typeof createInference>;

/** The app's one tutor route: learner text reaches only the operator's model, also when a request asks
 * for tutor "b" (Jon, 2026-12-13, #261). The baseline model stays for offline evals only. */
export function appInference(environment: ChatModelEnvironment): Inference {
	return createInference({ operator: () => resolveChatModel(environment) });
}
