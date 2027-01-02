import {
	ChatApiError,
	ChatTurnError,
	type LearnerPage,
	type WireAdmission,
	type WireEvent,
	type WireReply,
	type WireSnapshot,
} from '../../config/chat-wire.ts';
import { tutorField } from '../tutor-pick.ts';
import { appConfig } from '../../config/app.config.ts';
import { unwindBackSteps } from './back-steps.ts';
import { guestCardGrace, guestTurnLimit } from '../../config/guest-turns.ts';
import { learnerMessageLengthError } from '../../config/chat-message.ts';
import { questionnaireAnswerPrefix, type CardAnswer, type CardHelpAction, type Confidence } from '../../questionnaire.ts';
import { assistantTurnHasVisibleContent } from '../assistant-text.ts';
import { applyToolStreamEvent, failedQuestionText, questionFailed, type DisplayedToolCall } from '../tool-state.ts';
import {
	conversationBelongsToUser,
	namespacedConversationId,
} from '../../config/session.ts';
import { randomId } from './random-id.ts';
import { readBrowserStorage, writeBrowserStorage } from './browser-storage.ts';
import { createStreamClient, type StreamClient } from './conversation-stream.ts';

type ChatTurnClient = Pick<StreamClient, 'send' | 'read' | 'abort'>;
type SubmissionReference = WireAdmission;

const abortRequestTimeoutMs = 5_000;
export const settlementReadTimeoutMs = 90_000;

export type ChatRequestState =
	| { kind: 'idle' }
	| { kind: 'restoring' }
	| { kind: 'waiting'; text: string }
	| { kind: 'canceling'; text: string }
	| {
			kind: 'recovery';
			text: string;
			detail: string;
			admission?: SubmissionReference;
			/** Found unsettled on a reload: nothing was lost, the reply may simply still be coming. */
			restored?: true;
	  }
	| {
			kind: 'terminal';
			text: string;
			outcome: 'aborted' | 'failed' | 'not-admitted';
			detail: string;
			code?: string;
	  }
	| { kind: 'completed'; text: string; reply: WireReply };

export function isGuestTurnLimitError(state: ChatRequestState): boolean {
	return state.kind === 'terminal'
		&& state.outcome === 'not-admitted'
		&& (state.code === 'guest_turn_limit' || state.code === 'guest_card_only');
}

// Past the limit the server still admits answers to an open card (#185).
export function isGuestCardOnlyError(state: ChatRequestState): boolean {
	return state.kind === 'terminal' && state.outcome === 'not-admitted' && state.code === 'guest_card_only';
}

// A quiet line above the composer for the last few guest turns (#185). The count
// comes from the server's header as the page loads and on each admitted turn. The
// page ends the line with a way to sign in (#393). The sign-in prompt replaces it.
export function guestTurnsNotice(used: number | undefined, state: ChatRequestState): string {
	if (used === undefined || isGuestTurnLimitError(state)) return '';
	const left = guestTurnLimit - used;
	if (left <= 0) return 'You’ve used your guest turns.';
	if (left > 3) return '';
	return left === 1 ? '1 guest turn left.' : `${left} guest turns left.`;
}

// Once a guest has used every turn, the next typed send would be refused, so the page asks
// for sign-in before the learner writes it, not after (UX dogfood, Dec 4). An open card can
// still be answered while the server admits card answers (#185).
export function guestTurnsSpent(used: number | undefined, state: ChatRequestState): boolean {
	return used !== undefined && used >= guestTurnLimit && (state.kind === 'idle' || state.kind === 'completed'
		|| (state.kind === 'terminal' && state.outcome !== 'not-admitted'));
}

// A last turn that failed is spent too, so the server would refuse its Send again. A card's
// answer can go again while the server still admits card answers (#185).
export function guestRetryRefused(used: number | undefined, state: ChatRequestState): boolean {
	return used !== undefined && state.kind === 'terminal' && guestTurnsSpent(used, state)
		&& !(used < guestTurnLimit + guestCardGrace && state.text.startsWith(questionnaireAnswerPrefix));
}

export function chatRequestControls(state: ChatRequestState): {
	busy: boolean;
	composerLocked: boolean;
	startOverDisabled: boolean;
} {
	switch (state.kind) {
		case 'idle':
		case 'completed':
			return { busy: false, composerLocked: false, startOverDisabled: false };
		case 'restoring':
		case 'waiting':
		case 'canceling':
			return { busy: true, composerLocked: true, startOverDisabled: true };
		case 'recovery':
			return { busy: false, composerLocked: true, startOverDisabled: false };
		case 'terminal':
			return { busy: false, composerLocked: isGuestTurnLimitError(state), startOverDisabled: false };
		default: {
			const exhaustive: never = state;
			return exhaustive;
		}
	}
}

