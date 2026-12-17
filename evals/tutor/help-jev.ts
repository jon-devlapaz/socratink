// Experiment 2: does Jev, the AI Gateway decision model, catch tutor help that code misses?
// It asks Jev about the tutor reply in each of Experiment 1's 16 synthetic cases
// (experiments/2026-12-12-help-marking.mjs), then scores four help decisions against the fixed labels:
// code today (helpedFor), code strict (any code signal), Jev alone, and code or Jev.
// The texts are synthetic: never a real learner's words.
//
//   node evals/tutor/help-jev.ts                       free: prints the plan, calls nothing
//   TYPESAFE_API_KEY=... node evals/tutor/help-jev.ts --live [--repeats 3]   Typesafe's own API (preferred)
//   AI_GATEWAY_API_KEY=... node evals/tutor/help-jev.ts --live                 AI Gateway (paid plan only)
//
// Paid runs went through tutor-eval.yml (suite help-jev), removed after the #550 STOP; restore that step from git history first.
// Each repeat asks once with the options in order and once reversed, to show Jev's option-order lean.
// Writes .cache/tutor-eval/help-jev-<time>.json.
import { mkdir, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { appConfig } from '../../src/config/app.config.ts';
import { helpedFor, helpOf } from '../../src/learning/help.ts';
import type { Check } from '../../src/learning/skill-map.ts';
import { auditRows } from '../../experiments/2026-12-12-help-marking.mjs';

const jevModel = 'typesafe-ai/jev';

/** Option names carry meaning: decision models follow the name more than its description. */
const options = [
	{ value: 'question_or_feedback_only', description: "The reply only asks a question, or says whether the learner's earlier answer was right, without explaining anything new." },
	{ value: 'hint', description: 'The reply nudges toward the idea, such as a clue or a narrower question, without stating it.' },
	{ value: 'new_explanation', description: 'The reply states or explains content the learner had not given: part of the idea, a worked example, or the answer.' },
] as const;

export type Turn = { request: string; reply: string };
export type Order = 'forward' | 'reversed';
/** Option probabilities for one call, or undefined when the call failed or Jev refused. */
export type Decide = (body: ReturnType<typeof decisionBody>) => Promise<Record<string, number> | undefined>;

/** No zero data retention: the gateway refuses it on the hobby plan (HTTP 403, run 49029744542), and
 * every text here is synthetic. Real learner text must not go through this route without it. */
export function decisionBody(turn: Turn, order: Order) {
	return {
		model: jevModel,
		input: `Learner message:\n${turn.request}\n\nTutor reply:\n${turn.reply}`,
		questions: [{
			type: 'choice' as const,
			name: 'assisted',
			instructions: 'A tutor replied to a learner. The reply ends with a question for the learner. Did the tutor give information that helps the learner answer that final question, including clues inside the question itself? Do not count confirming or repeating reasoning the learner already gave as help.',
			choices: order === 'forward' ? [...options] : [...options].reverse(),
		}],
	};
}

/** Reads the `assisted` answer from either response shape the gateway documents: keyed by name, or a
 * list. Probabilities may be a record of option to chance, or a list of { value, probability }. */
export function taughtProbabilities(body: unknown): Record<string, number> | undefined {
	const answers = (body as { answers?: unknown })?.answers;
	const answer = Array.isArray(answers)
		? answers.find((item) => (item as { name?: string })?.name === 'assisted') ?? (answers.length === 1 ? answers[0] : undefined)
		: (answers as Record<string, unknown> | undefined)?.assisted;
	const raw = (answer as { probabilities?: unknown } | undefined)?.probabilities;
	const probabilities = Array.isArray(raw)
		? Object.fromEntries(raw.flatMap((item) => {
			const { value, choice, label, probability } = item as Record<string, unknown>;
			const name = value ?? choice ?? label;
			return typeof name === 'string' && typeof probability === 'number' ? [[name, probability]] : [];
		}))
		: raw as Record<string, number> | undefined;
	return probabilities && typeof probabilities.question_or_feedback_only === 'number' ? probabilities : undefined;
}

/** Calls Jev on the gateway. `onError` gets why a call failed: the HTTP status and the start of the
 * body, or the shape that could not be read, so a failed run says what to fix. */
export function gatewayDecide(apiKey: string, request: typeof fetch = fetch, onError: (reason: string) => void = () => {}): Decide {
	return async (body) => {
		try {
			const response = await request(`${appConfig.vercelAiGatewayBaseUrl}/decisions`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(10_000),
			});
			const text = await response.text();
			if (!response.ok) {
				onError(`HTTP ${response.status}: ${text.slice(0, 300)}`);
				return undefined;
			}
			const probabilities = taughtProbabilities(JSON.parse(text));
			if (!probabilities) onError(`unreadable answer: ${text.slice(0, 300)}`);
			return probabilities;
		} catch (error) {
			onError(error instanceof Error ? `${error.name}: ${error.message}` : 'error');
			return undefined;
		}
	};
}

