// Experiment step: does today's grader give false credit on the Jev dev set, and would Jev's veto catch it?
// See experiments/2026-12-15-key-idea-jev.md, amendment 3. The grader is called the way production grades a
// written room question (gradeAnswer with the room's key ideas as target); Jev's chances are the saved ones
// from run 49731259118 (evals/key-idea-jev/dev-run-49731259118.json), so this run calls only the grader.
//
//   node evals/tutor/key-idea-grader.ts            free: prints the plan, calls nothing
//   SOCRATINK_TUTOR_MODEL=claude-sonnet-5-5 ANTHROPIC_API_KEY=... node evals/tutor/key-idea-grader.ts --live   paid: its tutor-eval.yml step was removed after the #550 STOP; restore it from git history first
//
// Each answer is graded `repeats` times; the majority result counts. Writes .cache/tutor-eval/key-idea-grader-<time>.json.
// Any failed grade exits 2 and decides nothing.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import languageModels from '../../src/learning/curated-maps/language-models.json' with { type: 'json' };
import { gradeAnswer, type Complete } from '../../src/learning/skill-map-grader.ts';
import { drawMap, type SkillMap } from '../../src/learning/skill-map.ts';
import { scoreCredit, threshold, wilson, type Answer, type DataSet, type IdeaRow } from './key-idea-jev.ts';

const setFile = 'evals/key-idea-jev/dev-set-fable.json';
const jevFile = 'evals/key-idea-jev/dev-run-49731259118.json';
const repeats = 3;
type Result = 'correct' | 'partial' | 'wrong';
export type Graded = { id: string; results: (Result | 'skipped' | 'failed')[]; grade: Result | null; problems?: string[] };

/** The room a dev-set question belongs to: "next-token-odds-q2" is room next-token-odds. */
export const roomOf = (questionId: string) => questionId.replace(/-q\d+$/u, '');

/** The majority result of the repeats, or null when no result has a majority (a skip counts as no credit). */
export function majority(results: Graded['results']): Result | null {
	for (const result of ['correct', 'partial', 'wrong'] as const) if (results.filter((value) => value === result).length * 2 > results.length) return result;
	return null;
}

/** Every dev-set question must still match the map the grader reads, or the labels judge other text. */
export function checkQuestions(set: DataSet, rooms: readonly { room: string; checks: readonly { prompt: string; keyIdeas: readonly string[] }[] }[]): string[] {
	return Object.entries(set.questions).flatMap(([id, question]) => {
		const index = Number(/-q(\d+)$/u.exec(id)?.[1]) - 1;
		const check = rooms.find((room) => room.room === roomOf(id))?.checks[index];
		return check && check.prompt === question.prompt && check.keyIdeas.join('\n') === question.keyIdeas.join('\n') ? [] : [id];
	});
}

/** Rows for scoreCredit from the saved Jev chances of one design (the mean of the run's 3 repeats). A missing
 * chance throws: read as NaN it would count as a veto. */
export function savedRows(set: DataSet, chances: Record<string, number>, design: string): IdeaRow[] {
	return set.answers.flatMap((answer) => answer.present.map((label, index) => {
		const chance = chances[`${answer.id}#${index + 1}`];
		if (typeof chance !== 'number') throw new Error(`No saved ${design} chance for ${answer.id}#${index + 1}.`);
		return { design, answer: answer.id, source: answer.source, idea: index + 1, label, chance, parts: [] };
	}));
}

/** The pre-registered counts: grader false credit (answers graded correct that miss a labelled key idea),
 * how many of those the veto catches, and how many fully right answers graded correct the veto withholds. */
export function vetoCounts(set: DataSet, rows: readonly IdeaRow[], cut = threshold) {
	const sure = set.answers.filter((answer) => !answer.unsure?.some(Boolean));
	const vetoes = (id: string) => rows.some((row) => row.answer === id && !(row.chance >= cut));
	const credited = sure.filter((answer) => answer.grader === 'correct');
	const falseCredit = credited.filter((answer) => !answer.present.every(Boolean));
	const rightCredited = credited.filter((answer) => answer.present.every(Boolean));
	return { answers: sure.length,
		falseCredit: falseCredit.map((answer) => answer.id), falseCreditHalf: falseCredit.filter((answer) => answer.kind === 'half').map((answer) => answer.id),
		caught: falseCredit.filter((answer) => vetoes(answer.id)).map((answer) => answer.id),
		rightCredited: rightCredited.length, withheld: rightCredited.filter((answer) => vetoes(answer.id)).map((answer) => answer.id),
		graderMissed: sure.filter((answer) => answer.present.every(Boolean) && answer.grader !== 'correct').map((answer) => answer.id) };
}

