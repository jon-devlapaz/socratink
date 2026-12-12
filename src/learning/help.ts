import type { Check } from './skill-map.ts';

type Signals = Pick<Check, 'aided' | 'seenHelp'>;
export type Help = 'helped' | 'own' | 'unsure';

/** The stored grade already includes reveal marks and authored lessons. Only extra help seen by code is uncertain. */
export function helpOf(check: Signals): Help {
	if (check.aided) return 'helped';
	return check.seenHelp === true ? 'unsure' : 'own';
}

export type HelpReader = 'roomCredit' | 'schedule' | 'mark' | 'journalEvidence' | 'northStarGraded';

/** Step 1 preserves the existing differences. Step 2 decides how each reader treats unsure. */
export const unsureCounts: Readonly<Record<HelpReader, 'helped' | 'own'>> = {
	roomCredit: 'own',
	schedule: 'helped',
	mark: 'own',
	journalEvidence: 'helped',
	northStarGraded: 'own',
};

export function helpedFor(reader: HelpReader, check: Signals): boolean {
	const help = helpOf(check);
	return help === 'helped' || (help === 'unsure' && unsureCounts[reader] === 'helped');
}