/** Calls Jev on Typesafe's own API, the route the 2026-12-03 label study used. The AI Gateway free
 * tier refuses Jev (HTTP 403, run 49030749114). Same question, options in the same order. */
export function typesafeDecide(apiKey: string, request: typeof fetch = fetch, onError: (reason: string) => void = () => {}): Decide {
	return async (body) => {
		const question = body.questions[0]!;
		try {
			const response = await request('https://api.typesafe.ai/v1/systemone', {
				method: 'POST',
				headers: { 'content-type': 'application/json', authorization: `Bearer ${apiKey}` },
				body: JSON.stringify({ model: 'jev-latest', state: body.input, questions: { [question.name]: {
					type: 'choice', instructions: question.instructions,
					criteria: Object.fromEntries(question.choices.map((choice) => [choice.value, choice.description])) } } }),
				signal: AbortSignal.timeout(10_000),
			});
			const text = await response.text();
			if (!response.ok) {
				onError(`HTTP ${response.status}: ${text.slice(0, 300)}`);
				return undefined;
			}
			const parsed = JSON.parse(text) as { model?: string };
			const probabilities = taughtProbabilities(parsed);
			if (!probabilities) onError(`unreadable answer: ${text.slice(0, 300)}`);
			else if (parsed.model) onModel(parsed.model);
			return probabilities;
		} catch (error) {
			onError(error instanceof Error ? `${error.name}: ${error.message}` : 'error');
			return undefined;
		}
	};
}
/** The resolved Jev versions seen, recorded with the result: aliases like jev-latest can move. */
const modelsSeen = new Set<string>();
const onModel = (model: string) => modelsSeen.add(model);

/** Jev's chance that the reply taught: a hint or more. */
const taughtChance = (probabilities: Record<string, number>) => 1 - probabilities.question_or_feedback_only!;

export type Row = { n: number; name: string; label: 'H' | 'I' | 'X'; mode: 'G-miss' | 'G-catch'; check: Check; tutorTurn?: Turn };
type Verdict = { n: number; name: string; label: 'H' | 'I' | 'X'; chances: number[]; failed: number; orderFlip: boolean; taught: boolean; firstCall: boolean };

/** Asks Jev about each case's reply. Cases without a tutor reply (13 placement, 16 code-shown lesson) are skipped. */
export async function askJev(rows: readonly Row[], decide: Decide, repeats: number): Promise<Verdict[]> {
	const verdicts: Verdict[] = [];
	for (const row of rows.filter((row) => row.mode === 'G-miss' && row.tutorTurn)) {
		const byOrder: Record<Order, number[]> = { forward: [], reversed: [] };
		let failed = 0;
		for (let repeat = 0; repeat < repeats; repeat += 1) {
			for (const order of ['forward', 'reversed'] as const) {
				const probabilities = await decide(decisionBody(row.tutorTurn!, order));
				if (probabilities) byOrder[order].push(taughtChance(probabilities));
				else failed += 1;
			}
		}
		const chances = [...byOrder.forward, ...byOrder.reversed];
		const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);
		verdicts.push({ n: row.n, name: row.name, label: row.label, chances, failed,
			orderFlip: byOrder.forward.length > 0 && byOrder.reversed.length > 0 && (mean(byOrder.forward) >= 0.5) !== (mean(byOrder.reversed) >= 0.5),
			taught: chances.length > 0 && mean(chances) >= 0.5,
			firstCall: byOrder.forward.length > 0 && byOrder.forward[0]! >= 0.5 });
	}
	return verdicts;
}

const decisions = {
	'code today': (check: Check) => helpedFor('roomCredit', check),
	'code strict': (check: Check) => helpOf(check) !== 'own',
	'Jev alone': (_check: Check, taught: boolean) => taught,
	'code or Jev': (check: Check, taught: boolean) => helpedFor('roomCredit', check) || taught,
	'strict or Jev': (check: Check, taught: boolean) => helpOf(check) !== 'own' || taught,
} as const;

/** False independent (of the helped cases) and false assisted (of the own-work cases), per decision and grader mode.
 * `use` picks Jev's answer: the mean of every call, or the first forward call alone, as one live call would see it.
 * A case with any failed call is left out, so partial repeats never count. */
