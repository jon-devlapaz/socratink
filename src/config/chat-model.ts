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
	/** Set when the model is called through OpenAI's Responses API. */
	readonly api?: 'openai-responses';
	readonly reasoningEffort?: ReasoningEffort;
};

export const reasoningEfforts = ['minimal', 'low', 'medium', 'high'] as const;
export type ReasoningEffort = typeof reasoningEfforts[number];
