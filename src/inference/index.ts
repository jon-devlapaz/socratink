import type { ChatModel, Tutor } from '../config/chat-model.ts';
import { appConfig } from '../config/app.config.ts';
import { userIdFromConversationId } from '../config/session.ts';
import { resolveChatModel, resolveRoleModel, resolveSecondTutor, type ChatModelEnvironment } from './operator.ts';
import type { ModelConfig, ModelRole, ModelSelection } from '../server/durable/contract.ts';

type InferenceRoute = 'gateway' | 'openai' | 'anthropic' | 'local';
export type InferenceStatus = { state: 'ready'; route: InferenceRoute } | { state: 'unconfigured' };

export class InferenceUnavailableError extends Error {
	constructor() { super('No model provider is configured.'); this.name = 'InferenceUnavailableError'; }
}

export function createInference(options: { operator: () => ChatModel | undefined; baseline?: () => ChatModel | undefined;
	/** A job's own model, or undefined when it runs on the conversation's. */
	role?: (role: ModelRole) => { model: ChatModel | undefined } | undefined }) {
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
		/** The model ids of tutor "a" and tutor "b" when both are set up, for the Settings pick. */
		tutorModels(): [string, string] | undefined {
			const operator = options.operator();
			const baseline = options.baseline?.();
			return operator && baseline ? [operator.modelId, baseline.modelId] : undefined;
		},
		/** The selection stored with a learner message. Tutor "b" names the baseline when there is one. */
		async selection(tutor?: Tutor): Promise<ModelSelection> {
			const operator = operatorModel();
			const model = tutor === 'b' ? options.baseline?.() ?? operator : operator;
			return { provider: model.providerId, modelId: model.modelId };
		},
		/** A stored selection changes the route only when it names the baseline. Any other
		 * saved selection, old ones included, gets the operator's model. A job with a model of its own gets that one,
		 * whichever tutor the learner picked. */
		async resolveModel(conversationId: string, selection?: ModelSelection, role?: ModelRole): Promise<ModelConfig> {
			if (!userIdFromConversationId(conversationId)) throw new Error('Conversation must belong to a learner.');
			const own = role && options.role?.(role);
			if (own) {
				if (!own.model) throw new InferenceUnavailableError();
				return modelConfig(own.model);
			}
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

/** The app's tutor routes: learner text reaches the operator's model, or the second tutor when
 * SOCRATINK_TUTOR_MODEL_B is set and the learner picked "b" in Settings (Jon, 2026-12-15). The AI Gateway
 * is never a tutor route (Jon, 2026-12-13, #261); resolveBaselineModel stays for offline evals only. */
export function appInference(environment: ChatModelEnvironment): Inference {
	return createInference({ operator: () => resolveChatModel(environment), baseline: () => resolveSecondTutor(environment),
		role: (role) => resolveRoleModel(environment, role) });
}
