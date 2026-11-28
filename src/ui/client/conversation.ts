import {
	ChatApiError,
	ChatTurnError,
	isSendId,
	type WireAdmission,
	type WireEvent,
	type WireReply,
	type WireSnapshot,
} from '../../config/chat-wire.ts';
import { appConfig } from '../../config/app.config.ts';
import { guestTurnLimit } from '../../config/guest-turns.ts';
import { learnerMessageLengthError } from '../../config/chat-message.ts';
import type { CardAnswer, CardHelpAction } from '../../questionnaire.ts';
import { assistantTurnHasVisibleContent } from '../assistant-text.ts';
import { applyToolStreamEvent, type DisplayedToolCall } from '../tool-state.ts';
import {
	conversationBelongsToUser,
	namespacedConversationId,
} from '../../config/session.ts';
import { randomId } from './random-id.ts';
import { readBrowserStorage, writeBrowserStorage } from './browser-storage.ts';
import { createStreamClient, type GuestAdmission, type StreamClient } from './conversation-stream.ts';

type ChatTurnClient = Pick<StreamClient, 'send' | 'read' | 'abort' | 'recoverSend'>;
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

// A quiet line under the composer for the last few guest turns (#185). The
// count comes from the server's header on each admitted turn, so a reload
// shows nothing until the next turn. The sign-in prompt replaces it.
export function guestTurnsNotice(used: number | undefined, state: ChatRequestState): string {
	if (used === undefined || isGuestTurnLimitError(state)) return '';
	const left = guestTurnLimit - used;
	if (left <= 0) return 'You’ve used your guest turns. Sign in to keep learning.';
	if (left > 3) return '';
	return left === 1 ? '1 guest turn left.' : `${left} guest turns left.`;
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
	sendId?: string;
	onAdmitted?: (admission: WireAdmission) => void;
	cardHelp?: CardHelpAction;
	cardAnswer?: CardAnswer;
	controller: AbortController;
	admission?: SubmissionReference;
	canceling: boolean;
	sendError?: unknown;
	admissionResult: Deferred<SubmissionReference | undefined>;
	cancelResult: Deferred<ChatRequestState>;
};