/** The pre-registered decision (amendment 3). */
export function decide(counts: ReturnType<typeof vetoCounts>): string {
	if (counts.falseCreditHalf.length <= 1) return 'STOP: the grader gave false credit on at most 1 half-right answer, so the veto has nothing to catch. Stop Jev work until real learner answers exist.';
	const harmOk = counts.withheld.length <= 0.1 * counts.rightCredited;
	if (counts.caught.length >= 2 && 5 * counts.caught.length > counts.withheld.length && harmOk) return 'KEEP IF THE HAND-READ HOLDS: count again with only the caught answers whose missing idea the prompt asks for (amendment 3). If at least 2 remain, keep for a shadow plan with its own card; otherwise DROP.';
	return 'DROP: the veto does not catch enough false credit for what it withholds.';
}

/** Grades every answer `repeats` times the way production grades a written room question. */
export async function gradeAll(set: DataSet, map: SkillMap, complete: Complete, model: string, log: (row: Graded, kind: string) => void = () => {}): Promise<Graded[]> {
	const graded: Graded[] = [];
	for (const answer of set.answers) {
		const question = set.questions[answer.question]!;
		const results: Graded['results'] = [];
		const problems: string[] = [];
		for (let repeat = 0; repeat < repeats; repeat += 1) {
			const grade = await gradeAnswer(complete, { map, checks: [], reveals: [], target: { roomId: roomOf(answer.question), keyIdeas: question.keyIdeas },
				question: question.prompt, answer: answer.answer, submissionId: `${answer.id}-${repeat}`, callId: `${answer.id}-${repeat}`, turn: 1,
				at: new Date().toISOString(), model, seenHelp: false }).catch((error: Error) => ({ ok: false as const, problems: [`call failed: ${error.message}`] }));
			if (!grade.ok) problems.push(`repeat ${repeat + 1}: ${grade.problems.join(' ')}`);
			results.push(!grade.ok ? 'failed' : 'skipped' in grade ? 'skipped' : grade.check.result);
		}
		const row: Graded = { id: answer.id, results, grade: majority(results), ...(problems.length ? { problems } : {}) };
		graded.push(row);
		log(row, answer.kind ?? '');
	}
	return graded;
}

