import { guestTurnsHeader } from '../../config/guest-turns.ts';
import { ChatApiError, ChatTurnError, replyFrom, type WireAdmission, type WireEvent, type WireReply, type WireSnapshot, type WireUserInput } from '../../config/chat-wire.ts';

type Headers = Record<string, string> | (() => Record<string, string>);
export type GuestAdmission = WireAdmission & { guestTurns?: number };
type ReadOptions = { signal?: AbortSignal; onEvent?: (event: WireEvent) => void | Promise<void> };

const firstRetryMs = 250;
const lastRetryMs = 5_000;

/** A chat client over plain HTTP: POST to send, one Server-Sent Events GET per
 * turn to follow it. Every events connection opens with a full reset, so a
 * dropped connection just reconnects; nothing needs a cursor. */
export function createStreamClient(options: { url: string; headers?: Headers }) {
	const { url } = options;
	const headers = () => (typeof options.headers === 'function' ? options.headers() : options.headers) ?? {};

	// Only a guest's counted or refunded turn carries the count (#185).
	const guestPost = async <T extends object>(target: string, body: unknown, signal?: AbortSignal): Promise<T & { guestTurns?: number }> => {
		const response = await fetch(target, { method: 'POST', body: JSON.stringify(body), signal, cache: 'no-store',
			headers: { ...headers(), 'content-type': 'application/json' } });
		if (!response.ok) throw await apiError(response);
		const result = await response.json() as T;
		const guestTurns = guestTurnsOf(response);
		return guestTurns === undefined ? result : { ...result, guestTurns };
	};

	return {
		url,
		async send({ message, signal }: { message: WireUserInput; signal?: AbortSignal }): Promise<GuestAdmission> {
			return guestPost<WireAdmission>(url, message, signal);
		},
		// A guest's Cancel that stopped a reply gives the turn back with the new count (#124).
		abort({ submissionId, signal }: { submissionId: string; signal?: AbortSignal }) {
			return guestPost<{ aborted: boolean }>(`${url}/abort`, { submissionId }, signal);
		},
		/** `onGuestTurns` hears how many turns a guest has used, also when the conversation cannot be read (#393). A read
		 * with no count is not a guest's, as after sign-in in another tab, so it hears undefined. */
		async history({ signal, onGuestTurns }: { signal?: AbortSignal; onGuestTurns?: (used: number | undefined) => void } = {}): Promise<WireSnapshot> {
			const response = await fetch(url, { signal, cache: 'no-store', headers: headers() });
			const guestTurns = guestTurnsOf(response);
			if (guestTurns !== undefined || response.ok) onGuestTurns?.(guestTurns);
			if (!response.ok) throw await apiError(response);
			return response.json() as Promise<WireSnapshot>;
		},
		async read(target: WireAdmission | string, { signal, onEvent }: ReadOptions = {}): Promise<WireReply> {
			const submissionId = typeof target === 'string' ? target : target.submissionId;
			const fresh = deduplicator(submissionId);
			let retryMs = firstRetryMs;
			for (;;) {
				signal?.throwIfAborted();
				let latest: WireSnapshot | undefined;
				let settlement: WireSnapshot['settlements'][number] | undefined;
				try {
					const response = await fetch(`${url}/events`, { headers: headers(), signal, cache: 'no-store' });
					if (!response.ok) {
						if (response.status < 500) throw await apiError(response);
						await response.body?.cancel();
					} else {
						for await (const event of serverEvents(response.body!)) {
							if (event.type === 'conversation-reset') {
								latest = event.snapshot;
								settlement = latest.settlements.find((entry) => entry.submissionId === submissionId);
								if (settlement) break;
							}
							const forward = fresh(event);
							if (forward) {
								retryMs = firstRetryMs;
								await onEvent?.(forward);
							}
						}
					}
				} catch (error) {
					if (signal?.aborted) throw signal.reason;
					if (error instanceof ChatApiError) throw error;
				}
				if (latest && settlement) {
					if (settlement.outcome === 'completed') return { ...replyFrom(latest, submissionId), submissionId };
					throw new ChatTurnError({ submissionId, failure: settlement.outcome, error: settlement.error });
				}
				if (latest && !hasPendingTurn(latest) && !latest.messages.some((m) => m.submissionId === submissionId)) {
					throw new ChatTurnError({ submissionId, failure: 'terminal_event_missing' });
				}
				await pause(retryMs, signal);
				retryMs = Math.min(retryMs * 2, lastRetryMs);
			}
		},
	};
}