type ChatRequestCoordinatorOptions = {
	conversationId?: string;
	onStorageFailure?: () => void;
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

export function switchChatConversation(conversationId: string, onReady: () => void) {
	if (!saveConversationSelection(conversationId)) return false;
	writeBrowserStorage(appConfig.chatConversationResetKey, conversationId);
	onReady();
	location.reload();
	return true;
}

export function watchChatConversationReset(onReset: () => void, onFailure: () => void): () => void {
	const listener = (event: StorageEvent) => {
		if (event.key !== appConfig.chatConversationResetKey || !event.newValue) return;
		if (!saveConversationSelection(event.newValue)) {
			onFailure();
			return;
		}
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

function pendingSendKey(conversationId: string) { return `socratink-pending-send:${conversationId}`; }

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
	private readonly storageKey?: string;
	private readonly onStorageFailure?: () => void;

	constructor(
		conversation: ChatTurnClient,
		options: ChatRequestCoordinatorOptions = {},
	) {
		this.conversation = conversation;
		this.abortSignal = options.abortSignal ?? (() => AbortSignal.timeout(abortRequestTimeoutMs));
		this.settlementSignal =
			options.settlementSignal ?? (() => AbortSignal.timeout(settlementReadTimeoutMs));
		this.onEvent = options.onEvent;
		this.storageKey = options.conversationId && pendingSendKey(options.conversationId);
		this.onStorageFailure = options.onStorageFailure;
	}

	private observeStreamEvent(event: WireEvent): void {
		applyToolStreamEvent(this.streamTools, event);
		this.onEvent?.(event);
	}

	start(text: string, { cardHelp, cardAnswer, onAdmitted }: { cardHelp?: CardHelpAction; cardAnswer?: CardAnswer; onAdmitted?: () => void } = {}): Promise<ChatRequestState> {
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
			sendId: randomId(),
			onAdmitted,
			controller: new AbortController(),
			canceling: false,
			admissionResult: deferred(),
			cancelResult: deferred(),
		};
		this.pending = pending;
		this.state = { kind: 'waiting', text };
		if (this.storageKey && pending.sendId) {
			try { sessionStorage.setItem(this.storageKey, pending.sendId); }
			catch { this.onStorageFailure?.(); }
		}
		return this.sendAndRead(pending);
	}

	beginRestore(): void {
		if (this.state.kind !== 'idle') throw new Error('A chat request is already active.');
		this.state = { kind: 'restoring' };
	}

	finishRestore(): void {
		if (this.state.kind !== 'restoring') return;
		this.state = { kind: 'idle' };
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
			detail: 'This admitted reply is still settling. Recheck before sending again.',
			admission,
		};
		return this.state;
	}

	restoreSend(textFor: (admission: WireAdmission) => string | undefined): boolean {
		if (this.state.kind !== 'restoring' || !this.storageKey) return false;
		let sendId: string | null;
		try { sendId = sessionStorage.getItem(this.storageKey); }
		catch { this.onStorageFailure?.(); return false; }
		if (!isSendId(sendId)) return false;
		const pending: PendingRequest = {
			text: '', sendId, controller: new AbortController(), canceling: false,
			admissionResult: deferred(), cancelResult: deferred(),
			onAdmitted: (admission) => { pending.text = textFor(admission) ?? ''; },
		};
		this.pending = pending;
		this.recoveryState(pending, 'Recheck to find out if the server accepted this send.');
		return true;
	}

	private clearSend(sendId: string | undefined) {
		if (!this.storageKey || !sendId) return;
		try {
			if (sessionStorage.getItem(this.storageKey) === sendId) sessionStorage.removeItem(this.storageKey);
		} catch { this.onStorageFailure?.(); }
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
				'Cancellation is waiting for the server to confirm this message. Recheck before retrying.',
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
		let admission = this.state.admission ?? pending.admission;
		if (!admission && pending.sendId && this.conversation.recoverSend) {
			try {
				admission = await this.conversation.recoverSend(pending.sendId, this.abortSignal());
				this.confirmAdmission(pending, admission);
			} catch (error) {
				return this.releaseCommand(this.recoveryState(pending, error instanceof ChatApiError && error.status === 404
					? 'The server has not confirmed this send. Recheck or start over.' : 'Could not check this send. Recheck when you reconnect.'));
			}
		}
		if (admission && pending.canceling) return this.releaseCommand(await this.abortAdmitted(pending, admission));
		if (admission) return this.releaseCommand(await this.readTerminal(pending, admission));
		return this.releaseCommand(
			this.recoveryState(
				pending,
				'Admission and settlement are still unknown. Recheck later or start over.',
			),
		);
	}

	acknowledgeCompleted(): void {
		if (this.state.kind !== 'completed') return;
		this.pending = undefined;
		this.state = { kind: 'idle' };
	}

	private confirmAdmission(pending: PendingRequest, admission: GuestAdmission) {
		if (admission.guestTurns !== undefined) this.guestTurnsUsed = admission.guestTurns;
		pending.admission = admission;
		pending.admissionResult.resolve(admission);
		this.clearSend(pending.sendId);
		if (!pending.canceling) pending.onAdmitted?.(admission);
	}

	private async sendAndRead(pending: PendingRequest): Promise<ChatRequestState> {
		this.streamTools.length = 0;
		try {
			const admission = await this.conversation.send({
				message: { kind: 'user', body: pending.text, sendId: pending.sendId,
					...(pending.cardHelp && { cardHelp: pending.cardHelp }), ...(pending.cardAnswer && { cardAnswer: pending.cardAnswer }) },
			});
			this.confirmAdmission(pending, admission);
			if (pending.canceling) return pending.cancelResult.promise;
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
		const code = envelopeType(error);
		if (error instanceof ChatApiError && code !== 'admission_pending' && (error.status < 500 || code === 'inference_unconfigured')) {
			this.clearSend(pending.sendId);
			return this.terminalState(
				pending,
				'not-admitted',
				chatTurnErrorMessage(error),
				code,
			);
		}
		return this.recoveryState(
			pending,
			`Sending may have been interrupted before admission was confirmed. ${chatTurnErrorMessage(error)}`,
		);
	}

	private async abortAdmitted(pending: PendingRequest, admission: SubmissionReference): Promise<ChatRequestState> {
		try {
			await this.conversation.abort({ submissionId: admission.submissionId, signal: this.abortSignal() });
		} catch (error) {
			return this.recoveryState(
				pending,
				`Cancellation could not be confirmed. ${chatTurnErrorMessage(error)}`,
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

	private errorAfterAdmission(pending: PendingRequest, error: unknown): ChatRequestState {
		if (error instanceof ChatTurnError && error.failure === 'aborted') {
			return this.terminalState(pending, 'aborted', 'You stopped this reply.');
		}
		if (error instanceof ChatTurnError && error.failure === 'failed') {
			return this.terminalState(pending, 'failed', chatTurnErrorMessage(error));
		}
		return this.recoveryState(
			pending,
			`The admitted reply has not reached a confirmed outcome. ${chatTurnErrorMessage(error)}`,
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
				'Socratink finished without a reply. Send a shorter message or try again.',
			);
		}
		this.state = { kind: 'completed', text: pending.text, reply };
		return this.state;
	}

	private terminalState(
		pending: PendingRequest,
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
		pending: PendingRequest,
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
		return 'No model provider is set up yet. Please try again later.';
	}
	if (error instanceof ChatTurnError) {
		if (error.failure === 'terminal_event_missing') return 'The reply stopped before it finished.';
		return error.detail ?? 'The reply could not finish.';
	}
	return error instanceof Error ? error.message : 'Unable to get a reply.';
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
