import type { CardAnswer, CardHelpAction, Confidence } from '../questionnaire.ts';
import type { Tutor } from './chat-model.ts';
import { maxPageLength, maxPageNameLength } from './chat-message.ts';

/** What a learner brought in Home's tray, as text. It goes with the first message. */
/** `id` names one laying of a page in the tray, so a tab can tell its own page in a chat from another tab's. */
export type LearnerPage = { id: string; name: string; text: string };

export function isLearnerPage(value: unknown): value is LearnerPage {
	const { id, name, text } = (value ?? {}) as Partial<LearnerPage>;
	return typeof id === 'string' && /^[0-9a-f-]{36}$/.test(id) && typeof name === 'string' && name.trim() !== '' && name.length <= maxPageNameLength
		&& typeof text === 'string' && text.trim() !== '' && text.length <= maxPageLength;
}

/** Where a page the learner just added is read for goals (goals-route.ts). */
export const goalsConversation = (userId: string) => `${userId}:goals`;
/** `lines[i]` is the page line `goals[i]` rests on; empty when it is longer than `maxGoalLineLength`. */
export type PageGoals = { goals: string[]; lines?: string[] };
export const maxGoalLineLength = 600;
export const maxGoals = 4;
/** Two lines of the writing field on a phone. */
export const maxGoalLength = 80;

export type WireUserInput = { kind: 'user'; body: string; cardHelp?: CardHelpAction; cardAnswer?: CardAnswer; tutor?: Tutor; page?: LearnerPage;
	/** How sure the learner said they were, on the question card this answers. */
	confidence?: Confidence;
	/** The page line this goal rests on, as it came with the goal (`PageGoals`). The server checks it against `page` again. */
	goalLine?: string;
	/** The opening question on the screen when a conversation's first message was sent, so the server can refuse an answer to a question that has changed. */
	shown?: string };

export type WirePart =
	| { type: 'text'; text: string; state: 'streaming' | 'done' }
	| { type: `data-${string}`; data: unknown }
	| ({ type: 'dynamic-tool'; toolName: string; toolCallId: string } & (
		| { state: 'input-available'; input: unknown }
		| { state: 'output-available'; input: unknown; output: unknown }
		| { state: 'output-error'; input: unknown; errorText: string }));

export type WireMessage = {
	id: string;
	role: 'user' | 'assistant';
	// Nothing current reads it: a tab still running an older bundle hides a message without it.
	display: 'visible';
	submissionId?: string;
	parts: WirePart[];
	/** `noLine`, on the first finished reply to a message sent with a page: no line of the page was kept to check an answer against, so this chat has no written question. */
	metadata?: Record<string, unknown> & { noLine?: true; cardHelp?: CardHelpAction; cardAnswer?: CardAnswer; confidence?: Confidence; page?: { id: string; name: string } };
};

type WireSettlement = {
	submissionId: string;
	outcome: 'completed' | 'failed' | 'aborted';
	error?: unknown;
};

export type WireSnapshot = {
	v: 1;
	conversationId: string;
	messages: WireMessage[];
	settlements: WireSettlement[];
};

export type WireEventBody =
	| { type: 'conversation-reset'; snapshot: WireSnapshot }
	| { type: 'message-started'; messageId: string; submissionId?: string }
	| { type: 'message-delta'; messageId: string; kind: 'text'; delta: string }
	| { type: 'tool-input'; messageId: string; toolCallId: string; toolName: string; input: unknown }
	| { type: 'tool-output'; toolCallId: string; output: unknown }
	| { type: 'tool-output-error'; toolCallId: string; errorText: string }
	| ({ type: 'submission-settled' } & WireSettlement);

export type WireEvent = WireEventBody & { conversationId: string };

export type WireAdmission = { submissionId: string };

export type WireReply = { submissionId: string; text: string; data: Record<string, unknown[]>; metadata?: Record<string, unknown> };

/** An HTTP request the server refused, with its error envelope as `body`. */
export class ChatApiError extends Error {
	readonly status: number;
	readonly body: unknown;
	constructor(status: number, body: unknown) {
		const envelope = typeof body === 'object' && body !== null && 'error' in body ? (body as { error?: { message?: unknown } }).error : undefined;
		super(typeof envelope?.message === 'string' ? envelope.message : 'Check your connection and try again.');
		this.name = 'ChatApiError';
		this.status = status;
		this.body = body;
	}
}

export type TurnFailure = 'failed' | 'aborted' | 'terminal_event_missing';

/** An admitted turn that settled without a reply. */
export class ChatTurnError extends Error {
	readonly submissionId: string;
	readonly failure: TurnFailure;
	readonly error: unknown;
	/** The server's reason, without the submission id, for learner copy. */
	readonly detail: string | undefined;
	constructor(options: { submissionId: string; failure: TurnFailure; error?: unknown }) {
		const detail = typeof options.error === 'string' ? options.error
			: typeof options.error === 'object' && options.error !== null && 'message' in options.error && typeof options.error.message === 'string'
				? options.error.message : undefined;
		super(options.failure === 'terminal_event_missing'
			? `Agent submission ${options.submissionId} ended without a terminal event`
			: `Agent submission ${options.submissionId} ${options.failure === 'aborted' ? 'was aborted' : 'failed'}${detail ? `: ${detail}` : ''}`);
		this.name = 'ChatTurnError';
		this.submissionId = options.submissionId;
		this.failure = options.failure;
		this.error = options.error;
		this.detail = detail;
	}
}

/** The reply a submission produced: its last assistant message. */
export function replyFrom(snapshot: Pick<WireSnapshot, 'messages'>, submissionId: string): Omit<WireReply, 'submissionId'> {
	const reply = snapshot.messages.filter((m) => m.role === 'assistant' && m.submissionId === submissionId).at(-1);
	if (!reply) return { text: '', data: {} };
	const data: Record<string, unknown[]> = {};
	for (const part of reply.parts) {
		if (!part.type.startsWith('data-')) continue;
		(data[part.type.slice(5)] ??= []).push((part as { data: unknown }).data);
	}
	const text = reply.parts.flatMap((part) => part.type === 'text' ? [part.text] : []).join('\n\n');
	return { text, data, ...(reply.metadata ? { metadata: reply.metadata } : {}) };
}
