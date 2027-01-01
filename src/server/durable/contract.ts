import type { chatProviderId, ModelApi, ReasoningEffort } from '../../config/chat-model.ts';
import type { DatabaseTarget } from '../../config/database.ts';
import type { ModelRouteRecord } from '../../config/model-route.ts';
import type { LearnerPage } from '../../config/chat-wire.ts';
import type { PickDrop } from '../../learning/page-goals.ts';
import type { SentPage } from './learner-page.ts';
import type { CardAnswer, CardHelpAction } from '../../questionnaire.ts';
import type { Judged } from '../skill-map-judge.ts';
import type { HelpSources } from '../room-help.ts';
import type { RoomLabStore } from '../room-lab-store.ts';
import type { LearnerIds } from '../learner-ids.ts';
import type { SkillMapStore } from '../skill-map-store.ts';
import type { RoomMark } from '../../learning/short-tutor.ts';
import type { Step } from '../../learning/step.ts';
import type { TraceStore } from '../trace-store.ts';
import type { ProviderError } from './provider.ts';

export const inputKind = 'socratink.input';
/** Follows the message it marks, before the reply. It holds no words the tutor reads as chat. */
export const markKind = 'socratink.mark';

export type ModelSelection = { provider: string; modelId: string };
export type CardHelp = CardHelpAction & { target: string };
export type InputData = { requestId: string; selection?: ModelSelection; revealConsent?: true; tryOnceMore?: true; cardHelp?: CardHelp; cardAnswer?: CardAnswer; hintCardFrom?: string; step?: Step;
	/** Where the learner said they will use this map (map-use.ts), read for each turn. */
	use?: string;
	/** A page from Home's tray leads this message (learner-page.ts). */
	page?: SentPage;
	/** The tutor reads what came before the room ahead of this message (room-handover.ts). It is read again for each request and never stored here. */
	handover?: true;
	/** The short tutor answers this message (short-tutor.ts). Its visit to a library room opened on it. */
	short?: true;
	/** The line of that page the goal in this message rests on (page-goals.ts lineOnPage), or with no page the key written for it (written-key.ts). It is the answer key, so it is never sent back to the browser. */
	goalLine?: string;
	/** The engine looked for that line itself, for a goal the learner typed (goal-pick.ts), whether or not it found one. */
	pick?: true;
	/** `goalLine` is a key the model wrote, for a goal typed with no page. */
	written?: true };

/** Older entries stored only the card to show again. That link cannot identify a button press. */
export function hintCardSource(input: Pick<InputData, 'cardHelp' | 'hintCardFrom'>): string | undefined {
	return input.cardHelp?.kind === 'hint' ? input.cardHelp.sourceId : input.hintCardFrom;
}
export type ModelConfig = ModelSelection & {
	/** The one provider the engine calls (provider.ts operatorApiModel); any other is refused when a chat starts. */
	provider: typeof chatProviderId;
	apiKey?: string; baseUrl?: string; reasoning?: boolean; contextWindow?: number; maxTokens?: number;
	/** Models the gateway tries in order when the primary model fails. */
	fallbackModelIds?: readonly string[];
	/** Set when the model is called through OpenAI's Responses API or Anthropic's Messages API. */
	api?: ModelApi; reasoningEffort?: ReasoningEffort;
};
/** The jobs that can have a model of their own: grading answers, drawing a map from a chat, and tutoring in a library room. */
export type ModelRole = 'grader' | 'drafter' | 'room';
/** Tokens of every model call in one turn. `input` excludes the cached counts; `output` includes `reasoning`. */
export type TurnTokens = { input: number; output: number; cacheRead: number; cacheWrite: number; reasoning: number };
type Outcome = 'completed' | 'failed' | 'aborted';
export type ProductTool = {
	id: string; name: string; input: Record<string, unknown>; output?: string; isError?: boolean; state: 'running' | 'done';
};
export type ProductMessage = {
	role: 'user' | 'assistant'; submissionId: string; text: string; reasoning?: string;
	data?: Record<string, unknown[]>; tools?: ProductTool[]; metadata?: { socratink?: ModelRouteRecord; noLine?: true; cardHelp?: CardHelpAction; cardAnswer?: CardAnswer; page?: { id: string; name: string } };
};
type Submission = { id: string; text: string; outcome?: Outcome; error?: string; tryOnceMore?: true; cardHelp?: CardHelp; cardAnswer?: CardAnswer; hintCardFrom?: string; step?: Step;
	short?: true;
	/** What the grader made of it before the short tutor replied (short-tutor.ts). Never sent to a browser. */
	mark?: RoomMark;
	/** For credit alone, never sent to a browser: when the learner sent it, in milliseconds. */
	at?: number;
	/** For credit alone, never sent to a browser: the tutor's note that was cut from this finished reply took its first paragraph. */
	openedOnNote?: true;
	/** For credit alone, never sent to a browser: the tutor wrote the answer first and marked it last, so it showed and then turned into a See it card. */
	readBeforeCard?: true;
	/** For credit alone, and only in a read made for it (projection.ts `forCredit`): what the page may have shown of the reply while it ran.
	 * `held`: the page shows none of it until it ends. `beforeMark`: it wrote words before it marked an answer. `text`: with no such mark, every word
	 * it wrote outside its reasoning, those the finished reply lost included. */
	shown?: { held: boolean; beforeMark: boolean; text: string };
	/** The page that went with it, as the tutor was sent it. `text` is the learner's words alone. */
	page?: { id: string; name: string; lead: string };
	/** The page line this message's goal rests on (InputData). */
	goalLine?: string;
	/** The engine looked for that line on the page itself, whether or not it found one. Replies in the chat are then help for the goal's words. */
	pick?: true;
	/** `goalLine` is a key the model wrote, for a goal typed with no page. */
	written?: true };