export type StreamClient = ReturnType<typeof createStreamClient>;

function guestTurnsOf(response: Response): number | undefined {
	const used = Number(response.headers.get(guestTurnsHeader) ?? NaN);
	return Number.isInteger(used) && used >= 0 ? used : undefined;
}

async function apiError(response: Response): Promise<ChatApiError> {
	const text = await response.text();
	let body: unknown = text;
	try { body = JSON.parse(text); } catch {}
	return new ChatApiError(response.status, body);
}

async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<WireEvent> {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = '';
	try {
		for (;;) {
			const { done, value } = await reader.read();
			if (done) return;
			buffer += decoder.decode(value, { stream: true });
			let end: number;
			while ((end = buffer.indexOf('\n\n')) >= 0) {
				const block = buffer.slice(0, end);
				buffer = buffer.slice(end + 2);
				const data = block.split('\n').filter((line) => line.startsWith('data: ')).map((line) => line.slice(6)).join('\n');
				if (data) yield JSON.parse(data) as WireEvent;
			}
		}
	} finally {
		await reader.cancel().catch(() => {});
		reader.releaseLock();
	}
}

function deduplicator(submissionId: string) {
	const otherMessages = new Set<string>();
	const otherTools = new Set<string>();
	const once = new Set<string>();
	const delivered = new Map<string, string>();
	let replayed = new Map<string, string>();
	return (event: WireEvent): WireEvent | undefined => {
		if (event.type === 'message-started' && event.submissionId && event.submissionId !== submissionId) {
			otherMessages.add(event.messageId);
		}
		if ('messageId' in event && otherMessages.has(event.messageId)) {
			if (event.type === 'tool-input') otherTools.add(event.toolCallId);
			return undefined;
		}
		if ('toolCallId' in event && otherTools.has(event.toolCallId)) return undefined;
		if (event.type === 'submission-settled' && event.submissionId !== submissionId) return undefined;
		switch (event.type) {
			case 'conversation-reset':
				replayed = new Map();
				return undefined;
			case 'message-delta': {
				const key = `${event.messageId}\u0000${event.kind}`;
				const text = (replayed.get(key) ?? '') + event.delta;
				replayed.set(key, text);
				const before = delivered.get(key) ?? '';
				if (text.length <= before.length) return undefined;
				delivered.set(key, text);
				return { ...event, delta: text.slice(before.length) };
			}
			default: {
				const key = `${event.type}\u0000${'messageId' in event && event.type === 'message-started' ? event.messageId
					: 'toolCallId' in event ? event.toolCallId : 'submissionId' in event ? event.submissionId : ''}`;
				if (once.has(key)) return undefined;
				once.add(key);
				return event;
			}
		}
	};
}

function hasPendingTurn(snapshot: WireSnapshot): boolean {
	const settled = new Set(snapshot.settlements.map((s) => s.submissionId));
	return snapshot.messages.some((m) => m.role === 'user' && m.submissionId && !settled.has(m.submissionId));
}

function pause(ms: number, signal?: AbortSignal): Promise<void> {
	signal?.throwIfAborted();
	return new Promise((resolve, reject) => {
		const timer = setTimeout(done, ms);
		function done() { signal?.removeEventListener('abort', stop); resolve(); }
		function stop() { clearTimeout(timer); reject(signal!.reason); }
		signal?.addEventListener('abort', stop, { once: true });
	});
}
