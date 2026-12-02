import { steeringMessages } from '../config/chat-message.ts';

export type SteeringKind = keyof typeof steeringMessages;

/** The pacing buttons are gone, but older transcripts still hold their
 * messages, so those still show as the short line the learner saw. */
const steeringSaid: Record<SteeringKind, string> = {
	'smaller-step': 'Smaller step, please.',
	'try-unaided': 'Let me try this unaided.',
};

const steeringKinds = ['smaller-step', 'try-unaided'] as const satisfies readonly SteeringKind[];

export function formatSteeringMessage(kind: SteeringKind): string {
	return steeringMessages[kind];
}

/** The short line a sent steering message shows as, or undefined when the
 * text is not one of these controls' messages. */
export function steeringSaidText(text: string): string | undefined {
	const kind = steeringKinds.find((candidate) => formatSteeringMessage(candidate) === text);
	return kind && steeringSaid[kind];
}

