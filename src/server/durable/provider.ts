import {
	createAssistantMessageEventStream, createModels, createProvider,
	type Api, type AssistantMessage, type AssistantMessageEventStream, type Context, type Message,
	type Model, type SimpleStreamOptions, type StreamOptions,
} from '@earendil-works/pi-ai';
import { anthropicMessagesApi } from '@earendil-works/pi-ai/api/anthropic-messages.lazy';
import { openAICompletionsApi } from '@earendil-works/pi-ai/api/openai-completions.lazy';
import { openAIResponsesApi } from '@earendil-works/pi-ai/api/openai-responses.lazy';
import { anthropicProvider } from '@earendil-works/pi-ai/providers/anthropic';
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai';
import { appConfig } from '../../config/app.config.ts';
import { modelRouteFromMetadata, routingFromHeaders, type ModelRouteRecord } from '../../config/model-route.ts';
import type { ReasoningEffort } from '../../config/chat-model.ts';
import { shortPrompt } from '../../learning/short-tutor.ts';
import type { EngineOptions, ModelConfig, ModelSelection, TurnTokens } from './contract.ts';
import { startCall } from '../trace-calls.ts';

export const modelRef = { provider: 'socratink', modelId: 'selected' };
type RoutedMessage = AssistantMessage & { socratinkRoute?: ModelRouteRecord };

/** Each conversation owns its resolver; keys never enter model history.
 * onResolved sees each resolved config, for logs; it must not keep the key.
 * onTokens sees the token counts of each finished model call.
 * With options.trace, each call writes its request and reply to the trace store under the learner turn
 * that submissionId names. */
export function conversationModels(options: EngineOptions, conversationId: string,
	selection: () => Promise<{ selection?: ModelSelection; short?: true } | undefined>, onResolved?: (config: ModelConfig) => void,
	onTokens?: (tokens: TurnTokens) => void, submissionId?: () => string | undefined) {
	const models = createModels();
	const traceStore = options.trace;
	let current: { config: ModelConfig; model: OperatorModel; short?: true } | undefined;
	const catalogModel = openaiProvider().getModels().find((model) => model.id === 'gpt-5-nano');
	if (!catalogModel) throw new Error('The installed Pi catalog lacks the bootstrap model.');
	function select(config: ModelConfig): NonNullable<typeof current> {
		return { config, model: operatorApiModel(config) };
	}
	function requestOptions<T extends StreamOptions | SimpleStreamOptions>(request: T | undefined) {
		if (!current) throw new Error('Model credentials have not been resolved.');
		const selected = current;
		let route: ModelRouteRecord | undefined;
		let fallbackAttempts = 0;
		const options = { ...request, apiKey: selected.config.apiKey, ...effortOptions(selected.config),
			maxTokens: Math.min(request?.maxTokens ?? selected.model.maxTokens, selected.model.maxTokens),
			onPayload: async (params: unknown, model: Model<Api>) => {
				const next = fitToolChoice((await request?.onPayload?.(params, model)) ?? params, selected.model.api);
				const fallbacks = selected.config.fallbackModelIds;
				const hostedTutor = selected.model.baseUrl === appConfig.vercelAiGatewayBaseUrl
					&& selected.model.id === appConfig.vercelAiGatewayModelId;
				if (!hostedTutor && !fallbacks?.length) return next;
				return {
					...(next as object),
					...(fallbacks?.length ? { models: [...fallbacks] } : {}),
					...(hostedTutor ? { reasoning: { effort: 'none' } } : {}),
				};
			},
			onResponse: async (response: Parameters<NonNullable<StreamOptions['onResponse']>>[0], model: Model<Api>) => {
				const captured = routingFromHeaders(response.headers);
				fallbackAttempts = captured.fallbackAttempts || fallbackAttempts;
				if (captured.routedModel) route = { routedModel: captured.routedModel, ...(fallbackAttempts ? { fallbackAttempts } : {}) };
				await request?.onResponse?.(response, model);
			},
		};
		const traced = (context: Context) => traceStore ? startCall({ store: traceStore, conversationId, operation: 'tutor',
			...(submissionId?.() ? { submissionId: submissionId()! } : {}) }, selected.config, context) : undefined;
		return { selected, options, traced, route: (message: AssistantMessage) => {
			// pi-ai records the chunk's model only when it differs from the request, so a
			// reply with no other source came from the model that was asked for.
			const routedModel = route?.routedModel ?? message.responseModel?.trim()
				?? (message.stopReason === 'error' ? undefined : selected.model.id);
			return routedModel ? { routedModel, ...(fallbackAttempts ? { fallbackAttempts } : {}) } : undefined;
		} };
	}
	models.setProvider(createProvider({
		id: modelRef.provider,
		models: [{ ...catalogModel, id: modelRef.modelId, name: 'Socratink model', provider: modelRef.provider }],
		auth: { apiKey: { name: 'Socratink operator credential', resolve: async () => {
			// The short tutor has its own model, whichever the learner picked, and is offered no tools.
			const chosen = await selection();
			current = { ...select(await (chosen?.short ? options.resolveModel(conversationId, undefined, 'room') : options.resolveModel(conversationId, chosen?.selection))),
				...(chosen?.short ? { short: true } : {}) };
			onResolved?.(current.config);
			return { auth: { apiKey: current.config.apiKey } };
		} } },
		api: {
			stream: (_model, asked, request) => {
				const resolved = requestOptions(request);
				const context = resolved.selected.short ? shortOnly(asked) : asked;
				return withRoute(operatorApi(resolved.selected.model).stream(resolved.selected.model, context, resolved.options), resolved.route, resolved.selected.config.apiKey, onTokens,
					resolved.traced(context));
			},
			streamSimple: (_model, asked, request) => {
				const resolved = requestOptions(request);
				const context = resolved.selected.short ? shortOnly(asked) : asked;
				return withRoute(operatorApi(resolved.selected.model).streamSimple(resolved.selected.model, context, resolved.options), resolved.route, resolved.selected.config.apiKey, onTokens,
					resolved.traced(context));
			},
		},
	}));
	return models;
}