export function report(set: DataSet, graded: readonly Graded[], jev: Record<string, Record<string, number>>): string[] {
	const withGrades: DataSet = { ...set, answers: set.answers.map((answer) => ({ ...answer, grader: answer.unsure?.some(Boolean) ? null : graded.find((row) => row.id === answer.id)?.grade ?? null })) };
	const lines: string[] = [];
	const sure = withGrades.answers.filter((answer) => !answer.unsure?.some(Boolean));
	const byKind = new Map<string, Answer[]>();
	for (const answer of sure) byKind.set(answer.kind ?? '?', [...(byKind.get(answer.kind ?? '?') ?? []), answer]);
	lines.push('Grader by answer kind (majority of repeats): correct / partial / wrong / none');
	for (const [kind, answers] of byKind) lines.push(`  ${kind.padEnd(11)} ${(['correct', 'partial', 'wrong'] as const).map((result) => answers.filter((answer) => answer.grader === result).length).join(' / ')} / ${answers.filter((answer) => answer.grader === null).length}  of ${answers.length}`);
	const flips = graded.filter((row) => new Set(row.results).size > 1).map((row) => row.id);
	lines.push(`Grader flips (repeats disagree): ${flips.length} of ${graded.length} ${flips.length ? `[${flips.join(', ')}]` : ''}`);
	let decision = '';
	for (const design of ['D8', 'D4']) {
		const counts = vetoCounts(withGrades, savedRows(withGrades, jev[design]!, design));
		const [low, high] = wilson(counts.withheld.length, counts.rightCredited);
		lines.push('', `${design}${design === 'D8' ? ' (decides)' : ' (report only)'} at cut-off ${threshold}, ${counts.answers} sure answers`,
			`  grader false credit: ${counts.falseCredit.length} [${counts.falseCredit.join(', ')}]; on half-right answers ${counts.falseCreditHalf.length}`,
			`  caught by the veto: ${counts.caught.length} of ${counts.falseCredit.length} [${counts.caught.join(', ')}]`,
			`  withheld from fully right answers graded correct: ${counts.withheld.length} of ${counts.rightCredited} (95% ${Math.round(low)}-${Math.round(high)}%) [${counts.withheld.join(', ')}]`,
			`  grader missed credit (fully right, not graded correct): ${counts.graderMissed.length} [${counts.graderMissed.join(', ')}]`);
		for (const row of scoreCredit(withGrades, savedRows(withGrades, jev[design]!, design))) lines.push(`  cost ${row.design}: ${row.cost} (false credit ${row.falseCredit.length} x 5 + missed ${row.missedCredit.length})`);
		if (design === 'D8') decision = decide(counts);
	}
	const falseCredit = vetoCounts(withGrades, savedRows(withGrades, jev.D8!, 'D8')).falseCredit;
	if (falseCredit.length) lines.push('', 'False credit to hand-read (does the prompt ask for the missing idea?):');
	for (const id of falseCredit) {
		const answer = withGrades.answers.find((item) => item.id === id)!;
		const question = set.questions[answer.question]!;
		lines.push(`- ${id}: Q: ${question.prompt}`, `  A: ${answer.answer}`,
			...question.keyIdeas.map((idea, index) => `  idea ${index + 1} (${answer.present[index] ? 'present' : 'ABSENT'}, D8 ${jev.D8![`${id}#${index + 1}`]}): ${idea}`));
	}
	lines.push('', `Decision: ${decision}`);
	return lines;
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false } } });
	const set = JSON.parse(await readFile(setFile, 'utf8')) as DataSet;
	const jev = JSON.parse(await readFile(jevFile, 'utf8')) as Record<string, Record<string, number>>;
	const stale = checkQuestions(set, languageModels.rooms);
	if (stale.length) throw new Error(`Dev-set questions differ from the map: ${stale.join(', ')}. Nothing was graded.`);
	console.log(`Paid grader run: ${set.answers.length} answers x ${repeats} repeats, at most ${set.answers.length * repeats * 2} grader calls (a rejected reply is asked once more).`);
	if (!values.live) {
		console.log('This calls the real grader model. Add --live to run it.');
		process.exit(2);
	}
	const drawn = drawMap(languageModels.map);
	if (!drawn.ok) throw new Error('The language model map does not draw.');
	const map: SkillMap = drawn.value;
	const { modelConfig } = await import('../../src/inference/index.ts');
	const { resolveChatModel } = await import('../../src/inference/operator.ts');
	const { completeWith } = await import('../../src/server/skill-map-judge.ts');
	const { modelRouteProblem } = await import('./credential.ts');
	const operator = resolveChatModel(process.env);
	if (!operator) throw new Error('No model credential.');
	const config = modelConfig(operator);
	console.log(`Model (grader): ${config.modelId}`);
	const routeProblem = await modelRouteProblem(config);
	if (routeProblem) throw new Error(`${routeProblem}\nNothing was graded.`);
	const graded = await gradeAll(set, map, completeWith(config), config.modelId,
		(row, kind) => console.log(`${row.id.padEnd(26)} ${kind.padEnd(10)} ${row.results.join(' ')}${row.problems ? `  PROBLEMS: ${row.problems.join(' | ')}` : ''}`));
	const failed = graded.filter((row) => row.results.includes('failed')).map((row) => row.id);
	const lines = report(set, graded, jev);
	console.log(['', ...lines].join('\n'));
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/key-idea-grader-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: config.modelId, repeats, graded, report: lines }, null, 2));
	console.log(`Wrote ${file}`);
	if (failed.length) {
		console.error(`Failed grades: ${failed.join(', ')}. This run decides nothing.`);
		process.exit(2);
	}
}

if (import.meta.main) await main();
