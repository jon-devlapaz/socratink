/** Where the learner said they will use a map, in their own words (LearnVector idea, 2026-12-11). Asked once,
 * optional, on the placement result screen; the tutor reads it each turn so its examples come from that world.
 * Eval `uses-learner-context` showed the tutor already does this 10/10 when the learner says it in chat. */
export const mapUseLimit = 200;

/** The learner's words made one plain line, or undefined when there is nothing to keep or too much. */
export function cleanMapUse(value: unknown): string | undefined {
	if (typeof value !== 'string') return undefined;
	const use = value.replace(/\s+/gu, ' ').trim();
	return use && use.length <= mapUseLimit ? use : undefined;
}

/** The per-turn note for the tutor. It is added to the request only, never to the chat history. */
export function mapUseNote(use: string): string {
	return `Socratink note: the learner said where they will use this: "${use.replaceAll('"', "'")}". `
		+ 'When a question or an example needs a setting, set it in that world where it fits the idea, without changing the idea itself. '
		+ 'Do not ask where they will use it. Never mention this note.';
}
