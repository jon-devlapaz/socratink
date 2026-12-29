// Paid probe for #290 slice 2: with skill map judging on in the engine (as the app
// always runs it), does a real conversation on a saved map get a stored check per answer, and do
// the grades fit? A scripted learner gives answers whose result it knows; each grade is saved
// beside the tutor question it answered, because the tutor does not always ask what the script
// expects. The tutor runs with the app's prompt and tools.
//
//   VERCEL=1 AI_GATEWAY_API_KEY=... node evals/tutor/skill-map-probe.ts --live [--runs 3]
//
// Ask Jon before a paid run. Writes results to .cache/tutor-eval/skill-map-probe-<time>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { drawMap, type Check, type SkillMap } from '../../src/learning/skill-map.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import type { JudgeRecord } from '../../src/server/durable/contract.ts';
import { createSqliteSkillMapStore, type SkillMapStore } from '../../src/server/skill-map-store.ts';
import { cardOf, textOf } from './checks.ts';
import { runEval, type ScenarioResult } from './run.ts';
import type { Scenario, Turn } from './scenarios.ts';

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
		maxTurns: probeAnswers.length + 6,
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

const conversationOf = (scenario: string, run: number) => `learner:tutor-eval-${scenario}-${run}`;

/** Gives every run its map before the first message: no map is drawn from a chat (Jon, 2026-12-29). */
export async function saveProbeMaps(store: SkillMapStore, runs: number): Promise<void> {
	const drawn = drawMap({ goal: 'Write recursive functions', rooms: [
		{ id: 'base-case', title: 'Base case', canDo: 'Name when a recursion stops' },
		{ id: 'call-stack', title: 'Call stack', canDo: 'Trace the calls a recursion makes' },
		{ id: 'recursive-step', title: 'Recursive step', canDo: 'Shrink a problem toward the base case' },
		{ id: 'write-recursion', title: 'Write a recursion', canDo: 'Write and defend a recursive function', goal: true },
	], doors: [{ from: 'base-case', to: 'recursive-step' }, { from: 'call-stack', to: 'recursive-step' }, { from: 'recursive-step', to: 'write-recursion' }] });
	if (!drawn.ok) throw new Error(drawn.problems.join(' '));
	for (let run = 1; run <= runs; run += 1) await store.saveMap(conversationOf('skill-map-probe', run), drawn.value);
}

/** What the learner read: the reply text, and a card's prompt and choices. */
function questionOf(reply: Turn['reply']): string {
	const item = cardOf(reply)?.items[0];
	return [textOf(reply), ...(item ? [item.prompt, ...item.choices.map((choice) => `- ${choice.label}`)] : [])].join('\n');
}

type ProbeGrade = { run: number; answer: number; expected: Check['result']; question: string; graded: boolean;
	result?: Check['result']; roomId?: string; misconception?: string;
	/** What judging logged for this turn, such as grade: skipped or failed, or error. */
	judged?: JudgeRecord['judged'] };
export type ProbeConversation = { run: number; map?: SkillMap; grades: ProbeGrade[] };

/** The map and checks the engine stored for one conversation, each check beside its answer. A
 * check's turn is its submission's place in the conversation, which is the turn's place here. */
export async function readConversation(store: SkillMapStore, result: ScenarioResult, logged: readonly JudgeRecord[] = []): Promise<ProbeConversation> {
	const conversationId = conversationOf(result.scenario, result.run);
	const map = await store.latestMap(conversationId, ['learner']);
	const checks = await store.checks(conversationId, ['learner']);
	const grades = result.turns.flatMap((turn, position): ProbeGrade[] => {
		const answer = Number(turn.step);
		if (!(answer >= 1)) return [];
		const check = checks.findLast((entry) => entry.turn === position);
		const judged = logged.findLast((record) => record.conversationId === conversationId && record.turn === position)?.judged;
		return [{ run: result.run, answer, expected: probeAnswers[answer - 1]!.result, question: questionOf(result.turns[position - 1]?.reply),
			graded: !!check, ...(judged ? { judged } : {}), ...(check ? { result: check.result, roomId: check.roomId, ...(check.misconception ? { misconception: check.misconception } : {}) } : {}) }];
	});
	return { run: result.run, ...(map ? { map } : {}), grades };
}

