export const chatProviderId = 'jon-local';

export type ChatModel = {
	readonly providerId: typeof chatProviderId;
	readonly baseUrl: string;
	readonly modelId: string;
	readonly apiKey: string | undefined;
	readonly reasoning: boolean;
	readonly contextWindow: number;
	readonly maxTokens: number;
	readonly fallbackModelIds?: readonly string[];
	/** Set when the model is called through OpenAI's Responses API or Anthropic's Messages API. */
	readonly api?: ModelApi;
	readonly reasoningEffort?: ReasoningEffort;
};

export type ModelApi = 'openai-responses' | 'anthropic-messages';

export const reasoningEfforts = ['minimal', 'low', 'medium', 'high'] as const;
export type ReasoningEffort = typeof reasoningEfforts[number];

/** Which tutor a learner message asks for when two are set up side by side:
 * "a" is the operator's model, "b" the baseline it replaced. The learner sees only the letters. */
export type Tutor = 'a' | 'b';
export const isTutor = (value: unknown): value is Tutor => value === 'a' || value === 'b';
