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

/** A failed reply has no label: it is one quiet line where the reply would have been. */
const outcomeLabel = {
	aborted: 'Stopped',
	'not-admitted': 'Not sent',
	failed: undefined,
} satisfies Record<Extract<ActionState, { kind: 'terminal' }>['outcome'], string | undefined>;

/** The learner's words stay in the turn for Send again, so the line says so (DESIGN.md: be considerate). A detail that
 * tells the learner something to do, such as sending a shorter message, starts with Socratink and stands as written. */
function failedReplyLine(detail: string): string {
	return detail.startsWith('Socratink') ? detail : 'Socratink didn’t answer. Your words are saved.';
}

/** With no `onAction`, as when the server would refuse it, the turn says what happened and offers no key. */
export function RequestStateTurn({ state, onAction }: { state: ActionState; onAction?: () => Promise<void> }) {
	const [attempt, setAttempt] = useState<ActionState>();
	const outcome = state.kind === 'terminal' ? state.outcome : 'recovery';
	const label = state.kind === 'terminal' ? outcomeLabel[state.outcome] : state.restored ? 'Reply on its way' : 'Connection lost';
	return (
		<div className={`turn request-state ${outcome}`} role="status" aria-live="polite">
			{label && <span className="turn-label">{label}</span>}
			<p>{outcome === 'failed' ? failedReplyLine(state.detail) : state.detail}</p>
			{onAction && <div className="request-actions">
				<Button type="button" variant={outcome === 'failed' ? 'text' : 'tint'} size="sm" className="request-action" disabled={attempt === state}
					// A press that came to nothing, as when the words changed while it waited, leaves the key ready for the next.
					onClick={() => { setAttempt(state); void onAction().finally(() => setAttempt((latest) => latest === state ? undefined : latest)); }}>
					{state.kind === 'terminal' ? 'Send again' : 'Reconnect'}
				</Button>
			</div>}
		</div>
	);
}
