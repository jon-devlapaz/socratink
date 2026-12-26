import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { chatRequestControls, type ChatRequestState } from './client/conversation.ts';

export type RequestControlElements = {
	input: HTMLTextAreaElement;
	button: HTMLButtonElement;
	lockup: HTMLButtonElement;
	activeTurn: HTMLElement;
};

export function applyRequestControlState(
	state: ChatRequestState,
	elements: RequestControlElements,
): void {
	const controls = chatRequestControls(state);
	elements.input.disabled = controls.composerLocked;
	elements.button.disabled = controls.composerLocked;
	elements.lockup.classList.toggle('is-working', controls.busy);
}

export function focusAfterRequestStatePaint(
	state: ChatRequestState,
	elements: Pick<RequestControlElements, 'input' | 'activeTurn'>,
): void {
	if (document.querySelector('[role="dialog"][data-state="open"]')) return;
	if (chatRequestControls(state).composerLocked || elements.input.disabled) {
		const action = elements.activeTurn.querySelector<HTMLElement>(
			'.request-actions .request-action, .chat-gate-btn',
		);
		if (action) {
			action.focus();
			return;
		}
	}
	const question = elements.activeTurn.querySelector<HTMLElement>('.questionnaire fieldset');
	if (question) question.focus({ preventScroll: true });
	else elements.input.focus();
}

type ActionState = Extract<ChatRequestState, { kind: 'recovery' | 'terminal' }>;

const outcomeLabel = {
	aborted: 'Stopped',
	'not-admitted': 'Not sent',
	failed: 'Socratink could not reply',
} satisfies Record<Extract<ActionState, { kind: 'terminal' }>['outcome'], string>;

/** With no `onAction`, as when the server would refuse it, the turn says what happened and offers no key. */
export function RequestStateTurn({ state, onAction }: { state: ActionState; onAction?: () => Promise<void> }) {
	const [attempt, setAttempt] = useState<ActionState>();
	const outcome = state.kind === 'terminal' ? state.outcome : 'recovery';
	return (
		<div className={`turn request-state ${outcome}`} role="status" aria-live="polite">
			<span className="turn-label">{state.kind === 'terminal' ? outcomeLabel[state.outcome] : state.restored ? 'Reply on its way' : 'Connection lost'}</span>
			<p>{state.detail}</p>
			{onAction && <div className="request-actions">
				<Button type="button" variant="outline" className="request-action" disabled={attempt === state}
					// A press that came to nothing, as when the words changed while it waited, leaves the key ready for the next.
					onClick={() => { setAttempt(state); void onAction().finally(() => setAttempt((latest) => latest === state ? undefined : latest)); }}>
					{state.kind === 'terminal' ? 'Send again' : 'Reconnect'}
				</Button>
			</div>}
		</div>
	);
}
