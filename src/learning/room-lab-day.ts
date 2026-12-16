/** After a miss the door stays shut for the rest of that day (the learner's own calendar day, `YYYY-MM-DD`). */
export function doorOpen(tries: readonly { day: string; passed: boolean }[], today: string): boolean {
	const last = tries.at(-1);
	return !last || last.passed || last.day < today;
}

/** The learner's calendar day, read when it is used so a visit that runs past midnight records the right day.
 * `?day=2026-12-18` stands in for a later day, to try the next-day door now. */
export function labDay(search: string, now = new Date()): string {
	const stand = new URLSearchParams(search).get('day') ?? '';
	if (/^\d{4}-\d{2}-\d{2}$/.test(stand)) return stand;
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}
