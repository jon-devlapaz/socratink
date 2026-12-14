import type { Check } from './skill-map.ts';

type Signals = Pick<Check, 'aided' | 'seenHelp'>;
export type Help = 'helped' | 'own' | 'unsure';

/** The stored grade already includes reveal marks and authored lessons. Only extra help seen by code is uncertain. */
export function helpOf(check: Signals): Help {
	if (check.aided) return 'helped';
	return check.seenHelp === true ? 'unsure' : 'own';
}

export type HelpReader = 'roomCredit' | 'schedule' | 'mark' | 'journalEvidence' | 'northStarGraded';

/** Jon's rule (2026-12-14): an answer right after teaching that code saw is not the learner's own, so credit and
 * marks count it as helped. `northStarGraded` stays the stored grade: it is the view the seen audit compares against. */
export const unsureCounts: Readonly<Record<HelpReader, 'helped' | 'own'>> = {
	roomCredit: 'helped',
	schedule: 'helped',
	mark: 'helped',
	journalEvidence: 'helped',
	northStarGraded: 'own',
};

export function helpedFor(reader: HelpReader, check: Signals): boolean {
	const help = helpOf(check);
	return help === 'helped' || (help === 'unsure' && unsureCounts[reader] === 'helped');
}