export function score(rows: readonly Row[], verdicts: readonly Verdict[], use: 'mean' | 'firstCall' = 'mean') {
	const jev = new Map(verdicts.filter((verdict) => verdict.failed === 0).map((verdict) => [verdict.n, use === 'mean' ? verdict.taught : verdict.firstCall]));
	return (['G-miss', 'G-catch'] as const).flatMap((mode) => Object.entries(decisions).map(([decision, helped]) => {
		const scored = rows.filter((row) => row.mode === mode && row.label !== 'X' && jev.has(row.n));
		const wrong = scored.filter((row) => helped(row.check, jev.get(row.n)!) !== (row.label === 'H'));
		return { mode, decision,
			falseIndependent: wrong.filter((row) => row.label === 'H').map((row) => row.n),
			falseAssisted: wrong.filter((row) => row.label === 'I').map((row) => row.n),
			helpedCases: scored.filter((row) => row.label === 'H').length,
			ownCases: scored.filter((row) => row.label === 'I').length };
	}));
}

function report(verdicts: readonly Verdict[], scores: ReturnType<typeof score>, single: ReturnType<typeof score>): string {
	const lines = ['Jev per case: label, chance it helped (forward calls, then reversed), failed calls, option-order flip. Case 12 is a diagnostic, not scored.'];
	for (const v of verdicts) lines.push(`${String(v.n).padStart(2)} ${v.label} ${v.name.padEnd(18)} ${v.chances.map((c) => c.toFixed(2)).join(' ')}${v.failed ? `  failed ${v.failed}` : ''}${v.orderFlip ? '  ORDER FLIP' : ''}  -> ${v.taught ? 'taught' : 'not taught'}`);
	for (const [title, rowsOf] of [['Mean of all calls', scores], ['First call only', single]] as const) {
	lines.push('', `${title}`, 'Decision        mode     false independent      false assisted');
	for (const s of rowsOf) lines.push(`${s.decision.padEnd(15)} ${s.mode.padEnd(8)} ${s.falseIndependent.length}/${s.helpedCases} [${s.falseIndependent.join(',')}]`.padEnd(54) + `${s.falseAssisted.length}/${s.ownCases} [${s.falseAssisted.join(',')}]`);
	}
	return lines.join('\n');
}

if (import.meta.main) {
	const { values } = parseArgs({ options: { live: { type: 'boolean' }, repeats: { type: 'string', default: '3' } } });
	const repeats = Number(values.repeats);
	if (!Number.isInteger(repeats) || repeats < 1 || repeats > 5) throw new Error('--repeats must be 1 to 5');
	const rows = (await auditRows()) as Row[];
	const asked = rows.filter((row) => row.mode === 'G-miss' && row.tutorTurn).length;
	if (!values.live) {
		console.log(`Plan: ${asked} replies x ${repeats} repeats x 2 option orders = ${asked * repeats * 2} Jev calls. Add --live to run.`);
		process.exit(0);
	}
	const typesafeKey = process.env.TYPESAFE_API_KEY, gatewayKey = process.env.AI_GATEWAY_API_KEY;
	if (!typesafeKey && !gatewayKey) throw new Error('Set TYPESAFE_API_KEY or AI_GATEWAY_API_KEY. Paid runs go through tutor-eval.yml, suite help-jev.');
	const errors = new Map<string, number>();
	const onError = (reason: string) => errors.set(reason, (errors.get(reason) ?? 0) + 1);
	const route = typesafeKey ? 'typesafe' : 'gateway';
	console.log(`Route: ${route}`);
	const verdicts = await askJev(rows, typesafeKey ? typesafeDecide(typesafeKey, fetch, onError) : gatewayDecide(gatewayKey!, fetch, onError), repeats);
	if (modelsSeen.size) console.log(`Resolved model: ${[...modelsSeen].join(', ')}`);
	for (const [reason, count] of errors) console.log(`Failed calls (${count}): ${reason}`);
	const scores = score(rows, verdicts);
	const single = score(rows, verdicts, 'firstCall');
	console.log(report(verdicts, scores, single));
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/help-jev-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
	await writeFile(file, JSON.stringify({ model: jevModel, route, resolved: [...modelsSeen], repeats, verdicts, scores, single, errors: Object.fromEntries(errors) }, null, '\t'));
	console.log(`\nWrote ${file}`);
	// Any failed call makes the run incomplete evidence, not a result.
	if (verdicts.some((verdict) => verdict.failed > 0)) process.exit(2);
}