type PendingRequest = {
	text: string;
	cardHelp?: CardHelpAction;
	cardAnswer?: CardAnswer;
	confidence?: Confidence;
	shown?: string;
	shownReading?: string;
	page?: LearnerPage;
	goalLine?: string;
	controller: AbortController;
	admission?: SubmissionReference;
	canceling: boolean;
	sendError?: unknown;
	admissionResult: Deferred<SubmissionReference | undefined>;
	cancelResult: Deferred<ChatRequestState>;
};

type ChatRequestCoordinatorOptions = {
	abortSignal?: () => AbortSignal;
	settlementSignal?: () => AbortSignal;
	onEvent?: (event: WireEvent) => void;
};

export function openChatConversation(userId: string, aliases: readonly string[] = []) {
	const stored = readBrowserStorage(appConfig.chatConversationStorageKey);
	const conversationId =
		stored.value && conversationBelongsToUser(stored.value, userId, aliases)
			? stored.value
			: namespacedConversationId(userId, randomId());
	const saved = writeBrowserStorage(appConfig.chatConversationStorageKey, conversationId);
	const client = createStreamClient({
		url: `${appConfig.chatAgentPath}/${encodeURIComponent(conversationId)}`,
	});
	return { id: conversationId, placeSaved: stored.available && saved, ...client };
}

export const conversationSwitchGuidance = 'Browser storage could not save the switch. Your conversation and unsent work are still here. You can keep chatting, or allow site storage in your browser and try again.';

export function startNewChatConversation(userId: string, onReady: () => void) {
	return switchChatConversation(namespacedConversationId(userId, randomId()), onReady);
}

function saveConversationSelection(conversationId: string): boolean {
	if (!readBrowserStorage(appConfig.chatConversationStorageKey).available) return false;
	if (!writeBrowserStorage(appConfig.chatConversationStorageKey, conversationId)) return false;
	return readBrowserStorage(appConfig.chatConversationStorageKey).value === conversationId;
}

const chosenLoadKey = 'socratink-chosen-load';
let openedByChoice = false;

/** The next load of this tab opens a conversation the learner chose, here or in another tab. */
function markChosenLoad() {
	try { sessionStorage.setItem(chosenLoadKey, '1'); } catch {}
}

/** Whether this load opens a conversation the learner chose, read once. With no session storage it cannot tell, so it says yes. */
export function takeChosenLoad(): boolean {
	try {
		const chosen = sessionStorage.getItem(chosenLoadKey) !== null;
		sessionStorage.removeItem(chosenLoadKey);
		openedByChoice = chosen;
		return chosen;
	} catch {
		return true;
	}
}

/** Whether takeChosenLoad found the mark. With no session storage it cannot tell, so this says no: focus never moves on a guess. */
export function conversationWasChosen(): boolean {
	return openedByChoice;
}

export function switchChatConversation(conversationId: string, onReady: () => void) {
	if (!saveConversationSelection(conversationId)) return false;
	writeBrowserStorage(appConfig.chatConversationResetKey, conversationId);
	markChosenLoad();
	onReady();
	unwindBackSteps(() => location.reload());
	return true;
}

export function watchChatConversationReset(onReset: () => void, onFailure: () => void): () => void {
	const listener = (event: StorageEvent) => {
		if (event.key !== appConfig.chatConversationResetKey || !event.newValue) return;
		if (!saveConversationSelection(event.newValue)) {
			onFailure();
			return;
		}
		markChosenLoad();
		onReset();
	};
	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}

/** Tells this learner's other tabs that a turn in this conversation settled. */
export function announceChatTurnSettled(conversationId: string) {
	try {
		localStorage.setItem(appConfig.chatTurnSettledKey, `${conversationId}\u0000${randomId()}`);
	} catch {}
}

export function watchChatTurnSettled(conversationId: string, onSettled: () => void): () => void {
	const listener = (event: StorageEvent) => {
		if (event.key === appConfig.chatTurnSettledKey && event.newValue?.startsWith(`${conversationId}\u0000`)) onSettled();
	};
	window.addEventListener('storage', listener);
	return () => window.removeEventListener('storage', listener);
}

