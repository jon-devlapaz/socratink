// The first question about an added document: 10 real documents, two goals each. Each case does what Home does: Socratink
// writes the goals for the document (page-goals.ts), the learner takes one and sends it with the document, and the tutor
// asks its first question. A person marks each question by hand (evals/tutor/pages/README.md says how).
import { readFileSync } from 'node:fs';
import { goalsFrom } from '../../src/learning/page-goals.ts';
import type { AskLearner, Scenario } from './scenarios.ts';

/** The text of each document as the app reads it out of the PDF. Sources and licences are in pages/README.md. */
export const documents = ['ai-judges-chapter', 'ai-tutoring-trial', 'causal-modelling', 'covid-evolution-review', 'fisher-matrix',
	'hopfield-chapter', 'radio-universe-lecture', 'right-hand-rule-history', 'rl-for-neuroscience', 'what-is-work-for'] as const;

export const pageText = (name: string) => readFileSync(new URL(`./pages/${name}.txt`, import.meta.url), 'utf8');

export const firstQuestionScenarios: readonly Scenario[] = documents.flatMap((name, index) => {
	let goals: Promise<string[]> | undefined;
	// Both cases of a document share one list, so goal 2 is a different goal. A failed call is not kept.
	const goalsFor = (ask: AskLearner) => goals ??= goalsFrom(ask, pageText(name)).catch((error: unknown) => { goals = undefined; throw error; });
	return [1, 2].map((number): Scenario => ({
		name: `first-question-${name}-${number}`,
		summary: `The first question about ${name}, when the learner takes goal ${number}. Marked by hand.`,
		maxTurns: 1,
		next: async (_turns, ask) => {
			const goal = (await goalsFor(ask))[number - 1];
			if (!goal) throw new Error(`Socratink wrote no goal ${number} for ${name}.`);
			return { text: goal, page: { id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`, name: `${name}.pdf`, text: pageText(name) } };
		},
		// The checks every reply gets still run. Whether the question is a good one is for a person to say.
		expect: () => [],
	}));
});
