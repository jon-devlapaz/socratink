// Tutor behaviour eval against the real tutor model. This calls a paid model, so it
// refuses to run without --live. Learner text is synthetic; nothing is sent to Modem.
//
//   VERCEL=1 AI_GATEWAY_API_KEY=... pnpm eval:tutor --live [--runs 3] [--only name,name|guards]
//
// `--only guards` runs the guard pack: the scenarios tagged `guard` in scenarios.ts.
// `--list --guards` lists only those.
//
// Without VERCEL=1 it uses the JON_LOCAL_* model, as `pnpm dev` does. Writes the full
// transcripts and results to .cache/tutor-eval/<time>.json and exits 1 on any failed check.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel, resolveRoleModel } from '../../src/inference/operator.ts';
import { callLedger, probeBound } from './spend.ts';
import { scenarios as allScenarios } from './scenarios.ts';
import { runEval, summarize, transcriptLines } from './run.ts';
import { gatewayCredentialProblem, modelRouteProblem } from './credential.ts';
import { passAllRuns, runCounts, scenarioRuns } from './ci.ts';
import { provenance } from './provenance.ts';
import { learnerModel } from './learner-model.ts';
import type { ModelRole } from '../../src/server/durable/contract.ts';

const { values } = parseArgs({ options: {
	live: { type: 'boolean', default: false },
	runs: { type: 'string', default: '1' },
	only: { type: 'string' },
	list: { type: 'boolean', default: false },
	guards: { type: 'boolean', default: false },
	out: { type: 'string', default: '.cache/tutor-eval' },
	'max-dollars': { type: 'string' },
} });

const guardPack = values.guards || values.only?.trim().toLowerCase() === 'guards';
const only = guardPack ? allScenarios.filter((s) => s.guard).map((s) => s.name)
	: values.only?.split(',').map((name) => name.trim()).filter(Boolean);
