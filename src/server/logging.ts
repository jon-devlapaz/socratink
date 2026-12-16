import { createHash } from 'node:crypto';
import { appConfig } from '../config/app.config.ts';
import type { FailureDetail, JudgeRecord, TurnRecord } from './durable/contract.ts';

/** Every category the runtime monitor may name. A category is a fixed word, never learner text. */
export const failureCategories = ['submission_failed', 'submission_recovery', 'request_failed', 'conversation_index_failed',
	'probe_failed', 'repeated_send', 'tool_text_hidden', 'question_round_hidden', 'due_lookup_failed', 'trace_write_failed'] as const;
type FailureCategory = typeof failureCategories[number];

/** One error line per failure. It names the hashed session, submission, model and
 * provider status where known, so it joins its socratink_turn line, and never
 * learner text or the raw conversation id. */
export function reportFailure(category: FailureCategory,
	{ conversationId, ...detail }: Partial<Omit<FailureDetail, 'providerStatus'>> & { providerStatus?: number | null } = {}): void {
	console.error(JSON.stringify({ event: 'socratink_failure', category,
		...(conversationId ? { session: sessionHash(conversationId) } : {}),
		...(detail.submissionId ? { submission: detail.submissionId } : {}),
		...(detail.model ? { model: detail.model } : {}),
		...(detail.providerStatus !== undefined ? { providerStatus: detail.providerStatus } : {}) }));
}

function sessionHash(conversationId: string): string {
	return createHash('sha256').update(conversationId).digest('hex').slice(0, 12);
}

const turnErrors: Partial<Record<TurnRecord['status'], string>> = {
	failed: 'model_request_failed', error: 'engine_error', interrupted: 'execution_stopped', unsettled: 'no_settlement',
};

/** One line per judged turn, with outcomes only (#290). */
export function logJudged(record: JudgeRecord): void {
	console.log(JSON.stringify({ event: 'socratink_skill_map', session: sessionHash(record.conversationId),
		submission: record.submissionId, ...record.judged }));
}

/** One line per room answer graded before its reply: how long the reply waited for the grade, and how that ended. */
export function logGradeAhead(record: { conversationId: string; submissionId: string; ms: number; status: string }): void {
	console.log(JSON.stringify({ event: 'socratink_grade_ahead', session: sessionHash(record.conversationId),
		submission: record.submissionId, waitMs: record.ms, status: record.status }));
}

export function logTurn(turn: TurnRecord): void {
	const error = turnErrors[turn.status];
	console.log(JSON.stringify({ event: 'socratink_turn', route: appConfig.chatAgentPath,
		session: sessionHash(turn.conversationId),
		submission: turn.submissionId, model: turn.model ?? null, latencyMs: turn.latencyMs, status: turn.status,
		...(error ? { error } : {}), ...(turn.providerStatus ? { providerStatus: turn.providerStatus } : {}),
		...(turn.tokens ? { tokens: turn.tokens } : {}) }));
}