/** The short tutor's request, with no tools. Pi goes on with the chat's own messages when the hook that writes this request fails (extension.ts beforeRequest),
 * for one when the answer got no mark. Those hold the other tutor's prompt and no word on what is open, so they are never sent and the turn fails. */
function shortOnly<Asked extends Context>(asked: Asked): Asked {
	const system = asked.messages[0];
	if (!(system?.role === 'system' && typeof system.content === 'string' && system.content.startsWith(shortPrompt))) throw new Error('The short tutor has no request for this message.');
	return { ...asked, tools: undefined };
}

type OperatorModel = Model<'openai-completions'> | Model<'openai-responses'> | Model<'anthropic-messages'>;

/** The reasoning options Pi reads for a config's effort. The Responses API reads `reasoningEffort`
 * in stream and `reasoning` in streamSimple; Anthropic's Messages API reads `effort` with thinking on
 * in stream and `reasoning` in streamSimple. "minimal" has no Claude level, so it runs at low. */
function effortOptions(config: ModelConfig) {
	const effort = config.reasoningEffort;
	if (!effort) return {};
	if (config.api === 'openai-responses') return { reasoningEffort: effort, reasoning: effort };
	if (config.api === 'anthropic-messages') {
		const level = effort === 'minimal' ? 'low' : effort;
		return { thinkingEnabled: true, effort: level, reasoning: level };
	}
	return {};
}

/** Claude models newer than the installed Pi catalog, each with the listed model whose limits and thinking support it shares
 * (Pi 1.12.0 lists each pair with the same values). Remove an entry once the installed Pi lists the model. */
const sameAsListed: Record<string, string> = { 'claude-sonnet-5-6': 'claude-sonnet-5-5', 'claude-opus-5-6': 'claude-opus-5-5',
	'claude-fable-5-2': 'claude-fable-5-1' };

/** The model Pi calls for a resolved operator config: OpenAI-compatible chat
 * completions, or OpenAI's Responses API or Anthropic's Messages API when the config
 * names it. Refuses a config without the operator provider, endpoint and limits. */
function operatorApiModel(config: ModelConfig): OperatorModel {
	if (config.provider !== 'jon-local' || !config.baseUrl || !config.contextWindow || !config.maxTokens) {
		throw new Error('The operator model requires its configured endpoint and limits.');
	}
	if (config.api === 'anthropic-messages') {
		// Claude models differ in thinking and effort support, so the catalog entry supplies
		// those flags; the config supplies the endpoint and a lower output limit.
		const listed = anthropicProvider().getModels();
		const catalog = listed.find((model) => model.id === config.modelId) ?? listed.find((model) => model.id === sameAsListed[config.modelId]);
		if (!catalog) throw new Error(`The installed Pi catalog has no Claude model named ${config.modelId}.`);
		// Room and card notes are later system messages. Sent natively, Pi puts them after the learner's message and
		// Claude took them for pasted text, losing the room's opening question (prod, 2026-12-15). Folded into the
		// instructions, as OpenAI gets them, they read as the app's own.
		return { ...catalog, id: config.modelId, name: config.modelId, provider: config.provider, baseUrl: config.baseUrl, maxTokens: Math.min(config.maxTokens, catalog.maxTokens),
			compat: { ...catalog.compat, supportsMidConvoSystemMessages: false },
			cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } };
	}
	const model = {
		id: config.modelId, name: config.modelId,
		provider: config.provider, baseUrl: config.baseUrl, reasoning: config.reasoning ?? false,
		input: ['text' as const], contextWindow: config.contextWindow, maxTokens: config.maxTokens,
		cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
	};
	if (config.api === 'openai-responses') return { ...model, api: 'openai-responses' };
	return { ...model, api: 'openai-completions',
		compat: { supportsReasoningEffort: config.baseUrl === appConfig.vercelAiGatewayBaseUrl } };
}