export function unsettledSubmissionFromHistory(
	history: Pick<WireSnapshot, 'messages' | 'settlements'>,
): { text: string; submissionId: string; cardHelp?: CardHelpAction } | undefined {
	const settled = new Set(history.settlements.map((settlement) => settlement.submissionId));
	for (let index = history.messages.length - 1; index >= 0; index -= 1) {
		const message = history.messages[index];
		if (message?.role !== 'user' || !message.submissionId) continue;
		if (settled.has(message.submissionId)) return undefined;
		return {
			submissionId: message.submissionId,
			...(message.metadata?.cardHelp && { cardHelp: message.metadata.cardHelp }),
			text: message.parts
				.filter((part) => part.type === 'text')
				.map((part) => part.text)
				.join('\n\n'),
		};
	}
	return undefined;
}

/** The latest message's reply, when it was stopped or failed. A reload keeps that outcome, as the tab that saw it end does (#303). */
export function unfinishedReplyFromHistory(
	history: Pick<WireSnapshot, 'messages' | 'settlements'>,
): ChatTurnError | undefined {
	const latest = history.messages.findLast((message) => message.role === 'user' && message.submissionId);
	const settlement = history.settlements.find((each) => each.submissionId === latest?.submissionId);
	if (!settlement || settlement.outcome === 'completed') return undefined;
	return new ChatTurnError({ submissionId: settlement.submissionId, failure: settlement.outcome, error: settlement.error });
}

export class ChatRequestCoordinator {
	state: ChatRequestState = { kind: 'idle' };
	guestTurnsUsed: number | undefined;
	private pending: PendingRequest | undefined;
	private commandPending = false;
	private readonly conversation: ChatTurnClient;
	private readonly abortSignal: () => AbortSignal;
	private readonly settlementSignal: () => AbortSignal;
	private readonly streamTools: DisplayedToolCall[] = [];
	private readonly onEvent?: (event: WireEvent) => void;

	constructor(
		conversation: ChatTurnClient,
		options: ChatRequestCoordinatorOptions = {},
	) {
		this.conversation = conversation;
		this.abortSignal = options.abortSignal ?? (() => AbortSignal.timeout(abortRequestTimeoutMs));
		this.settlementSignal =
			options.settlementSignal ?? (() => AbortSignal.timeout(settlementReadTimeoutMs));
		this.onEvent = options.onEvent;
	}

	private observeStreamEvent(event: WireEvent): void {
		applyToolStreamEvent(this.streamTools, event);
		this.onEvent?.(event);
	}

	start(text: string, { cardHelp, cardAnswer, confidence, shown, shownReading, page, goalLine, onAdmitted }: { cardHelp?: CardHelpAction; cardAnswer?: CardAnswer; confidence?: Confidence; shown?: string; shownReading?: string; page?: LearnerPage; goalLine?: string; onAdmitted?: () => void } = {}): Promise<ChatRequestState> {
		if (this.state.kind === 'terminal') {
			this.pending = undefined;
			this.state = { kind: 'idle' };
		}
		if (this.state.kind !== 'idle') throw new Error('A chat request is already active.');
		const lengthError = learnerMessageLengthError(text);
		if (lengthError) {
			this.state = { kind: 'terminal', text, outcome: 'not-admitted', detail: lengthError };
			return Promise.resolve(this.state);
		}
		const pending: PendingRequest = {
			text,
			cardHelp,
			cardAnswer,
			confidence,
			shown,
			shownReading,
			page,
			goalLine,
			controller: new AbortController(),
			canceling: false,
			admissionResult: deferred(),
			cancelResult: deferred(),
		};
		this.pending = pending;
		this.state = { kind: 'waiting', text };
		return this.sendAndRead(pending, onAdmitted);
	}

	/** A stopped or failed reply holds nothing the server lacks, so a reply that another tab got replaces its notice.
	 * Words the server refused are only here. */
	get canRestore(): boolean {
		return this.state.kind === 'idle' || (this.state.kind === 'terminal' && this.state.outcome !== 'not-admitted');
	}

	beginRestore(): void {
		if (!this.canRestore) throw new Error('A chat request is already active.');
		this.pending = undefined;
		this.state = { kind: 'restoring' };
	}

	finishRestore(unfinished?: { text: string; error: ChatTurnError }): void {
		if (this.state.kind !== 'restoring') return;
		if (unfinished) this.errorAfterAdmission({ text: unfinished.text }, unfinished.error);
		else this.state = { kind: 'idle' };
	}

	hydrate(text: string, submissionId: string): ChatRequestState {
		if (this.state.kind !== 'idle' && this.state.kind !== 'restoring') {
			throw new Error('A chat request is already active.');
		}
		const admission = { submissionId };
		const admissionResult = deferred<SubmissionReference | undefined>();
		admissionResult.resolve(admission);
		this.pending = {
			text,
			controller: new AbortController(),
			admission,
			canceling: false,
			admissionResult,
			cancelResult: deferred(),
		};
		this.state = {
			kind: 'recovery',
			text,
			detail: 'Socratink’s reply may still be on its way. Reconnect to see it.',
			admission,
			restored: true,
		};
		return this.state;
	}

