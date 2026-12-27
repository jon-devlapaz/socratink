import type { WireEvent, WirePart } from '../config/chat-wire.ts';
import { revealToolName } from '../reveal.ts';
import { isQuestionnaireTool } from '../questionnaire.ts';

const outputLimit = 8_000;

export type ToolCallState = 'running' | 'done' | 'failed';

export type DisplayedToolCall = {
	id: string;
	name: string;
	state: ToolCallState;
	output?: string;
};

export function toolsFromParts(parts: readonly WirePart[]): DisplayedToolCall[] {
	const tools: DisplayedToolCall[] = [];
	for (const part of parts) {
		if (part.type !== 'dynamic-tool') continue;
		tools.push(displayedToolFromPart(part));
	}
	return tools;
}

export function visibleCardTools(
	calls: readonly DisplayedToolCall[],
	options: { readonly questionnaire?: unknown } = {},
): DisplayedToolCall[] {
	// The tutor is offered only present_question and the quiet mark_reveal. A call to any
	// other name is the model inventing a tool; its harness error is not for the learner.
	// A question that failed never shows either: its error holds the call, with choices that can give the answer away.
	return calls.filter((call) => isQuestionnaireTool(call.name) && call.state !== 'failed' && !options.questionnaire);
}

/** Whether a question card failed, so a reply with nothing else in it owes the learner this line. */
export const failedQuestionText = 'Socratink could not show its question. Send your message again.';
export function questionFailed(calls: readonly DisplayedToolCall[]): boolean {
	return calls.some((call) => isQuestionnaireTool(call.name) && call.state === 'failed');
}

export function applyToolStreamEvent(
	calls: DisplayedToolCall[],
	event: WireEvent,
): boolean {
	switch (event.type) {
		case 'tool-input': {
			const existing = calls.find((call) => call.id === event.toolCallId);
			if (existing && existing.state !== 'running') return false;
			return upsertTool(calls, {
				id: event.toolCallId,
				name: event.toolName,
				state: 'running',
			});
		}
		case 'tool-output':
			return upsertTool(calls, {
				id: event.toolCallId,
				name: existingName(calls, event.toolCallId),
				state: 'done',
				output: formatToolOutput(event.output),
			});
		case 'tool-output-error':
			return upsertTool(calls, {
				id: event.toolCallId,
				name: existingName(calls, event.toolCallId),
				state: 'failed',
				output: event.errorText,
			});
		default:
			return false;
	}
}

export function formatToolOutput(value: unknown): string {
	if (value == null) return '';
	const text = typeof value === 'string' ? value : stringifyOutput(value);
	if (text.length <= outputLimit) return text;
	return `${text.slice(0, outputLimit)}\n…`;
}

export function toolStateLabel(state: ToolCallState): string {
	switch (state) {
		case 'running':
			return 'Running';
		case 'done':
			return 'Done';
		case 'failed':
			return 'Failed';
		default: {
			const exhaustive: never = state;
			return exhaustive;
		}
	}
}

export function visibleToolOutput(call: DisplayedToolCall): string | undefined {
	if (!call.output) return undefined;
	if (isQuietTool(call.name)) return undefined;
	if (isQuestionnaireTool(call.name)) return undefined;
	return call.output;
}

function displayedToolFromPart(
	part: Extract<WirePart, { type: 'dynamic-tool' }>,
): DisplayedToolCall {
	const base = { id: part.toolCallId, name: part.toolName };
	switch (part.state) {
		case 'input-available':
			return { ...base, state: 'running' };
		case 'output-available':
			return {
				...base,
				state: 'done',
				output: formatToolOutput(part.output),
			};
		case 'output-error':
			return {
				...base,
				state: 'failed',
				output: part.errorText,
			};
		default: {
			const exhaustive: never = part;
			return exhaustive;
		}
	}
}

function upsertTool(calls: DisplayedToolCall[], next: DisplayedToolCall): boolean {
	const index = calls.findIndex((call) => call.id === next.id);
	if (index < 0) {
		calls.push(next);
		return true;
	}
	const previous = calls[index];
	if (
		previous
		&& previous.name === next.name
		&& previous.state === next.state
		&& previous.output === next.output
	) {
		return false;
	}
	calls[index] = {
		...next,
		name: next.name === 'tool' && previous?.name ? previous.name : next.name,
	};
	return true;
}

function existingName(calls: readonly DisplayedToolCall[], id: string): string {
	return calls.find((call) => call.id === id)?.name ?? 'tool';
}

function stringifyOutput(value: unknown): string {
	try {
		return JSON.stringify(value, null, 2) ?? '';
	} catch {
		return String(value);
	}
}

function isQuietTool(name: string): boolean {
	return name === revealToolName;
}
