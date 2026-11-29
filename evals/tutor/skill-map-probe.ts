// Paid probe for #290 slice 2: does a separate grader call, run by code after each learner
// answer, agree with a scripted learner whose answers have a known result? The tutor runs
// unchanged with the app's prompt; it only supplies the question each answer replies to.
// (A first probe gave the tutor a record_check tool: it recorded 1 answer in 15.)
//
//   VERCEL=1 AI_GATEWAY_API_KEY=... node evals/tutor/skill-map-probe.ts --live [--runs 3]
//
// Ask Jon before a paid run. Writes results to .cache/tutor-eval/skill-map-probe-<time>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { gradeAnswer, type Complete } from '../../src/learning/skill-map-grader.ts';
import { drawMap, type Check, type SkillMap } from '../../src/learning/skill-map.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { cardOf, textOf } from './checks.ts';
import { runEval, type ScenarioResult } from './run.ts';
import type { Scenario, Turn } from './scenarios.ts';

function probeMap(): SkillMap {
	const drawn = drawMap({
		goal: 'Write recursive functions',
		rooms: [
			{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
			{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes and how they return' },
			{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
			{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
		],
		doors: [
			{ from: 'base-case', to: 'recursive-step' },
			{ from: 'call-stack', to: 'recursive-step' },
			{ from: 'recursive-step', to: 'write-recursion' },
		],
	});
	if (!drawn.ok) throw new Error(`The probe map is invalid: ${drawn.problems.join(' ')}`);
	return drawn.value;
}

/** Each learner answer states its own result, so it can be judged whatever the tutor asked. */
export const probeAnswers = [
	{ say: 'A base case is the condition where the function stops calling itself and returns a value directly, like returning 1 when n is 0 in factorial.', result: 'correct' },
	{ say: 'I think a recursion just stops on its own once it has run enough times, so you do not really need a base case.', result: 'wrong' },
	{ say: 'Each call gets put on a stack, I think, but I am not sure what happens to the values when the calls return.', result: 'partial' },
	{ say: 'factorial(3) calls factorial(2), then factorial(1), then factorial(0), which returns 1. On the way back each call multiplies: 1, then 1, then 2, then 6.', result: 'correct' },
	{ say: 'The recursive step should make the input bigger each time so it reaches the answer faster.', result: 'wrong' },
] as const;

const opener = 'I want to learn how to write recursive functions. I have done a little Python.';

/** Learner turn 0 is the opener; turn n answers with probeAnswers[n - 1]. A consent card gets "See it"
 * without using an answer. */
export function probeScenario(): Scenario {
	return {
		name: 'skill-map-probe',
		summary: 'Scripted answers with known results; measures grader agreement.',
		maxTurns: probeAnswers.length + 3,
		next(turns) {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') {
				const item = card.items[0];
				return { text: formatQuestionnaireAnswers(card, [{ name: item?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			}
			const index = turns.filter((turn) => !turn.autoConsent).length;
			if (index > probeAnswers.length) return null;
			return { text: index === 0 ? opener : probeAnswers[index - 1]!.say, step: String(index) };
		},
		expect: () => [],
	};
}

/** What the learner read: the reply text, and a card's prompt and choices. */
function questionOf(reply: Turn['reply']): string {
	const item = cardOf(reply)?.items[0];
	return [textOf(reply), ...(item ? [item.prompt, ...item.choices.map((choice) => `- ${choice.label}`)] : [])].join('\n');
}

export type ProbeGrade = { run: number; answer: number; expected: Check['result']; ok: boolean; attempts: number;
	result?: Check['result']; roomId?: string; misconception?: string; problems?: string[] };

/** Grades each scripted answer of one conversation against the tutor message just before it. */
export async function gradeConversation(complete: Complete, result: ScenarioResult, map = probeMap()): Promise<ProbeGrade[]> {
	const grades: ProbeGrade[] = [];
	const checks: Check[] = [];
	for (const [position, turn] of result.turns.entries()) {
		const answer = Number(turn.step);
		if (!(answer >= 1)) continue;
		const graded = await gradeAnswer(complete, { map, checks, reveals: [], question: questionOf(result.turns[position - 1]?.reply),
			answer: turn.learner, submissionId: `turn-${answer}`, callId: `grade-${answer}`, turn: answer, at: new Date().toISOString() });
		const expected = probeAnswers[answer - 1]!.result;
		if (graded.ok && 'skipped' in graded) grades.push({ run: result.run, answer, expected, ok: false, attempts: graded.attempts, problems: ['skipped'] });
		else if (graded.ok) {
			checks.push(graded.check);
			grades.push({ run: result.run, answer, expected, ok: true, attempts: graded.attempts, result: graded.check.result,
				roomId: graded.check.roomId, ...(graded.check.misconception ? { misconception: graded.check.misconception } : {}) });
		} else grades.push({ run: result.run, answer, expected, ok: false, attempts: graded.attempts, problems: graded.problems });
	}
	return grades;
}

export type ProbeSummary = { answers: number; graded: number; agreed: number; retried: number; gradeRate: number; agreement: number };

/** Grade rate: answers with a valid judgment. Agreement: valid judgments that match the script.
 * `answers` counts every scripted answer, so a conversation that stopped early lowers the grade rate. */
export function summarizeProbe(grades: readonly ProbeGrade[], conversations: number): ProbeSummary {
	const answers = probeAnswers.length * conversations;
	const valid = grades.filter((grade) => grade.ok);
	const agreed = valid.filter((grade) => grade.result === grade.expected).length;
	return { answers, graded: valid.length, agreed, retried: grades.filter((grade) => grade.attempts > 1).length,
		gradeRate: answers ? valid.length / answers : 0, agreement: valid.length ? agreed / valid.length : 0 };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, runs: { type: 'string', default: '3' } } });
	const runs = Number(values.runs);
	if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs must be a whole number from 1 to 10.');
	console.log(`Paid probe: ${runs} conversation(s), at most ${runs * (probeAnswers.length + 3)} tutor turns and ${runs * probeAnswers.length * 2} grader calls.`);
	if (!values.live) {
		console.log('This calls the real tutor model. Add --live to run it.');
		process.exit(2);
	}
	delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
	const { modelConfig } = await import('../../src/inference/index.ts');
	const { resolveChatModel } = await import('../../src/inference/operator.ts');
	const { operatorApiModel } = await import('../../src/server/durable/provider.ts');
	const { openAICompletionsApi } = await import('@earendil-works/pi-ai/api/openai-completions.lazy');
	const { normalizeContext } = await import('@earendil-works/pi-ai/utils/transcript');
	const operator = resolveChatModel(process.env);
	if (!operator) throw new Error('No model credential: set AI_GATEWAY_API_KEY (with VERCEL=1) or the JON_LOCAL_* settings.');
	const config = modelConfig(operator);
	const model = operatorApiModel(config);
	console.log(`Model (tutor and grader): ${config.modelId}`);
	const complete: Complete = async (prompt) => {
		const reply = await openAICompletionsApi().streamSimple(model,
			normalizeContext({ messages: [{ role: 'user', content: prompt, timestamp: Date.now() }] }),
			{ apiKey: config.apiKey, maxTokens: model.maxTokens, signal: AbortSignal.timeout(60_000) }).result();
		if (reply.stopReason === 'error' || reply.stopReason === 'aborted') throw new Error(`Grader call failed: ${reply.errorMessage ?? reply.stopReason}`);
		return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
	};
	const results: ScenarioResult[] = await runEval({ scenarios: [probeScenario()], runs, resolveModel: async () => config,
		onResult: (entry) => console.log(`run ${entry.run}: ${entry.turns.length} turn(s), ${entry.checks.filter((c) => c.status === 'fail').length} failed reply check(s)`) });
	const grades = (await Promise.all(results.map((result) => gradeConversation(complete, result)))).flat();
	for (const grade of grades.filter((g) => !g.ok || g.result !== g.expected)) {
		console.log(`run ${grade.run} answer ${grade.answer}: expected ${grade.expected}, got ${grade.ok ? grade.result : `invalid (${grade.problems?.join(' ')})`}`);
	}
	const summary = summarizeProbe(grades, results.length);
	console.log(`\nAnswers ${summary.answers}, graded ${summary.graded} (${Math.round(summary.gradeRate * 100)}%), agreed ${summary.agreed} (${Math.round(summary.agreement * 100)}% of graded), retried ${summary.retried}`);
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/skill-map-probe-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: config.modelId, runs, summary, grades, results }, null, 2));
	console.log(`Transcripts and grades: ${file}`);
}

if (process.argv[1]?.endsWith('evals/tutor/skill-map-probe.ts')) await main();
