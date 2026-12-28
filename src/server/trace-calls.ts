import { createHash, randomBytes } from 'node:crypto';
import type { AssistantMessage, Context } from '@earendil-works/pi-ai';
import { appConfig } from '../config/app.config.ts';
import type { ModelConfig } from './durable/contract.ts';
import { reportFailure } from './logging.ts';
import type { TraceEvent, TraceStore } from './trace-store.ts';

/** Where a model call belongs: its learner turn when there is one, and what it was for. */
export type CallScope = { store: TraceStore; conversationId: string; submissionId?: string; operation: 'tutor' | 'skill_map' | 'placement' | 'gauntlet' | 'room_lab' | 'goal_pick' };

/** Writes the start row of one model call and returns what writes its end row. Both writes are awaited,
 * so a function that stops cannot drop a finished call; a write that fails is reported and never fails
 * the call. The request and reply are kept whole; the key is cut from anything stored. */
export async function startCall(scope: CallScope, config: ModelConfig, context: Context): Promise<(message: AssistantMessage) => Promise<void>> {
	const started = Date.now();
	const base = { traceId: traceIdFor(scope.conversationId, scope.submissionId), spanId: newSpanId(),
		conversationId: scope.conversationId, ...(scope.submissionId ? { submissionId: scope.submissionId } : {}) };
	const version = serviceVersion();
	await write(scope, config, { ...base, name: 'gen_ai.start', attributes: {
		'gen_ai.operation.name': 'chat', 'socratink.operation': scope.operation,
		'gen_ai.provider.name': providerName(config), 'gen_ai.request.model': config.modelId,
		...(config.maxTokens ? { 'gen_ai.request.max_tokens': config.maxTokens } : {}),
		...(config.reasoningEffort ? { 'socratink.reasoning_effort': config.reasoningEffort } : {}),
		...(config.fallbackModelIds?.length ? { 'socratink.fallback_models': config.fallbackModelIds } : {}),
		...(context.systemPrompt ? { 'gen_ai.system_instructions': context.systemPrompt } : {}),
		// The transcript's system messages carry the prompt sections and full tool definitions (toolsAdded), so a call can be replayed.
		'gen_ai.input.messages': context.messages,
		...(version ? { 'service.version': version } : {}),
	} });
	return async (message) => {
		const failed = message.stopReason === 'error' || message.stopReason === 'aborted';
		await write(scope, config, { ...base, name: 'gen_ai.end', attributes: {
			'socratink.duration_ms': Date.now() - started,
			'gen_ai.response.finish_reasons': [message.stopReason],
			...(message.responseModel ? { 'gen_ai.response.model': message.responseModel } : {}),
			...(message.responseId ? { 'gen_ai.response.id': message.responseId } : {}),
			'gen_ai.usage.input_tokens': message.usage.input, 'gen_ai.usage.output_tokens': message.usage.output,
			'socratink.usage.cache_read_tokens': message.usage.cacheRead, 'socratink.usage.cache_write_tokens': message.usage.cacheWrite, 'socratink.usage.reasoning_tokens': message.usage.reasoning ?? 0,
			'gen_ai.output.messages': [{ role: 'assistant', content: message.content }],
			...(failed ? { 'error.type': message.stopReason, ...(message.errorMessage ? { 'socratink.error': message.errorMessage } : {}) } : {}),
		} });
	};
}

/** What judging did with one turn: a map drawn or skipped, a grade stored, skipped or failed, or an error. */
export async function recordJudged(scope: Omit<CallScope, 'operation'>, judged: Record<string, unknown>): Promise<void> {
	await write(scope, undefined, { name: 'socratink.judge', traceId: traceIdFor(scope.conversationId, scope.submissionId), spanId: newSpanId(),
		conversationId: scope.conversationId, ...(scope.submissionId ? { submissionId: scope.submissionId } : {}), attributes: judged });
}

async function write(scope: Omit<CallScope, 'operation'>, config: ModelConfig | undefined, event: TraceEvent): Promise<void> {
	try {
		await scope.store.record(config?.apiKey ? { ...event, attributes: withoutKey(event.attributes, config.apiKey) } : event);
	} catch {
		reportFailure('trace_write_failed', { conversationId: scope.conversationId, ...(scope.submissionId ? { submissionId: scope.submissionId } : {}) });
	}
}

function withoutKey(attributes: Record<string, unknown>, apiKey: string): Record<string, unknown> {
	return JSON.parse(JSON.stringify(attributes, (_name, value: unknown) => typeof value === 'string' && value.includes(apiKey)
		? value.split(apiKey).join('[redacted]') : value)) as Record<string, unknown>;
}

function providerName(config: ModelConfig): string {
	if (config.api === 'anthropic-messages') return 'anthropic';
	if (config.api === 'openai-responses') return 'openai';
	return config.baseUrl === appConfig.vercelAiGatewayBaseUrl ? 'vercel.ai_gateway' : 'local';
}

/** One trace per learner turn, so the tutor's calls and the grader's calls for that turn share it. */
export function traceIdFor(conversationId: string, submissionId?: string): string {
	return submissionId ? createHash('sha256').update(`${conversationId}\n${submissionId}`).digest('hex').slice(0, 32) : randomBytes(16).toString('hex');
}

function newSpanId(): string {
	return randomBytes(8).toString('hex');
}

/** The deployed revision, so a trace names the code (and prompts) that made it. */
function serviceVersion(): string | undefined {
	return process.env.VERCEL_GIT_COMMIT_SHA?.trim() || undefined;
}