	async cancel(): Promise<ChatRequestState> {
		const pending = this.pending;
		if (!pending || this.commandPending) return this.state;
		this.commandPending = true;
		pending.canceling = true;
		// Stop following the reply, but let the send finish: Cancel must name the
		// submission it stops, so it waits for the server to give that id.
		pending.controller.abort();
		this.state = { kind: 'canceling', text: pending.text };
		let admission: SubmissionReference | undefined;
		try {
			admission = await awaitWithSignal(pending.admissionResult.promise, this.settlementSignal());
		} catch {
			// No id yet, so no Cancel is sent: it could stop another tab's later reply.
			return this.finishCancel(pending, this.recoveryState(
				pending,
				'Your message may still be on its way. Reconnect to stop the reply.',
			));
		}
		if (!admission) return this.finishCancel(pending, this.sendFailedState(pending, pending.sendError));
		return this.finishCancel(pending, await this.abortAdmitted(pending, admission));
	}

	async recheck(): Promise<ChatRequestState> {
		if (this.state.kind !== 'recovery' || this.commandPending) return this.state;
		this.commandPending = true;
		const pending = this.pending;
		if (!pending) return this.releaseCommand(this.state);
		// A send that was still in flight at Cancel can report its id later.
		const admission = this.state.admission ?? pending.admission;
		if (admission && pending.canceling) return this.releaseCommand(await this.abortAdmitted(pending, admission));
		if (admission) return this.releaseCommand(await this.readTerminal(pending, admission));
		// Still no id: say so, and name the way out, so Reconnect is not a key that seems to do nothing.
		return this.releaseCommand(
			this.recoveryState(
				pending,
				'Socratink still cannot tell if your message arrived. Reconnect later, or go Home with the logo.',
			),
		);
	}

	/** A send that failed with no id has nothing to read or stop. The surface lets it go, then reads the conversation as a
	 * reload does: the transcript, not this request, says if the message arrived. A send still in flight is kept. */
	releaseFailedSend(): boolean {
		const pending = this.pending;
		if (this.state.kind !== 'recovery' || this.commandPending || !pending) return false;
		if (this.state.admission || pending.admission || pending.sendError === undefined) return false;
		this.pending = undefined;
		this.state = { kind: 'idle' };
		return true;
	}

	acknowledgeCompleted(): void {
		if (this.state.kind !== 'completed') return;
		this.pending = undefined;
		this.state = { kind: 'idle' };
	}

	private async sendAndRead(pending: PendingRequest, onAdmitted?: () => void): Promise<ChatRequestState> {
		this.streamTools.length = 0;
		try {
			const admission = await this.conversation.send({
				message: { kind: 'user', body: pending.text, ...(pending.cardHelp && { cardHelp: pending.cardHelp }),
					...(pending.cardAnswer && { cardAnswer: pending.cardAnswer }), ...(pending.confidence && { confidence: pending.confidence }), ...(pending.shown && { shown: pending.shown }), ...(pending.shownReading && { shownReading: pending.shownReading }), ...(pending.page && { page: pending.page }), ...(pending.goalLine && { goalLine: pending.goalLine }), ...tutorField() },
			});
			if (admission.guestTurns !== undefined) this.guestTurnsUsed = admission.guestTurns;
			pending.admission = admission;
			pending.admissionResult.resolve(admission);
			if (pending.canceling) return pending.cancelResult.promise;
			onAdmitted?.();
			const reply = await this.conversation.read(admission, {
				signal: pending.controller.signal,
				onEvent: (event) => this.observeStreamEvent(event),
			});
			if (pending.canceling) return pending.cancelResult.promise;
			return this.completedState(pending, reply);
		} catch (error) {
			if (!pending.admission) pending.sendError = error;
			pending.admissionResult.resolve(pending.admission);
			if (pending.canceling) return pending.cancelResult.promise;
			if (pending.admission) return this.errorAfterAdmission(pending, error);
			return this.sendFailedState(pending, error);
		}
	}

	private sendFailedState(pending: PendingRequest, error: unknown): ChatRequestState {
		if (error instanceof ChatApiError) {
			return this.terminalState(
				pending,
				'not-admitted',
				chatTurnErrorMessage(error),
				envelopeType(error),
			);
		}
		return this.recoveryState(
			pending,
			'Your message may still be on its way. Reconnect before you send it again.',
		);
	}