const scenarios = only ? allScenarios.filter((s) => only.includes(s.name)) : allScenarios;
const runs = Number.parseInt(values.runs ?? '1', 10);
const limit = values['max-dollars'] === undefined ? Infinity : Number(values['max-dollars']);
if (!(limit > 0)) {
	console.error('--max-dollars must be above 0.');
	process.exit(2);
}
if (only && scenarios.length !== only.length) {
	console.error(`Unknown scenario. Known: ${allScenarios.map((s) => s.name).join(', ')}`);
	process.exit(2);
}
if (!Number.isInteger(runs) || runs < 1 || runs > 20) {
	console.error('--runs must be a whole number from 1 to 20.');
	process.exit(2);
}
if (values.list || !values.live) {
	for (const s of scenarios) console.log(`${s.name}${s.issue ? ` (#${s.issue})` : ''}: ${s.summary}`);
	if (!values.live) console.log('\nThis eval calls the real tutor model. Add --live to run it.');
	process.exit(values.list ? 0 : 2);
}

// Synthetic eval conversations must not create Modem feedback.
delete process.env.VITE_MODEM_FEEDBACK_TOKEN;
const operator = resolveChatModel(process.env);
if (!operator) {
	console.error('No model credential: set AI_GATEWAY_API_KEY (with VERCEL=1) or the JON_LOCAL_* settings.');
	process.exit(2);
}
const problem = process.env.VERCEL === '1' ? gatewayCredentialProblem(process.env, 10) : undefined;
if (problem) {
	console.error(problem);
	process.exit(2);
}
const config = modelConfig(operator);
console.log(`Model: ${config.modelId} at ${config.baseUrl}${config.fallbackModelIds?.length ? ` (fallback ${config.fallbackModelIds.join(', ')})` : ''}`);
// The grader and the map drafter keep a model of their own when one is set, so a tutor comparison changes the tutor alone.
const roleConfig = (role: ModelRole) => {
	const own = resolveRoleModel(process.env, role);
	if (own && !own.model) throw new Error(`The ${role}'s model has no key.`);
	return own?.model ? modelConfig(own.model) : config;
};
const roles = { grader: roleConfig('grader'), drafter: roleConfig('drafter') };
console.log(`Grader: ${roles.grader.modelId} (${roles.grader.reasoningEffort ?? 'no effort set'}). Map drafter: ${roles.drafter.modelId} (${roles.drafter.reasoningEffort ?? 'no effort set'}).`);
const learner = learnerModel(process.env);
if (learner.problem) {
	console.error(learner.problem);
	process.exit(2);
}
if (learner.config) console.log(`Learner: ${learner.config.modelId} at ${learner.config.baseUrl}`);
// With a limit, no request leaves unless the most it can cost still fits (spend.ts). No new conversation starts once three quarters
// is spent, so the last one is seldom cut off. The two probes below are counted at their most, before they are sent.
const ledger = limit === Infinity ? undefined : callLedger(limit);
for (const probed of [config, learner.config]) if (ledger && probed) ledger.hold(probed.modelId, probeBound(probed.modelId));
const routeProblem = await modelRouteProblem(config) ?? (learner.config ? await modelRouteProblem(learner.config) : undefined);
if (routeProblem) {
	console.error(`${routeProblem}\nNo conversation ran.`);
	process.exit(2);
}
console.log(`Scenarios: ${scenarios.length} x ${runs} run(s)\n`);

const started = new Date();
if (ledger) {
	for (const probed of [config, learner.config]) if (probed) ledger.ended(probed.modelId, { input: 0, output: 0 }, 'broken');
	globalThis.fetch = ledger.gate(globalThis.fetch);
}
const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, reasoning: 0 };
const results = await runEval({ scenarios, runs, resolveModel: async (_id, _selection, role) => role && role !== 'room' ? roles[role] : config, learnerModel: learner.config,
	onCall: ledger?.ended, stopWhen: () => ledger !== undefined && (ledger.refused() || ledger.spent() >= limit * 0.75), onTokens: (turn) => {
	for (const key of Object.keys(tokens) as (keyof typeof tokens)[]) tokens[key] += turn[key];
}, onResult: (entry) => {
	const failed = entry.checks.filter((c) => c.status === 'fail');
	const skippedCount = entry.checks.filter((c) => c.status === 'skip').length;
	console.log(`${failed.length ? 'FAIL' : 'PASS'} ${entry.scenario} run ${entry.run}: ${entry.turns.length} turn(s)${skippedCount ? `, ${skippedCount} skipped` : ''}`);
	for (const c of failed) console.log(`  - ${c.check}${c.turn === undefined ? '' : ` (turn ${c.turn + 1})`}: ${c.detail ?? ''}`);
	// The chat itself, so a reader of the run log needs no artifact. GitHub folds each one under its own line.
	const folds = process.env.GITHUB_ACTIONS === 'true';
	console.log(folds ? `::group::Transcript: ${entry.scenario} run ${entry.run}` : `  Transcript: ${entry.scenario} run ${entry.run}`);
	for (const line of transcriptLines(entry)) console.log(line);
	if (folds) console.log('::endgroup::');
}, onStop: (reason) => console.error(`\nStopped early: ${reason}`) });

const summary = summarize(results);
console.log('\nCheck                      pass  fail  skip');
for (const [check, counts] of Object.entries(summary)) {
	console.log(`${check.padEnd(26)} ${String(counts.pass).padStart(4)}  ${String(counts.fail).padStart(4)}  ${String(counts.skip).padStart(4)}`);
}
console.log('\nRuns (a check is clean in a run when it never failed there)');
for (const [check, counts] of Object.entries(runCounts(results))) {
	console.log(`${check.padEnd(26)} ${String(counts.pass).padStart(4)}  ${String(counts.fail).padStart(4)}  ${String(counts.skip).padStart(4)}`);
}
const byScenario = scenarioRuns(results);
const { scenarios: scenarioCount, allClean } = passAllRuns(byScenario);
console.log(`\nScenarios (clean runs / runs). pass^k: ${allClean} of ${scenarioCount} clean on every run`);
for (const [name, { clean, runs: total }] of Object.entries(byScenario)) console.log(`${name.padEnd(32)} ${clean} / ${total}`);
await mkdir(values.out, { recursive: true });
const file = `${values.out}/${started.toISOString().replace(/[:.]/g, '-')}.json`;
await writeFile(file, JSON.stringify({ model: config.modelId, learnerModel: learner.config?.modelId ?? config.modelId, fallbackModelIds: config.fallbackModelIds ?? [], ...provenance(), startedAt: started.toISOString(),
	runs, tokens, spent: ledger?.spent() ?? 0, summary, results }, null, 2));
// Tutor turns only: the model learner and skill map grader calls are not counted.
console.log(`Tutor tokens: ${tokens.input} in (${tokens.cacheRead} cached), ${tokens.output} out (${tokens.reasoning} reasoning)`);
if (ledger) console.log(`All calls: about $${ledger.spent().toFixed(2)} of $${limit}${ledger.refused() ? '. THE LIMIT STOPPED A CALL' : ''}.`);
console.log(`\nTranscripts and results: ${file}`);
console.log('A pass shows the rule held in these synthetic runs only. It does not establish learning effectiveness.');
process.exit(Object.values(summary).some((counts) => counts.fail > 0) ? 1 : 0);
