/** After a miss the door stays shut for the rest of that day (the learner's own calendar day, `YYYY-MM-DD`). */
export function doorOpen(tries: readonly { day: string; passed: boolean }[], today: string): boolean {
	const last = tries.at(-1);
	return !last || last.passed || last.day < today;
}

/** Use the hosting platform's time zone, never a client-supplied clock, for a live try and its map. */
export function serverDay(timeZone?: string, now = new Date()): string {
	if (timeZone) {
		try { return now.toLocaleDateString('sv-SE', { timeZone }); } catch { /* Unknown zone: use UTC. */ }
	}
	return now.toISOString().slice(0, 10);
}

/** The learner's calendar day, read when it is used so a visit that runs past midnight records the right day.
 * `?day=2026-12-18` stands in for a later day, to try the next-day door now. */
export function labDay(search: string, now = new Date()): string {
	const stand = new URLSearchParams(search).get('day') ?? '';
	if (/^\d{4}-\d{2}-\d{2}$/.test(stand)) return stand;
	return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

const dayPattern = /^\d{4}-\d{2}-\d{2}$/;
/** The day a page names, as the server takes it. A learner's calendar day is never more than one day from the
 * server's UTC day; any other day is refused unless stand-in days are allowed (previews, to try the next-day door). */
export function acceptedDay(day: unknown, standIn: boolean, now = new Date()): string | undefined {
	if (typeof day !== 'string' || !dayPattern.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) return undefined;
	if (standIn) return day;
	const apart = Math.abs(Date.parse(`${day}T00:00:00Z`) - Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`));
	return apart <= 86_400_000 ? day : undefined;
}