/** A question of the learner's own that comes back, and the message it was kept from (server/ask-again.ts). */
export type AskedAgain = { question: string; from: { conversationId: string; submissionId: string } };
export type Snapshot = { revision: number; messages: ProductMessage[]; submissions: Submission[] };
export type TurnRecord = {
	conversationId: string; submissionId: string; latencyMs: number; model?: string;
	status: Outcome | 'interrupted' | 'error' | 'unsettled';
	providerStatus?: number;
	providerError?: ProviderError;
	tokens?: TurnTokens;
};
/** What a failure log may name: never learner text or the raw conversation id. */
export type FailureDetail = { conversationId: string; submissionId?: string; model?: string; providerStatus?: number; providerError?: ProviderError };
export type EngineOptions = {
	target: DatabaseTarget;
	/** `role` names a job beside the tutor's that may run on its own model. */
	resolveModel: (conversationId: string, selection?: ModelSelection, role?: ModelRole) => Promise<ModelConfig>;
	keepAlive?: (promise: Promise<void>) => void;
	report?: (category: 'submission_failed' | 'submission_recovery' | 'repeated_send' | 'tool_text_hidden' | 'question_round_hidden' | 'due_lookup_failed' | 'room_handover_failed' | 'room_mark_failed' | 'room_tutor_lookup_failed', detail: FailureDetail) => void;
	logTurn?: (turn: TurnRecord) => void;
	executionMs?: number;
	/** How long a first message waits for its goal's page line (goal-pick.ts). 5 seconds when absent. */
	pickMs?: number;
	/** When set, each completed learner turn is judged into this store (#290 slice 2). Off when absent. */
	skillMap?: SkillMapStore;
	/** Every id of a conversation's learner now; each send and each grade reads the map under these, resolved once (learner-ids.ts). */
	learnerIds?: LearnerIds;
	/** Live only: with it, help the learner had elsewhere reaches a room's answer (room-help.ts). */
	roomLab?: Pick<RoomLabStore, 'read'>;
	recentChats?: HelpSources['recentChats'];
	/** On in the app: a visit to a library room the learner picked opens on its written questions (room-start.ts). */
	curatedMaps?: boolean;
	/** A goal read from the learner's own page keeps its page line and becomes a one-room map (page-room.ts). Needs `curatedMaps`. Off when absent. */
	pageRooms?: boolean;
	/** The learner's own question a chat brings back, when it is such a chat (server/ask-again.ts). None come back when absent. */
	askedAgain?: (conversationId: string) => Promise<AskedAgain | undefined>;
	/** The short tutor takes library rooms and rooms from the learner's page, on the `room` model. Off when absent. */
	roomTutor?: boolean;
	/** With `roomTutor`, the short tutor also opens the chat of a goal from the learner's page, from its first message. The app does not set it: experiments/2026-12-30-one-tutor-opening.md. */
	shortOpening?: boolean;
	/** A goal typed with no page gets a key the model writes (written-key.ts), so its chat ends on a question and can be kept. Needs `roomTutor`. Off when absent. */
	writtenKeys?: boolean;
	/** The longest its reply waits for the answer's mark; then the turn fails. 15 seconds when absent. */
	markMs?: number;
	/** How each look for a typed goal's page line ended. */
	logPick?: (record: PickRecord) => void;
	/** What judging did with one turn: a map drawn or skipped, a grade stored, skipped or failed. */
	logJudged?: (record: JudgeRecord) => void;
	/** When set, every model call (tutor and judging) and every judging outcome is written here (trace-store.ts). */
	trace?: TraceStore;
};
/** Never learner text, the page or the line. */
export type PickRecord = { conversationId: string; submissionId: string; outcome: 'kept' | PickDrop | 'timeout'; latencyMs: number; pageLength: number };
/** Outcomes only: never learner text, map content or the grade itself. `turn` is the submission's place. */
export type JudgeRecord = { conversationId: string; submissionId: string; turn: number; judged: Judged | { error: true } };
export type Engine = {
	/** `shown`: the opening question on the learner's screen when they sent a conversation's first message. `shownReading`: the
	 * title of the assigned reading above it, if the screen showed one. `goalLine`: the line of `page` the goal in `text` rests on, as the browser gave it. */
	submit: (conversationId: string, text: string, selection?: ModelSelection, cardHelp?: CardHelpAction, cardAnswer?: CardAnswer, shown?: string, shownReading?: string, page?: LearnerPage, goalLine?: string) => Promise<string>;
	snapshot: (conversationId: string) => Promise<Snapshot>;
	/** Repeated snapshots of one conversation that read only new commits. Call
	 * snapshot() one at a time, and close() when done. */
	follow: (conversationId: string) => { snapshot: () => Promise<Snapshot>; close: () => Promise<void> };
	/** Cancels one submission if it is still pending, and says whether it was. */
	abort: (conversationId: string, submissionId: string) => Promise<boolean>;
	close: () => Promise<void>;
};
/** The engine as it is opened, with the read that only looks. `snapshot` starts an unfinished reply again; `peek` gives
 * the stored chat as it is: it never recovers a message, never calls a model and writes nothing. */
export type OpenedEngine = Engine & { peek: Engine['snapshot'];
	/** `peek` with what only a grade needs to know (projection.ts `forCredit`). */
	readChat: Engine['snapshot'] };
