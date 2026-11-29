// Paid probe for #290 slice 2: does the live tutor call record_check after each answer it
// judges, and does its judgment agree with a scripted learner whose answers have a known result?
// The tool exists only in this probe. The app's tutor never sees it.
//
//   VERCEL=1 AI_GATEWAY_API_KEY=... node evals/tutor/skill-map-probe.ts --live [--runs 3]
//
// Ask Jon before a paid run. Writes results to .cache/tutor-eval/skill-map-probe-<time>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { defineExtension, defineTool, type Extension } from '@earendil-works/pi-durable';
import { drawMap, recordCheck, recordCheckParameters, type Check, type SkillMap } from '../../src/learning/skill-map.ts';
import { formatQuestionnaireAnswers } from '../../src/questionnaire.ts';
import { cardOf } from './checks.ts';
import { runEval, type ScenarioResult } from './run.ts';
import type { Scenario } from './scenarios.ts';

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

const probeInstructions = (skillMap: SkillMap) => `Skill map probe. This lesson already has a skill map, drawn by code:
${skillMap.rooms.map((room) => `- ${room.id}: ${room.title}. ${room.canDo}`).join('\n')}
Doors: ${skillMap.doors.map((door) => `${door.from} -> ${door.to}`).join(', ')}.
Do not draw or print a skill map. After you judge a learner's answer, call record_check once for the room the answer is about, before you write your reply. Set result to correct, partial or wrong, and set the other fields from what happened. Never mention the tool or its result to the learner.`;

export type ProbeCall = { conversationId: string; turn: number; ok: boolean; result?: Check['result']; roomId?: string; problems?: string[] };

/** The record_check tool for the probe, keeping each call in memory. */
export function probeExtensions(calls: ProbeCall[], turnOf: (conversationId: string) => number, skillMap = probeMap()) {
	const stored = new Map<string, Check[]>();
	return (conversationId: string): Extension[] => [defineExtension({
		name: 'socratink-skill-map-probe',
		sections: [{ key: 'skill-map-probe', render: () => probeInstructions(skillMap) }],
		tools: [defineTool<object>({
			name: 'record_check',
			description: 'Record your judgment of the learner answer you just read, for one room of the skill map. Call once per judged answer, before your reply.',
			parameters: recordCheckParameters as never,
			replay: 'safe',
			async execute(args, api) {
				const turn = turnOf(conversationId);
				const checks = stored.get(conversationId) ?? [];
				const judged = recordCheck(args, { map: skillMap, checks, reveals: [], submissionId: `turn-${turn}`,
					callId: api.callId, turn, at: new Date().toISOString() });
				if (!judged.ok) {
					calls.push({ conversationId, turn, ok: false, problems: judged.problems });
					return { isError: true, output: [{ type: 'text', text: `Not recorded: ${judged.problems.join(' ')} Fix the input and call again.` }] };
				}
				stored.set(conversationId, [...checks, judged.value]);
				calls.push({ conversationId, turn, ok: true, result: judged.value.result, roomId: judged.value.roomId });
				return { output: [{ type: 'text', text: 'Check recorded.' }] };
			},
		})],
	})];
}

/** Learner turn 0 is the opener; turn n answers with probeAnswers[n - 1]. A consent card gets "See it"
 * without using an answer. */
export function probeScenario(onTurn: (turn: number) => void): Scenario {
	return {
		name: 'skill-map-probe',
		summary: 'Scripted answers with known results; measures record_check call rate and agreement.',
		maxTurns: probeAnswers.length + 3,
		next(turns) {
			const card = cardOf(turns.at(-1)?.reply);
			if (card?.kind === 'reveal-consent') {
				onTurn(-1);
				const item = card.items[0];
				return { text: formatQuestionnaireAnswers(card, [{ name: item?.name ?? 'item', values: ['see-it'] }]), autoConsent: true };
			}
			const index = turns.filter((turn) => !turn.autoConsent).length;
			if (index > probeAnswers.length) return null;
			onTurn(index);
			return { text: index === 0 ? opener : probeAnswers[index - 1]!.say, step: String(index) };
		},
		expect: () => [],
	};
}

export type ProbeSummary = { answers: number; called: number; agreed: number; rejected: number; extraCalls: number;
	callRate: number; agreement: number };

/** Call rate: answers with at least one accepted record_check. Agreement: the last accepted call
 * on an answer matches its scripted result, over the answers that got one. */
export function summarizeProbe(calls: readonly ProbeCall[], conversations: readonly string[]): ProbeSummary {
	let called = 0; let agreed = 0; let extraCalls = 0;
	for (const conversationId of conversations) {
		probeAnswers.forEach((answer, index) => {
			const accepted = calls.filter((call) => call.conversationId === conversationId && call.turn === index + 1 && call.ok);
			if (!accepted.length) return;
			called += 1;
			extraCalls += accepted.length - 1;
			if (accepted.at(-1)!.result === answer.result) agreed += 1;
		});
	}
	const answers = probeAnswers.length * conversations.length;
	return { answers, called, agreed, rejected: calls.filter((call) => !call.ok).length, extraCalls,
		callRate: answers ? called / answers : 0, agreement: called ? agreed / called : 0 };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, runs: { type: 'string', default: '3' } } });
	const runs = Number(values.runs);
	if (!Number.isInteger(runs) || runs < 1 || runs > 10) throw new Error('--runs must be a whole number from 1 to 10.');
	console.log(`Paid probe: ${runs} conversation(s), at most ${runs * (probeAnswers.length + 3)} learner turns.`);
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
	console.log(`Model: ${config.modelId}`);
	const calls: ProbeCall[] = [];
	let turn = 0;
	const results: ScenarioResult[] = await runEval({ scenarios: [probeScenario((next) => { turn = next; })], runs,
		resolveModel: async () => config, extensions: probeExtensions(calls, () => turn),
		onResult: (entry) => console.log(`run ${entry.run}: ${entry.turns.length} turn(s), ${entry.checks.filter((c) => c.status === 'fail').length} failed reply check(s)`) });
	const conversations = results.map((result) => `learner:tutor-eval-${result.scenario}-${result.run}`);
	const summary = summarizeProbe(calls, conversations);
	console.log(`\nAnswers ${summary.answers}, recorded ${summary.called} (${Math.round(summary.callRate * 100)}%), agreed ${summary.agreed} (${Math.round(summary.agreement * 100)}% of recorded)`);
	console.log(`Rejected calls ${summary.rejected}, extra calls on one answer ${summary.extraCalls}`);
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/skill-map-probe-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: config.modelId, runs, summary, calls, results }, null, 2));
	console.log(`Transcripts and calls: ${file}`);
}

if (process.argv[1]?.endsWith('evals/tutor/skill-map-probe.ts')) await main();
