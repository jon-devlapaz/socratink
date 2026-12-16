/** After a miss the door stays shut for the rest of that day (the learner's own calendar day, `YYYY-MM-DD`). */
export function doorOpen(tries: readonly { day: string; passed: boolean }[], today: string): boolean {
	const last = tries.at(-1);
	return !last || last.passed || last.day < today;
}
