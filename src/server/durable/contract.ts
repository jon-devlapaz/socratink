import type { ModelApi, ReasoningEffort } from '../../config/chat-model.ts';
import type { DatabaseTarget } from '../../config/database.ts';
import type { ModelRouteRecord } from '../../config/model-route.ts';
import type { CardAnswer, CardHelpAction } from '../../questionnaire.ts';
import type { Judged } from '../skill-map-judge.ts';
import type { SkillMapStore } from '../skill-map-store.ts';
import type { Step } from '../../learning/step.ts';
import type { TraceStore } from '../trace-store.ts';

export const inputKind = 'socratink.input';
/** The grade made before a reply, written into the turn so that what code shows under the reply can follow it. It holds the result only, never learner text. */
export const gradedKind = 'socratink.graded';

export type ModelSelection = { provider: string; modelId: string };
export type CardHelp = CardHelpAction & { target: string };
export type InputData = { requestId: string; selection?: ModelSelection; revealConsent?: true; tryOnceMore?: true; cardHelp?: CardHelp; cardAnswer?: CardAnswer; hintCardFrom?: string; step?: Step;
	/** Where the learner said they will use this map (map-use.ts), read for each turn. */
	use?: string };

/** Older entries stored only the card to show again. That link cannot identify a button press. */
export function hintCardSource(input: Pick<InputData, 'cardHelp' | 'hintCardFrom'>): string | undefined {
	return input.cardHelp?.kind === 'hint' ? input.cardHelp.sourceId : input.hintCardFrom;
}
export type ModelConfig = ModelSelection & {
	apiKey?: string; baseUrl?: string; reasoning?: boolean; contextWindow?: number; maxTokens?: number;
	/** Models the gateway tries in order when the primary model fails. */
	fallbackModelIds?: readonly string[];
	/** Set when the model is called through OpenAI's Responses API or Anthropic's Messages API. */
	api?: ModelApi; reasoningEffort?: ReasoningEffort;
};
/** Tokens of every model call in one turn. `input` excludes the cached counts; `output` includes `reasoning`. */
export type TurnTokens = { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number };
type Outcome = 'completed' | 'failed' | 'aborted';
export type ProductTool = {
	id: string; name: string; input: Record<string, unknown>; output?: string; isError?: boolean; state: 'running' | 'done';
};
export type ProductMessage = {
	role: 'user' | 'assistant'; submissionId: string; text: string; reasoning?: string;
	data?: Record<string, unknown[]>; tools?: ProductTool[]; metadata?: { socratink?: ModelRouteRecord; cardHelp?: CardHelpAction; cardAnswer?: CardAnswer };
};
type Submission = { id: string; text: string; outcome?: Outcome; error?: string; tryOnceMore?: true; cardHelp?: CardHelp; cardAnswer?: CardAnswer; hintCardFrom?: string; step?: Step;
	/** The grade of this message's answer, when it was made before the reply (engine.ts gradeAhead, entry `socratink.graded`). */
	graded?: 'correct' | 'partial' | 'wrong' };
export type Snapshot = { revision: number; messages: ProductMessage[]; submissions: Submission[] };
export type TurnRecord = {
	conversationId: string; submissionId: string; latencyMs: number; model?: string;
	status: Outcome | 'interrupted' | 'error' | 'unsettled';
	providerStatus?: number;
	tokens?: TurnTokens;
};
/** What a failure log may name: never learner text or the raw conversation id. */
export type FailureDetail = { conversationId: string; submissionId?: string; model?: string; providerStatus?: number };
export type EngineOptions = {
	target: DatabaseTarget;
	resolveModel: (conversationId: string, selection?: ModelSelection) => Promise<ModelConfig>;
	keepAlive?: (promise: Promise<void>) => void;
	report?: (category: 'submission_failed' | 'submission_recovery' | 'repeated_send' | 'tool_text_hidden' | 'question_round_hidden' | 'due_lookup_failed', detail: FailureDetail) => void;
	logTurn?: (turn: TurnRecord) => void;
	executionMs?: number;
	/** The longest a reply waits for its answer's grade (engine.ts). Tests set it low. */
	gradeAheadMs?: number;
	/** When set, each completed learner turn is judged into this store (#290 slice 2). Off when absent. */
	skillMap?: SkillMapStore;
	/** On in the app: a first message that names a curated topic starts on its map (curated-start.ts). */
	curatedMaps?: boolean;
	/** What judging did with one turn: a map drawn or skipped, a grade stored, skipped or failed. */
	logJudged?: (record: JudgeRecord) => void;
	/** How long the reply to a room answer waited for that answer's grade (engine.ts gradeAhead), and how it ended:
	 * `graded`, `late` (not ready within the limit: the reply went on without it) or `none` (nothing to grade, or the call failed). */
	logGradeAhead?: (record: { conversationId: string; submissionId: string; ms: number; status: 'graded' | 'late' | 'none' }) => void;
	/** When set, every model call (tutor and judging) and every judging outcome is written here (trace-store.ts). */
	trace?: TraceStore;
};
/** Outcomes only: never learner text, map content or the grade itself. `turn` is the submission's place. */
export type JudgeRecord = { conversationId: string; submissionId: string; turn: number; judged: Judged | { error: true } };
export type Engine = {
	submit: (conversationId: string, text: string, selection?: ModelSelection, cardHelp?: CardHelpAction, cardAnswer?: CardAnswer) => Promise<string>;
	snapshot: (conversationId: string) => Promise<Snapshot>;
	/** Repeated snapshots of one conversation that read only new commits. Call
	 * snapshot() one at a time, and close() when done. */
	follow: (conversationId: string) => { snapshot: () => Promise<Snapshot>; close: () => Promise<void> };
	/** Cancels one submission if it is still pending, and says whether it was. */
	abort: (conversationId: string, submissionId: string) => Promise<boolean>;
	close: () => Promise<void>;
};