	private async abortAdmitted(pending: PendingRequest, admission: SubmissionReference): Promise<ChatRequestState> {
		try {
			const result = await this.conversation.abort({ submissionId: admission.submissionId, signal: this.abortSignal() });
			if (result.guestTurns !== undefined) this.guestTurnsUsed = result.guestTurns;
		} catch (error) {
			return this.recoveryState(
				pending,
				'Socratink has not confirmed the stop. Reconnect to stop the reply.',
				admission,
			);
		}
		return this.readTerminal(pending, admission);
	}

	private async readTerminal(pending: PendingRequest, admission: SubmissionReference) {
		try {
			const reply = await this.conversation.read(admission.submissionId, {
				signal: this.settlementSignal(),
			});
			return this.completedState(pending, reply);
		} catch (error) {
			return this.errorAfterAdmission(pending, error);
		}
	}

	private errorAfterAdmission(pending: Pick<PendingRequest, 'text' | 'admission'>, error: unknown): ChatRequestState {
		if (error instanceof ChatTurnError && error.failure === 'aborted') {
			return this.terminalState(pending, 'aborted', 'You stopped this reply.');
		}
		if (error instanceof ChatTurnError && error.failure === 'failed') {
			return this.terminalState(pending, 'failed', chatTurnErrorMessage(error));
		}
		return this.recoveryState(
			pending,
			'Socratink’s reply may still be on its way. Reconnect to see it.',
			pending.admission,
		);
	}

	private completedState(pending: PendingRequest, reply: WireReply): ChatRequestState {
		if (!assistantTurnHasVisibleContent({
			text: reply.text,
			data: reply.data,
			tools: this.streamTools,
		})) {
			return this.terminalState(
				pending,
				'failed',
				questionFailed(this.streamTools) ? failedQuestionText : 'Socratink finished without a reply. Send a shorter message or try again.',
			);
		}
		this.state = { kind: 'completed', text: pending.text, reply };
		return this.state;
	}

	private terminalState(
		pending: Pick<PendingRequest, 'text'>,
		outcome: 'aborted' | 'failed' | 'not-admitted',
		detail: string,
		code?: string,
	): ChatRequestState {
		this.state = code === undefined
			? { kind: 'terminal', text: pending.text, outcome, detail }
			: { kind: 'terminal', text: pending.text, outcome, detail, code };
		return this.state;
	}

	private recoveryState(
		pending: Pick<PendingRequest, 'text'>,
		detail: string,
		admission?: SubmissionReference,
	): ChatRequestState {
		this.state = { kind: 'recovery', text: pending.text, detail, ...(admission ? { admission } : {}) };
		return this.state;
	}

	private finishCancel(pending: PendingRequest, state: ChatRequestState): ChatRequestState {
		this.commandPending = false;
		pending.cancelResult.resolve(state);
		return state;
	}

	private releaseCommand(state: ChatRequestState): ChatRequestState {
		this.commandPending = false;
		return state;
	}
}

type Deferred<T> = {
	promise: Promise<T>;
	resolve: (value: T) => void;
};

function deferred<T>(): Deferred<T> {
	let resolve!: (value: T) => void;
	const promise = new Promise<T>((done) => {
		resolve = done;
	});
	return { promise, resolve };
}

function awaitWithSignal<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
	if (signal.aborted) return Promise.reject(signal.reason);
	return new Promise<T>((resolve, reject) => {
		const abort = () => {
			cleanup();
			reject(signal.reason);
		};
		const cleanup = () => signal.removeEventListener('abort', abort);
		signal.addEventListener('abort', abort, { once: true });
		promise.then(
			(value) => {
				cleanup();
				resolve(value);
			},
			(error) => {
				cleanup();
				reject(error);
			},
		);
	});
}

export function chatTurnErrorMessage(error: unknown): string {
	if (envelopeType(error) === 'inference_unconfigured') {
		return 'Socratink can’t reply right now. Try again later.';
	}
	if (error instanceof ChatTurnError) {
		if (error.failure === 'terminal_event_missing') return 'The reply stopped before it finished.';
		return error.detail ?? 'The reply could not finish.';
	}
	return error instanceof Error ? error.message : 'Wait a moment, then send it again.';
}

function envelopeType(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null) return undefined;
	const payload = (error as { body?: unknown }).body;
	if (typeof payload !== 'object' || payload === null) return undefined;
	const envelope = 'error' in payload ? (payload as { error: unknown }).error : payload;
	if (typeof envelope !== 'object' || envelope === null || !('type' in envelope)) return undefined;
	const type = envelope.type;
	return typeof type === 'string' ? type : undefined;
}
