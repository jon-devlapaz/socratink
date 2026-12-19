// Does the production grader give full credit to a fair answer that names a different valid pair than the key?
// Pre-registered in experiments/2026-12-19-open-set-grader.md; cases in evals/map-quality/open-set-cases.json.
// Each answer is graded the way production grades a written room question (gradeAnswer with the room's key
// ideas as target), as evals/tutor/key-idea-grader.ts does.
//
//   node evals/map-quality/open-set-grader.ts          free: checks the cases against the maps, prints the plan
//   SOCRATINK_TUTOR_MODEL=claude-sonnet-5-5 ANTHROPIC_API_KEY=... node evals/map-quality/open-set-grader.ts --live
//     paid: only through the tutor-eval workflow, which has no step for it yet (adding one edits .github/)
//
// Any failed grade exits 2 and decides nothing. Writes .cache/tutor-eval/open-set-grader-<time>.json.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import aiAgents from '../../src/learning/curated-maps/ai-agents.json' with { type: 'json' };
import languageModels from '../../src/learning/curated-maps/language-models.json' with { type: 'json' };
import utilitarianism from '../../src/learning/curated-maps/utilitarianism.json' with { type: 'json' };
import { gradeAnswer, type Complete } from '../../src/learning/skill-map-grader.ts';
import { drawMap, type SkillMap } from '../../src/learning/skill-map.ts';
import { majority, type Graded } from '../tutor/key-idea-grader.ts';

const casesFile = 'evals/map-quality/open-set-cases.json';
const repeats = 3;
type Result = 'correct' | 'partial' | 'wrong';
type Case = { kind: 'key' | 'other' | 'near-miss'; expect: Result; answer: string };
type Curated = { map: Parameters<typeof drawMap>[0]; rooms: readonly { room: string; checks: readonly { prompt: string; keyIdeas: readonly string[] }[] }[] };
export type Row = Graded & { question: string; kind: Case['kind']; expect: Result };

const maps: Record<string, Curated> = { 'ai-agents': aiAgents as Curated, 'language-models': languageModels as Curated, utilitarianism: utilitarianism as Curated };

/** The map, room and check a case id names ("ai-agents/retrieval/Q2"), or null when the map no longer has it. */
export function findCheck(id: string, from: Record<string, Curated> = maps) {
	const [mapId, roomId, q] = id.split('/');
	const curated = from[mapId ?? ''];
	const check = curated?.rooms.find((room) => room.room === roomId)?.checks[Number(q?.slice(1)) - 1];
	return curated && check && roomId ? { curated, roomId, check } : null;
}

/** Ids whose question is gone, or whose prompt no longer names "two" things, so the cases would test other text. */
export function staleIds(questions: Record<string, readonly Case[]>, from: Record<string, Curated> = maps): string[] {
	return Object.keys(questions).filter((id) => !/\btwo\b/iu.test(findCheck(id, from)?.check.prompt ?? ''));
}

/** Pre-registered decision: a question has the fault when its key answers are graded correct but a fair other answer is not. */
export function decide(rows: readonly Row[]) {
	const questions = [...new Set(rows.map((row) => row.question))];
	const verdicts = questions.map((question) => {
		const mine = rows.filter((row) => row.question === question);
		const controlOk = mine.filter((row) => row.kind === 'key').every((row) => row.grade === 'correct');
		const denied = mine.filter((row) => row.kind === 'other' && row.grade !== 'correct').map((row) => row.id);
		return { question, verdict: !controlOk ? 'control failed: decides nothing' : denied.length ? 'FAULT' : 'clean', denied };
	});
	const nearMissCredited = rows.filter((row) => row.kind === 'near-miss' && row.grade === 'correct').map((row) => row.id);
	return { verdicts, faults: verdicts.filter((item) => item.verdict === 'FAULT').length, nearMissCredited };
}