/** A hook edits the built body without knowing which API is called (extension.ts writes `tool_choice: 'none'`).
 * Anthropic's Messages API takes an object there and rejects the word with a 400 (prod, 2026-12-16). */
function fitToolChoice(payload: unknown, api: OperatorModel['api']): unknown {
	const choice = (payload as { tool_choice?: unknown } | undefined)?.tool_choice;
	return api === 'anthropic-messages' && typeof choice === 'string' ? { ...(payload as object), tool_choice: { type: choice } } : payload;
}

/** The Pi transport that matches an operator model. */
function operatorApi(model: OperatorModel) {
	if (model.api === 'anthropic-messages') return anthropicMessagesApi();
	return model.api === 'openai-responses' ? openAIResponsesApi() : openAICompletionsApi();
}

/** One plain call on an operator config, with its key and reasoning effort. */
export function operatorComplete(config: ModelConfig, context: Parameters<ReturnType<typeof operatorApi>['streamSimple']>[1],
	request: Pick<SimpleStreamOptions, 'signal' | 'onResponse' | 'onPayload'>) {
	const model = operatorApiModel(config);
	const { reasoning } = effortOptions(config) as { reasoning?: ReasoningEffort };
	return operatorApi(model).streamSimple(model, context, { ...request, apiKey: config.apiKey, maxTokens: model.maxTokens,
		...(reasoning ? { reasoning } : {}) }).result();
}

export function messageRoute(message: Message): ModelRouteRecord | undefined {
	return message.role === 'assistant' ? modelRouteFromMetadata((message as RoutedMessage).socratinkRoute) : undefined;
}

function withRoute(source: AssistantMessageEventStream, route: (message: AssistantMessage) => ModelRouteRecord | undefined, apiKey: string | undefined,
	onTokens?: (tokens: TurnTokens) => void, traced?: Promise<(message: AssistantMessage) => Promise<void>>) {
	const output = createAssistantMessageEventStream();
	const redact = credentialRedactor(apiKey);
	const annotate = (message: AssistantMessage): RoutedMessage => {
		const captured = route(message);
		return { ...message,
			...(message.errorMessage ? { errorMessage: redact(message.errorMessage) } : {}),
			...(message.responseModel ? { responseModel: redact(message.responseModel) } : {}),
			...(message.responseId ? { responseId: redact(message.responseId) } : {}),
			...(message.rawStopReason ? { rawStopReason: redact(message.rawStopReason) } : {}),
			...(message.diagnostics ? { diagnostics: JSON.parse(JSON.stringify(message.diagnostics,
				(_name, value: unknown) => typeof value === 'string' ? redact(value) : value)) as AssistantMessage['diagnostics'] } : {}),
			...(captured ? { socratinkRoute: { ...captured, routedModel: redact(captured.routedModel) } } : {}),
		};
	};
	void (async () => {
		for await (const event of source) {
			if ('partial' in event) output.push({ ...event, partial: annotate(event.partial) });
			else if (event.type === 'done') output.push({ ...event, message: annotate(event.message) });
			else if (event.type === 'error') output.push({ ...event, error: annotate(event.error) });
		}
		const result = await source.result();
		const used = result.usage;
		// A provider that reports no usage leaves the turn's log line without counts.
		if (used.totalTokens > 0 || used.input + used.output + used.cacheRead + used.cacheWrite > 0) {
			try { onTokens?.({ input: used.input, output: used.output, cacheRead: used.cacheRead, cacheWrite: used.cacheWrite, reasoning: used.reasoning ?? 0 }); }
			catch { /* A log callback never fails the reply. */ }
		}
		const ended = annotate(result);
		// The reply ends only after its trace row is written, so a stopping function cannot drop it.
		await (await traced)?.(ended);
		output.end(ended);
	})();
	return output;
}

function credentialRedactor(apiKey: string | undefined): (text: string) => string {
	if (!apiKey) return (text) => text;
	const encoded = encodeURIComponent(apiKey);
	const variants = [...new Set([apiKey, encoded, encoded.replace(/%[\dA-F]{2}/g, (part) => part.toLowerCase())])];
	return (text) => variants.reduce((result, secret) => result.split(secret).join('[redacted]'), text);
}

const providerErrorTypes = ['invalid_request_error', 'authentication_error', 'permission_error', 'not_found_error',
	'request_too_large', 'rate_limit_error', 'overloaded_error', 'api_error', 'insufficient_quota', 'server_error'] as const;
export type ProviderError = typeof providerErrorTypes[number] | 'other';

/** The provider's own error type, from a fixed list. A log line can carry it: it is never free text. */
export function providerErrorType(errorMessage: string | undefined): ProviderError | undefined {
	if (!errorMessage) return undefined;
	return providerErrorTypes.find((type) => errorMessage.includes(type)) ?? 'other';
}

export function providerHttpStatus(errorMessage: string | undefined): number | undefined {
	const status = /^\s*([1-5]\d\d)\b/.exec(errorMessage ?? '')?.[1];
	return status ? Number(status) : undefined;
}
