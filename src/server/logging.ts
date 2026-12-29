import { createHash } from 'node:crypto';
import { appConfig } from '../config/app.config.ts';
import type { FailureDetail, JudgeRecord, TurnRecord } from './durable/contract.ts';

/** Every category the runtime monitor may name. A category is a fixed word, never learner text. */
export const failureCategories = ['submission_failed', 'submission_recovery', 'request_failed', 'conversation_index_failed',
	'probe_failed', 'repeated_send', 'tool_text_hidden', 'question_round_hidden', 'due_lookup_failed', 'room_handover_failed', 'room_mark_failed', 'room_tutor_lookup_failed', 'kept_questions_failed', 'trace_write_failed'] as const;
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
		...(detail.providerStatus !== undefined ? { providerStatus: detail.providerStatus } : {}),
		...(detail.providerError ? { providerError: detail.providerError } : {}) }));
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

/** One line per placement answer: how the grade ended and the mark it gave. Ids and words code chose, never learner text. */
export function logPlacement(conversationId: string, detail: { map: string; roomId: string;
	outcome: 'graded' | 'rejected' | 'threw' | 'timeout'; mark: string; latencyMs: number }): void {
	console.log(JSON.stringify({ event: 'socratink_placement', session: sessionHash(conversationId), ...detail }));
}

/** How a page added on Home was read for goals: counts only, never the page or the goals. */
export function logGoals(conversationId: string, detail: { outcome: 'read' | 'none' | 'threw' | 'timeout'; goals: number; pageLength: number; latencyMs: number }): void {
	console.log(JSON.stringify({ event: 'socratink_goals', session: sessionHash(conversationId), ...detail }));
}

/** One line each time the See it floor sends a reply back (step.ts owesSeeItWords), and one for the reply written in its
 * place: word counts only, so prod shows how often it fires and whether the resent reply still says too little. */
export function logSeeItFloor(detail: { phase: 'sent_back'; words: number } | { phase: 'resent'; words: number; short: boolean }): void {
	console.log(JSON.stringify({ event: 'socratink_see_it_floor', ...detail }));
}

export function logTurn(turn: TurnRecord): void {
	const error = turnErrors[turn.status];
	console.log(JSON.stringify({ event: 'socratink_turn', route: appConfig.chatAgentPath,
		session: sessionHash(turn.conversationId),
		submission: turn.submissionId, model: turn.model ?? null, latencyMs: turn.latencyMs, status: turn.status,
		...(error ? { error } : {}), ...(turn.providerStatus ? { providerStatus: turn.providerStatus } : {}),
		...(turn.providerError ? { providerError: turn.providerError } : {}),
		...(turn.tokens ? { tokens: turn.tokens } : {}) }));
}
