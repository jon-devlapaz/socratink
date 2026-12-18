// EXPERIMENT ONLY (experiments/2026-12-18-no-take-back.md, run 2). One eval run compares five ways to stop the tutor
// taking a right reply back on the next written question. Scenarios run one at a time, and each sets its arm before
// its chat. The app never sets an arm, so it runs `base`. This file and its readers go when the run is read: the
// arm that wins is written in plainly, in its own PR.
export const noteArms = ['base', 'pairing', 'inline', 'key', 'ban', 'phrase'] as const;
export type NoteArm = typeof noteArms[number];

let arm: NoteArm = 'base';
export const setNoteArm = (next: NoteArm): void => { arm = next; };
export const noteArm = (): NoteArm => arm;