export type ProbeSummary = { answers: number; maps: number; graded: number; agreed: number; gradeRate: number; agreement: number };

/** Grade rate: scripted answers with a stored check. Agreement: checks that match the script. A
 * conversation that stopped early still counts all its answers, which lowers the grade rate. */
export function summarizeProbe(conversations: readonly ProbeConversation[]): ProbeSummary {
	const answers = probeAnswers.length * conversations.length;
	const graded = conversations.flatMap((conversation) => conversation.grades).filter((grade) => grade.graded);
	const agreed = graded.filter((grade) => grade.result === grade.expected).length;
	return { answers, maps: conversations.filter((conversation) => conversation.map).length, graded: graded.length, agreed,
		gradeRate: answers ? graded.length / answers : 0, agreement: graded.length ? agreed / graded.length : 0 };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, runs: { type: 'string', default: '3' } } });
	const runs = Number(values.runs);
	if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs must be a whole number from 1 to 10.');
	const turns = runs * (probeAnswers.length + 6);
	console.log(`Paid probe: ${runs} conversation(s), at most ${turns} tutor turns and about ${turns} small grade calls.`);
	if (!values.live) {
		console.log('This calls the real tutor model. Add --live to run it.');
		process.exit(2);
	}
	delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
	const { modelConfig } = await import('../../src/inference/index.ts');
	const { resolveChatModel } = await import('../../src/inference/operator.ts');
	const operator = resolveChatModel(process.env);
	if (!operator) throw new Error('No model credential: set AI_GATEWAY_API_KEY (with VERCEL=1) or the JON_LOCAL_* settings.');
	const config = modelConfig(operator);
	console.log(`Model (tutor and grader): ${config.modelId}`);
	const store = createSqliteSkillMapStore(':memory:');
	try {
		await saveProbeMaps(store, runs);
		const logged: JudgeRecord[] = [];
		const results: ScenarioResult[] = await runEval({ scenarios: [probeScenario()], runs, resolveModel: async () => config, skillMap: store,
			logJudged: (record) => logged.push(record),
			onResult: (entry) => console.log(`run ${entry.run}: ${entry.turns.length} turn(s), ${entry.checks.filter((c) => c.status === 'fail').length} failed reply check(s)`) });
		const conversations = await Promise.all(results.map((result) => readConversation(store, result, logged)));
		for (const conversation of conversations) {
			console.log(`\nrun ${conversation.run} map: ${conversation.map ? conversation.map.rooms.map((room) => room.id).join(', ') : 'none'}`);
			for (const grade of conversation.grades) {
				console.log(`  answer ${grade.answer}: expected ${grade.expected}, got ${grade.graded ? `${grade.result} on ${grade.roomId}` : `no check (${JSON.stringify(grade.judged ?? 'nothing logged')})`}`);
			}
		}
		const summary = summarizeProbe(conversations);
		console.log(`\nMaps ${summary.maps}/${conversations.length}. Answers ${summary.answers}, graded ${summary.graded} (${Math.round(summary.gradeRate * 100)}%), agreed ${summary.agreed} (${Math.round(summary.agreement * 100)}% of graded)`);
		await mkdir('.cache/tutor-eval', { recursive: true });
		const file = `.cache/tutor-eval/skill-map-probe-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
		await writeFile(file, JSON.stringify({ model: config.modelId, runs, summary, conversations, results }, null, 2));
		console.log(`Transcripts, maps and grades: ${file}`);
	} finally { await store.close(); }
}

if (process.argv[1]?.endsWith('evals/tutor/skill-map-probe.ts')) await main();
