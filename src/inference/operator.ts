import { appConfig } from '../config/app.config.ts';
import { chatProviderId, reasoningEfforts, type ChatModel, type ReasoningEffort } from '../config/chat-model.ts';
import type { ModelRole } from '../server/durable/contract.ts';

export type ChatModelEnvironment = {
	readonly VERCEL?: string;
	readonly JON_LOCAL_API_KEY?: string;
	readonly JON_LOCAL_BASE_URL?: string;
	readonly JON_LOCAL_MODEL_ID?: string;
	readonly AI_GATEWAY_API_KEY?: string;
	readonly VERCEL_OIDC_TOKEN?: string;
	readonly SOCRATINK_TUTOR_MODEL?: string;
	readonly SOCRATINK_TUTOR_EFFORT?: string;
	readonly SOCRATINK_GRADER_MODEL?: string;
	readonly SOCRATINK_GRADER_EFFORT?: string;
	readonly SOCRATINK_DRAFTER_MODEL?: string;
	readonly SOCRATINK_DRAFTER_EFFORT?: string;
	/** Turns the short tutor on in library rooms, and names its model. */
	readonly SOCRATINK_ROOM_TUTOR_MODEL?: string;
	readonly SOCRATINK_TUTOR_MODEL_B?: string;
	readonly ANTHROPIC_API_KEY?: string;
};

const localChatModelLimits = {
	reasoning: true,
	contextWindow: 1_048_576,
	maxTokens: 131_100,
} as const;

const hostedGatewayLimits = {
	reasoning: true,
	contextWindow: 204_800,
	maxTokens: 32_768,
} as const;

const openAiTutorLimits = {
	reasoning: true,
	contextWindow: 204_800,
	maxTokens: 16_000,
} as const;

/** The operator's model, or undefined when a hosted deploy has no credential.
 * SOCRATINK_TUTOR_MODEL names an OpenAI model that is called directly through the
 * Responses API with JON_LOCAL_API_KEY, or a Claude model (`claude-…`) called through
 * Anthropic's Messages API with ANTHROPIC_API_KEY. It never falls back to another model:
 * without its key there is no model. Both run at SOCRATINK_TUTOR_EFFORT, low when unset,
 * so two tutors compared side by side think at the same level. Unset, the routes below apply. */
export function resolveChatModel(environment: ChatModelEnvironment): ChatModel | undefined {
	const tutorModel = environment.SOCRATINK_TUTOR_MODEL?.trim();
	if (tutorModel) {
		const claude = tutorModel.startsWith('claude-');
		const apiKey = (claude ? environment.ANTHROPIC_API_KEY : environment.JON_LOCAL_API_KEY)?.trim();
		if (!apiKey) return undefined;
		const effort = environment.SOCRATINK_TUTOR_EFFORT?.trim();
		return {
			providerId: chatProviderId,
			baseUrl: claude ? appConfig.anthropicBaseUrl : appConfig.openAiBaseUrl,
			modelId: tutorModel,
			apiKey,
			api: claude ? 'anthropic-messages' : 'openai-responses',
			reasoningEffort: reasoningEfforts.includes(effort as ReasoningEffort) ? effort as ReasoningEffort : 'low',
			...openAiTutorLimits,
		};
	}
	if (environment.VERCEL === '1') {
		const apiKey = environment.AI_GATEWAY_API_KEY ?? environment.VERCEL_OIDC_TOKEN;
		if (!apiKey) return undefined;
		return {
			providerId: chatProviderId,
			baseUrl: appConfig.vercelAiGatewayBaseUrl,
			modelId: appConfig.vercelAiGatewayModelId,
			fallbackModelIds: appConfig.vercelAiGatewayFallbackModelIds,
			apiKey,
			...hostedGatewayLimits,
		};
	}

	return {
		providerId: chatProviderId,
		baseUrl: environment.JON_LOCAL_BASE_URL?.trim() || appConfig.defaultLocalBaseUrl,
		modelId: environment.JON_LOCAL_MODEL_ID?.trim() || appConfig.defaultLocalModelId,
		apiKey: environment.JON_LOCAL_API_KEY,
		...localChatModelLimits,
	};
}

/** Whether a job has a model or effort of its own, and that model. With only one of the two set, the other is the tutor's.
 * `model` is undefined when its key is missing: the job then has no model, and never quietly runs on the tutor's. */
export function resolveRoleModel(environment: ChatModelEnvironment, role: ModelRole): { model: ChatModel | undefined } | undefined {
	const [model, effort] = role === 'room' ? [environment.SOCRATINK_ROOM_TUTOR_MODEL?.trim(), undefined]
		: role === 'grader' ? [environment.SOCRATINK_GRADER_MODEL?.trim(), environment.SOCRATINK_GRADER_EFFORT?.trim()]
		: [environment.SOCRATINK_DRAFTER_MODEL?.trim(), environment.SOCRATINK_DRAFTER_EFFORT?.trim()];
	if (!model && !effort) return undefined;
	return { model: resolveChatModel({ ...environment, SOCRATINK_TUTOR_MODEL: model || environment.SOCRATINK_TUTOR_MODEL,
		SOCRATINK_TUTOR_EFFORT: effort || environment.SOCRATINK_TUTOR_EFFORT }) };
}

/** The model the tutor model setting replaced, for comparing the two side by side.
 * Undefined when the setting is unset: there is then only one tutor. */
export function resolveBaselineModel(environment: ChatModelEnvironment): ChatModel | undefined {
	if (!environment.SOCRATINK_TUTOR_MODEL?.trim()) return undefined;
	return resolveChatModel({ ...environment, SOCRATINK_TUTOR_MODEL: undefined });
}

/** The second tutor a learner may pick in Settings: SOCRATINK_TUTOR_MODEL_B, an OpenAI or Claude model
 * called like SOCRATINK_TUTOR_MODEL with its own key. Undefined when unset, when its key is missing, or
 * when it names the first tutor's model. Never the AI Gateway (#261). */
export function resolveSecondTutor(environment: ChatModelEnvironment): ChatModel | undefined {
	const modelId = environment.SOCRATINK_TUTOR_MODEL_B?.trim();
	if (!modelId || modelId === environment.SOCRATINK_TUTOR_MODEL?.trim()) return undefined;
	return resolveChatModel({ ...environment, SOCRATINK_TUTOR_MODEL: modelId });
}