async function gradeAll(questions: Record<string, readonly Case[]>, complete: Complete, model: string, log: (row: Row) => void) {
	const rows: Row[] = [];
	for (const [question, cases] of Object.entries(questions)) {
		const { curated, roomId, check } = findCheck(question)!;
		const drawn = drawMap(curated.map);
		if (!drawn.ok) throw new Error(`${question}: the map does not draw.`);
		const map: SkillMap = drawn.value;
		for (const [index, item] of cases.entries()) {
			const id = `${question}#${index + 1}`;
			const results: Graded['results'] = [];
			const problems: string[] = [];
			for (let repeat = 0; repeat < repeats; repeat += 1) {
				const grade = await gradeAnswer(complete, { map, checks: [], reveals: [], target: { roomId, keyIdeas: check.keyIdeas },
					question: check.prompt, answer: item.answer, submissionId: `${id}-${repeat}`, callId: `${id}-${repeat}`, turn: 1,
					at: new Date().toISOString(), model, seenHelp: false }).catch((error: Error) => ({ ok: false as const, problems: [`call failed: ${error.message}`] }));
				if (!grade.ok) problems.push(`repeat ${repeat + 1}: ${grade.problems.join(' ')}`);
				results.push(!grade.ok ? 'failed' : 'skipped' in grade ? 'skipped' : grade.check.result);
			}
			const row: Row = { id, question, kind: item.kind, expect: item.expect, results, grade: majority(results), ...(problems.length ? { problems } : {}) };
			rows.push(row);
			log(row);
		}
	}
	return rows;
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false } } });
	const { questions } = JSON.parse(await readFile(casesFile, 'utf8')) as { questions: Record<string, Case[]> };
	const stale = staleIds(questions);
	if (stale.length) throw new Error(`Cases no longer match the maps: ${stale.join(', ')}. Nothing was graded.`);
	const count = Object.values(questions).flat().length;
	console.log(`Paid grader run: ${count} answers x ${repeats} repeats, at most ${count * repeats * 2} grader calls (a rejected reply is asked once more).`);
	if (!values.live) {
		console.log('This calls the real grader model. Add --live to run it.');
		process.exit(2);
	}
	const { modelConfig } = await import('../../src/inference/index.ts');
	const { resolveChatModel } = await import('../../src/inference/operator.ts');
	const { completeWith } = await import('../../src/server/skill-map-judge.ts');
	const { modelRouteProblem } = await import('../tutor/credential.ts');
	const operator = resolveChatModel(process.env);
	if (!operator) throw new Error('No model credential.');
	const config = modelConfig(operator);
	console.log(`Model (grader): ${config.modelId}`);
	const routeProblem = await modelRouteProblem(config);
	if (routeProblem) throw new Error(`${routeProblem}\nNothing was graded.`);
	const rows = await gradeAll(questions, completeWith(config), config.modelId,
		(row) => console.log(`${row.id.padEnd(40)} ${row.kind.padEnd(9)} expect ${row.expect.padEnd(7)} ${row.results.join(' ')}${row.problems ? `  PROBLEMS: ${row.problems.join(' | ')}` : ''}`));
	const decision = decide(rows);
	console.log(['', ...decision.verdicts.map((item) => `${item.question}: ${item.verdict}${item.denied.length ? ` [${item.denied.join(', ')}]` : ''}`),
		`Questions with the fault: ${decision.faults} of ${decision.verdicts.length}`,
		`Near misses graded correct: ${decision.nearMissCredited.length} [${decision.nearMissCredited.join(', ')}]`].join('\n'));
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/open-set-grader-${new Date().toISOString().replace(/[:.]/gu, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: config.modelId, repeats, rows, decision }, null, 2));
	console.log(`Wrote ${file}`);
	if (rows.some((row) => row.results.includes('failed'))) {
		console.error('Some grades failed. This run decides nothing.');
		process.exit(2);
	}
}

if (import.meta.main) await main();
