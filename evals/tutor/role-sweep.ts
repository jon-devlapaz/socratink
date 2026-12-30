// Tries many model and effort setups for each of the app's model jobs in one paid run, so one approval covers a whole grid.
// The jobs do not feed each other here: the gold conversations are frozen, so a grader, a separate help check and the map
// drafter are each scored alone, and a tutor is run with the grader, the drafter and the learner held fixed.
// Every grader and help check pair is then worked out from the saved answers, with no further calls.
//
//   node evals/tutor/role-sweep.ts --live --roles grader,drafter --setups all --runs 1 --max-dollars 100
//
// A tutor setup may also be a whole one, tutor/grader/drafter, such as claude-opus-5-6@low/claude-sonnet-5-5@low/claude-opus-5-6@low.
//
// Only the tutor-eval workflow runs this with --live. Money is held before each call starts and settled from the reply's tokens
// (spend.ts), so no call starts past the limit. A tutor setup runs in its own process, which holds a share of the limit and keeps
// to it in the same way. Everything needed to read the result goes to the log, because the result file can't be downloaded from
// the cloud.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, rename, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel, type ChatModelEnvironment } from '../../src/inference/operator.ts';
import { fenced, parseGrade, type Complete } from '../../src/learning/skill-map-grader.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { converseWith } from '../../src/server/skill-map-judge.ts';
import { scenarioRuns } from './ci.ts';
import { modelRouteProblem } from './credential.ts';
import { checkPlacements, loadPlacementChats, placementChatsOf } from './draft-placements.ts';
import { chanceFrom, counted, gradeByKey, helpCases, parseJev, rankingLines, repeats, type JevSetup, type Scores } from './jev.ts';
import type { Ask } from './key-idea-jev.ts';
import { newGoals, oldGoals, runMarkers } from './marker-rule.ts';
import { goals as threeGoals, runThree } from './three-markers.ts';
import { againstLine, creditLine, drafterGroups, helpItems, losesRightGrade, pairItems, practised, score, type Groups, type HelpAnswers, type Items } from './role-score.ts';
import type { ScenarioResult } from './run.ts';
import { scenarios as allScenarios } from './scenarios.ts';
import { gradeGold, loadGold, unseenDirectory, type GoldConversation } from './skill-map-gold.ts';
import { pageChats } from './page-chats.ts';
import { pageVersions, runPages } from './page-tutor.ts';
import { shortChats } from './short-chats.ts';
import { runShort, versions } from './short-tutor.ts';
import { budget, callLedger, LimitReached, paying, prices, probeBound } from './spend.ts';

const efforts = ['low', 'medium', 'high'];
const roles = ['grader', 'help', 'drafter', 'tutor'] as const;
type Role = typeof roles[number];
type Job = { model: string; effort: string };
/** `grader` and `drafter` are set only for a whole setup, which only the tutor job runs. `jev` is set for Jev (jev.ts), which only the help job runs. */
type Setup = Job & { name: string; grader?: Job; drafter?: Job; jev?: JevSetup };
/** The most one run may be given, so no single approval can spend the whole plan. */
export const mostDollars = 120;
const live: Job = { model: 'claude-sonnet-5-5', effort: 'low' };
/** What a tutor is tried on: the guards, first questions, hints, stuck learners, and whole rooms, where its answers are graded too. */
const pack = ['first-turn-diagnostic', 'i-dont-know-is-marked', 'hint-is-marked', 'hint-leaves-reasoning', 'tutorbench-binary-25', 'tutorbench-limit-table',
	'tutorbench-carrier-cross', 'tutorbench-pooled-proportion', 'tutorbench-titration-stuck', 'tutorbench-page-margins', 'room-script-right-recursion',
	'room-script-wrong-recursion', 'room-script-help-recursion', 'room-script-right-language-models', 'room-script-wrong-language-models',
	'room-script-help-language-models', 'room-repair-half-language-models', 'room-repair-wrong-recursion', 'room-repair-slip-base-rates',
	'due-check-right-base-rates', 'due-check-wrong-base-rates', 'later-check-hint-first-base-rates'];

type FixedRun = (sides: { runs: number; sonnet: ModelConfig; opus: ModelConfig; ledger: ReturnType<typeof callLedger>; print: (line: string) => void }) => Promise<readonly object[]>;
/** Tests on fixed chats of their own, named in place of scenarios: a short prompt beside today's tutor on both models (short-tutor.ts), and the same
 * two tutors in rooms from the learner's own page (page-tutor.ts). And markers of answers to a page goal (marker-rule.ts, three-markers.ts), one of them Jev:
 * the workflow hands out Jev's key only to the help job with a Jev setup, so those tests are named that way. */
const fixedTests: Record<string, { replies: string; run: FixedRun; roles?: string; setups?: string; runs?: number; most?: number }> = {
	'short-tutor': { replies: `${shortChats.length} chats x ${versions.length} versions`, run: (sides) => runShort({ chats: shortChats, ...sides }) },
	'page-tutor': { replies: `${pageChats.length} chats x ${pageVersions.length} versions`, run: (sides) => runPages({ chats: pageChats, ...sides }) },
	'marker-rule': { replies: `${newGoals.length} new goals and their answers x 3 markers, and ${oldGoals.length} old ones for Jev`, roles: 'help', setups: 'claude-sonnet-5-5@low,jev-1.16.0@plain:50', run: (sides) => runMarkers(sides) },
	'three-markers': { replies: `${threeGoals.length} goals and their messages x 4 markers`, roles: 'help', setups: 'claude-sonnet-5-5@low,claude-opus-5-6@low,jev-1.16.0@plain:50', runs: 3, most: 15, run: (sides) => runThree(sides) },
};
/** Refuses a fixed test whose plan sets its runs or its limit, when it is asked for with others. */
export function matchPlan(only: string, runs: number, limit: number): void {
	const plan = Object.hasOwn(fixedTests, only.trim()) ? fixedTests[only.trim()]! : undefined;
	if ((plan?.runs && runs !== plan.runs) || (plan?.most && !(limit <= plan.most))) throw new Error(`${only.trim()} runs with --runs ${plan.runs} and --max-dollars of at most ${plan.most}.`);
}

/** The tutor job's scenarios: `pack` (the guards and the list above), `guards`, or names. */
export function parseScenarios(text: string): string[] {
	if (Object.hasOwn(fixedTests, text.trim())) return [text.trim()];
	const guards = allScenarios.filter((scenario) => scenario.guard).map(({ name }) => name);
	const names = text.trim() === 'pack' ? [...new Set([...guards, ...pack])] : text.trim() === 'guards' ? guards : text.split(',').map((name) => name.trim()).filter(Boolean);
	const unknown = names.filter((name) => !allScenarios.some((scenario) => scenario.name === name));
	if (new Set(names).size !== names.length) throw new Error('A tutor scenario is named twice.');
	if (!names.length || unknown.length) throw new Error(`Name the tutor's scenarios: pack, guards, or names from pnpm eval:tutor --list. Unknown: ${unknown.join(', ') || 'none named'}.`);
	return names;
}

/** `all` (every Claude and GPT setup, not Jev), or a comma-separated list of model@effort, or of Jev's version@design:cut. The live setup, Sonnet 5.5 at low, always runs, as the base. */
export function parseSetups(text: string): Setup[] {
	const names = text.trim() === 'all' ? Object.keys(prices).flatMap((model) => efforts.map((effort) => `${model}@${effort}`))
		: text.split(',').map((name) => name.trim()).filter(Boolean);
	return [...new Set(['claude-sonnet-5-5@low', ...names])].map((name): Setup => {
		const jev = parseJev(name);
		if (jev) return { name, model: jev.version, effort: '', jev };
		const jobs = name.split('/').map((job) => {
			const [model = '', effort = '', ...rest] = job.split('@');
			if (!prices[model] || !efforts.includes(effort) || rest.length) throw new Error(`Unknown setup ${name}. Use model@effort with ${Object.keys(prices).join(', ')} and ${efforts.join(', ')}.`);
			return { model, effort };
		});
		if (jobs.length !== 1 && jobs.length !== 3) throw new Error(`Unknown setup ${name}. A whole setup is tutor/grader/drafter.`);
		return { name, ...jobs[0]!, ...(jobs.length === 3 ? { grader: jobs[1], drafter: jobs[2] } : {}) };
	});
}

export function parseRoles(text: string): Role[] {
	const named = text.split(',').map((name) => name.trim()).filter(Boolean);
	const known = roles.filter((role) => named.includes(role));
	if (!named.length || known.length !== new Set(named).size) throw new Error(`Name the roles from: ${roles.join(', ')}.`);
	return known;
}

/** Refuses a setup that none of the named jobs can run, or that some can't. Jev runs the help job, and the others pass it by. */
export function matchJobs(wanted: readonly Role[], setups: readonly Setup[]): void {
	if (setups.some((setup) => setup.grader) && wanted.some((role) => role !== 'tutor')) throw new Error('A whole setup runs with --roles tutor only.');
	if (setups.some((setup) => setup.jev) && !wanted.includes('help')) throw new Error('A Jev setup needs --roles help.');
}

/** At most `size` calls at once. A call the provider fails is tried up to three more times, with a longer wait each time. */
export function pooled(complete: Complete, size: number, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))): Complete {
	let running = 0;
	const queue: (() => void)[] = [];
	return async (prompt) => {
		if (running >= size) await new Promise<void>((go) => queue.push(go));
		else running += 1;
		try {
			for (let attempt = 1; ; attempt += 1) {
				try { return await complete(prompt); } catch (error) {
					if (attempt === 4 || error instanceof LimitReached) throw error;
					await wait(attempt * 10_000);
				}
			}
		} finally {
			const next = queue.shift();
			if (next) next(); else running -= 1;
		}
	};
}

/** The help question on its own: the grader's own definition (skill-map-grader.ts `aided`), and nothing else to judge. It sees
 * what the tutor said and not the answer, because help is about what came before the answer. */
export function helpPrompt(tutorMessage: string): string {
	return `You check one message from a tutoring app. Reply with one JSON object and nothing else: {"aided": true} or {"aided": false}.

Tutor's message:
"""
${fenced(tutorMessage)}
"""

The tutor's message often opens with feedback on the learner's previous answer, then asks a new question.
aided is true if the message gave a hint, a worked example or the answer for the new question, or explained or corrected an idea the new question asks about. Feedback that only confirms or restates what the learner already got right is not help.`;
}

/** The tutor's words before each graded answer, exactly as the app hands them to the grader, by item id. A turn the app never sends has none. */
export async function helpQuestions(conversations: readonly GoldConversation[]): Promise<Record<string, string>> {
	const found: Record<string, string> = {};
	for (const conversation of conversations) {
		const asked: { question: string; answer: string }[] = [];
		await gradeGold(async (prompt) => {
			const [, question = '', , answer = ''] = prompt.split('\n"""\n').flatMap((part) => part.split('\n"""'));
			asked.push({ question, answer });
			// A stored grade, whatever it says: after a skipped answer the app waits for the missing grade.
			const room = /must be "([^"]+)"/u.exec(prompt)?.[1] ?? /^- ([a-z0-9-]+): /mu.exec(prompt)?.[1];
			return JSON.stringify({ roomId: room, kind: 'explain', unprompted: false, aided: false, result: 'correct', helpRoomId: room, ...(prompt.includes('- reasoned:') ? { reasoned: true } : {}) });
		}, [conversation], 1);
		let ordinal = 0;
		for (const turn of conversation.turns) {
			if (turn.role !== 'learner') continue;
			ordinal += 1;
			if (asked[0]?.answer !== fenced(turn.text)) continue;
			found[`${conversation.id}#${ordinal}`] = asked.shift()!.question;
		}
		if (asked.length) throw new Error(`${conversation.id}: a grader prompt matched no learner turn.`);
	}
	return found;
}

const configFor = (setup: Job, environment: ChatModelEnvironment): ModelConfig => {
	const model = resolveChatModel({ ...environment, SOCRATINK_TUTOR_MODEL: setup.model, SOCRATINK_TUTOR_EFFORT: setup.effort });
	if (!model) throw new Error(`No key for ${setup.model}.`);
	return modelConfig(model);
};

/** No key this process holds may reach the log or the saved file, whatever a provider puts in an error. */
export function scrub(text: string, environment: Record<string, string | undefined> = process.env): string {
	return ['ANTHROPIC_API_KEY', 'JON_LOCAL_API_KEY', 'AI_GATEWAY_API_KEY', 'TYPESAFE_API_KEY'].reduce((clean, name) => {
		const key = environment[name]?.trim();
		return key ? clean.split(key).join('[redacted]') : clean;
	}, text);
}

type TutorRun = { spent: number; results: Pick<ScenarioResult, 'scenario' | 'run' | 'turns' | 'checks'>[] };

/** Whether the app could not grade a turn: the call broke, or the grader's reply was no use twice. */
function ungraded(judged: string | undefined): boolean {
	if (!judged) return false;
	const { error, grade } = JSON.parse(judged) as { error?: unknown; grade?: unknown };
	return error === true || grade === 'failed';
}

/** The one line a tutor setup is read by. It is ranked only when every scenario has every run once, and none broke for a reason
 * that is not the tutor's: a scenario that threw, a provider that failed, or a grade that never came back. */
export function tutorLine(name: string, { results }: TutorRun, scenarios: readonly string[], runs: number): string {
	const counted = scenarioRuns(results);
	const wanted = scenarios.flatMap((scenario) => Array.from({ length: runs }, (_, index) => `${scenario} ${index + 1}`));
	const got = results.map(({ scenario, run }) => `${scenario} ${run}`);
	const broken = results.filter(({ checks, turns }) => checks.some(({ check, status }) => check === 'scenario-ran' && status === 'fail')
		|| turns.some(({ error, judged, outcome }) => outcome === 'timeout' || /provider status|request errors/u.test(error ?? '') || ungraded(judged)));
	const whole = got.length === wanted.length && wanted.every((each) => got.includes(each)) && !broken.length;
	const entries = scenarios.map((scenario) => [scenario, counted[scenario] ?? { clean: 0, runs: 0, skipped: 0 }] as const);
	const sum = (key: 'clean' | 'runs' | 'skipped') => entries.reduce((total, [, entry]) => total + entry[key], 0);
	return `${name.padEnd(28)} clean ${sum('clean')}/${sum('runs')}, ${sum('skipped')} with a skipped check`
		+ `${whole ? '' : ` | INCOMPLETE, do not rank: ${wanted.filter((each) => !got.includes(each)).length} conversation(s) missing, ${broken.length} broken`}`
		+ ` | ${entries.map(([scenario, entry]) => `${scenario} ${entry.clean}/${entry.runs}`).join(', ')}`;
}

/** Runs the tutor's scenarios for one setup in its own process and its own new folder. The grader and the drafter are the live
 * ones unless the setup names them. */
async function runTutor(setup: Setup, scenarios: readonly string[], runs: number, limit: number): Promise<{ run?: TutorRun; log: string }> {
	await mkdir('.cache/role-sweep', { recursive: true });
	const directory = await mkdtemp('.cache/role-sweep/tutor-');
	const grader = setup.grader ?? live;
	const drafter = setup.drafter ?? live;
	const child = spawn(process.execPath, ['evals/tutor/cli.ts', '--live', '--only', scenarios.join(','), '--runs', String(runs), '--out', directory, '--max-dollars', String(limit)], { stdio: ['ignore', 'pipe', 'pipe'],
		env: { ...process.env, TYPESAFE_API_KEY: '', SOCRATINK_TUTOR_MODEL: setup.model, SOCRATINK_TUTOR_EFFORT: setup.effort, SOCRATINK_GRADER_MODEL: grader.model, SOCRATINK_GRADER_EFFORT: grader.effort,
			SOCRATINK_DRAFTER_MODEL: drafter.model, SOCRATINK_DRAFTER_EFFORT: drafter.effort, SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5' } });
	let log = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { log += chunk.toString(); });
	const code = await new Promise<number | null>((done) => child.on('close', done));
	const file = (await readdir(directory)).find((name) => name.endsWith('.json'));
	// Exit 1 only says that a check failed. Any other code, or no file, is a run that broke.
	if (!file || (code !== 0 && code !== 1)) return { log: `${log}\nThe run broke (exit ${code}).` };
	return { log, run: JSON.parse(await readFile(`${directory}/${file}`, 'utf8')) as TutorRun };
}

/** A test on fixed chats, not a sweep. */
async function runFixed({ replies, run, roles: ownRoles = 'tutor', setups: ownSetups = 'claude-sonnet-5-5@low,claude-opus-5-6@low' }: typeof fixedTests[string], wanted: readonly Role[], setups: readonly Setup[], runs: number, limit: number, paid: boolean) {
	if (wanted.join() !== ownRoles || setups.map(({ name }) => name).join() !== ownSetups) throw new Error(`This test on fixed chats runs with --roles ${ownRoles} --setups ${ownSetups}.`);
	if (!Number.isInteger(runs) || runs < 1 || runs > 5 || !(limit > 0 && limit <= mostDollars)) throw new Error(`Give 1 to 5 runs and a limit of at most $${mostDollars}.`);
	console.log(`Paid test: ${replies} x ${runs} run(s), at most $${limit}.`);
	if (!paid) {
		console.log('This calls real models. Add --live to run it.');
		process.exit(2);
	}
	const [sonnet, opus = sonnet] = setups.filter(({ jev }) => !jev).map((setup) => configFor(setup, process.env)) as [ModelConfig, ModelConfig?];
	const ledger = callLedger(limit);
	const send = globalThis.fetch;
	const gated = ledger.gate(send);
	// The model on this machine that plays the earlier turns costs nothing.
	globalThis.fetch = (input, init) => (String(input instanceof Request ? input.url : input).startsWith('http://127.0.0.1:') ? send : gated)(input, init);
	const sets = await run({ runs, sonnet, opus, ledger, print: (line) => console.log(scrub(line)) });
	console.log(`Spent at most $${ledger.spent().toFixed(2)} of $${limit}.${ledger.refused() ? ' THE LIMIT STOPPED A CALL.' : ''}`);
	await mkdir('.cache/tutor-eval', { recursive: true });
	await writeFile('.cache/tutor-eval/role-sweep.json', scrub(JSON.stringify({ sets, spent: ledger.spent() })));
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, roles: { type: 'string', default: 'grader,drafter' },
		setups: { type: 'string', default: 'all' }, runs: { type: 'string', default: '1' }, set: { type: 'string', default: 'gold' }, only: { type: 'string', default: 'pack' }, 'max-dollars': { type: 'string', default: '25' } } });
	const wanted = parseRoles(values.roles);
	const setups = parseSetups(values.setups);
	const fixed = Object.hasOwn(fixedTests, values.only.trim()) && fixedTests[values.only.trim()];
	matchPlan(values.only, Number(values.runs), Number(values['max-dollars']));
	if (fixed) return runFixed(fixed, wanted, setups, Number(values.runs), Number(values['max-dollars']), values.live);
	const scenarios = wanted.includes('tutor') ? parseScenarios(values.only) : [];
	const runs = Number(values.runs);
	const limit = Number(values['max-dollars']);
	if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error('--runs must be a whole number from 1 to 5.');
	if (values.set !== 'gold' && values.set !== 'unseen') throw new Error('--set must be gold or unseen.');
	if (!(limit > 0 && limit <= mostDollars)) throw new Error(`--max-dollars must be above 0 and at most ${mostDollars}.`);
	matchJobs(wanted, setups);
	const lines: string[] = [];
	const print = (line: string) => console.log(scrub(line));
	const say = (line: string) => { lines.push(line); print(line); };
	print(`Paid sweep: ${wanted.join(', ')} on ${setups.length} setups, ${runs} run(s) each on the ${values.set} conversations, at most $${limit}.\n${setups.map(({ name }) => name).join(', ')}`);
	if (scenarios.length) print(`Tutor scenarios: ${scenarios.join(', ')}`);
	if (!values.live) {
		print('This calls real models. Add --live to run it.');
		process.exit(2);
	}
	const spend = budget(limit);
	const conversations = await loadGold(values.set === 'unseen' ? unseenDirectory : undefined);
	const chats = values.set === 'unseen' ? placementChatsOf(conversations) : await loadPlacementChats(conversations);
	const practice = practised(conversations);
	const asked = helpItems(practice);
	const questions = Object.fromEntries(Object.entries(await helpQuestions(practice)).filter(([id]) => asked.has(id)));
	const graded: Record<string, Items> = {};
	const helped: Record<string, HelpAnswers> = {};
	const drafted: Record<string, Groups> = {};
	const costs: Record<string, number> = {};
	const tutors: Record<string, TutorRun['results']> = {};
	const jevScores: { version: string; design: string; scores: Scores }[] = [];
	// Saved after every setup, so a run that is cut off keeps what it paid for.
	let saving = Promise.resolve();
	const save = () => saving = saving.then(async () => {
		await mkdir('.cache/tutor-eval', { recursive: true });
		await writeFile('.cache/tutor-eval/role-sweep.tmp', scrub(JSON.stringify({ setups, runs, set: values.set, graded, helped, drafted, costs, tutors, jevScores, spent: spend.spent() })));
		await rename('.cache/tutor-eval/role-sweep.tmp', '.cache/tutor-eval/role-sweep.json');
	});
	const cases = helpCases(practice, questions);
	const askJev = async () => {
		const key = process.env.TYPESAFE_API_KEY?.trim();
		if (!key) return say('Jev: left out. No key for it.');
		for (const version of new Set(setups.flatMap(({ jev }) => jev ? [jev.version] : []))) {
			const once = counted(spend, version, chanceFrom(key, version));
			const pool = pooled(async (text) => String(await once(JSON.parse(text) as Ask)), 10);
			const chance = async (ask: Ask) => Number(await pool(JSON.stringify(ask)));
			const scoresOf = repeats(chance, runs);
			const own = setups.flatMap(({ name, jev }) => jev?.version === version ? [{ name, ...jev }] : []);
			for (const design of new Set(own.map((each) => each.design))) {
				const before = spend.spent();
				const named = own.filter((each) => each.design === design);
				try {
					const scores = await scoresOf(design, cases);
					jevScores.push({ version, design, scores });
					// In full, because the cut is chosen on them and the saved file can't be downloaded from the cloud.
					print(`  scores ${version}@${design} ${JSON.stringify(scores)}`);
					for (const { name, cut } of named) {
						helped[name] = Object.fromEntries(Object.entries(scores).map(([id, each]) => [id, each.map((score) => score >= cut)]));
						costs[`help ${name}`] = spend.spent() - before;
					}
				} catch (error) { for (const { name } of named) say(`help ${name}: INCOMPLETE, left out of the pairs: ${(error as Error).message}`); }
				await save();
			}
			try {
				const { rows, line } = await gradeByKey(practice, chance);
				say(`${version} grading by the written key, one read, a side count that picks nothing: ${line}`);
				for (const row of rows) print(`  key ${version} ${row.id} ${row.right ? 'right' : 'not right'} ${row.ideas.map((each) => each.toFixed(2)).join(' ')}`);
			} catch (error) { say(`${version} grading by the written key: INCOMPLETE. ${(error as Error).message}`); }
		}
	};
	const ready: Setup[] = [];
	const unusable = new Map<string, string | undefined>();
	const problemOf = async (job: Job) => {
		const key = `${job.model}@${job.effort}`;
		if (!unusable.has(key)) {
			spend.reserve(probeBound(job.model))();
			unusable.set(key, await modelRouteProblem(configFor(job, process.env)));
		}
		return unusable.get(key);
	};
	for (const setup of setups.filter(({ jev }) => !jev)) {
		const problems = [];
		for (const job of [setup, setup.grader, setup.drafter]) if (job) problems.push(await problemOf(job));
		const problem = problems.find(Boolean);
		if (problem) say(`${setup.name}: left out. ${problem}`);
		else ready.push(setup);
	}
	// Before the others, because it costs next to nothing.
	if (setups.some(({ jev }) => jev)) await askJev();
	for (const setup of ready.filter(() => wanted.some((role) => role !== 'tutor'))) {
		const config = configFor(setup, process.env);
		const converse = converseWith(config);
		let times: number[] = [];
		let before = spend.spent();
		const ask = paying(spend, setup.model, config.maxTokens ?? 16_000, async (prompt) => {
			const started = Date.now();
			const reply = await converse({ messages: [{ role: 'user', content: prompt, timestamp: started }] });
			times.push(Date.now() - started);
			return reply;
		});
		const complete = pooled(async (prompt) => (await ask(prompt)).content.flatMap((block) => block.type === 'text' ? [block.text] : []).join(''), 10);
		const cost = (job: string) => {
			times.sort((a, b) => a - b);
			costs[`${job} ${setup.name}`] = spend.spent() - before;
			say(`  ${job} ${setup.name}: $${(spend.spent() - before).toFixed(2)}, ${times.length} calls, median ${times[Math.floor(times.length / 2)] ?? 0} ms, slowest tenth from ${times[Math.floor(times.length * 0.9)] ?? 0} ms`);
			times = [];
			before = spend.spent();
		};
		if (wanted.includes('grader')) {
			const { items } = await gradeGold(complete, practice, runs, true);
			graded[setup.name] = items;
			say(creditLine(`grader ${setup.name}`, score(items, practice)));
			for (const item of items) print(`  item ${setup.name} ${item.id} ${item.judgments.map(({ outcome, check }) => check ? `${check.result}/${check.roomId}/${check.aided ? 'aided' : check.seenHelp ? 'seen' : 'alone'}` : outcome).join(' ')}`);
			cost('grader');
		}
		if (wanted.includes('help')) {
			const answers = await Promise.all(Object.entries(questions).map(async ([id, question]) => [id, await Promise.all(Array.from({ length: runs }, async () => {
				const reply = await complete(helpPrompt(question)).catch(() => undefined);
				if (reply === undefined) return 'no reply' as const;
				const said = parseGrade(reply) as { aided?: unknown } | undefined;
				return typeof said?.aided === 'boolean' ? said.aided : 'unreadable' as const;
			}))] as const));
			const lost = answers.flatMap(([, said]) => said).filter((said) => said === 'no reply').length;
			if (lost) say(`help ${setup.name}: INCOMPLETE, left out of the pairs: ${lost} call(s) never came back`);
			else helped[setup.name] = Object.fromEntries(answers) as HelpAnswers;
			print(`  help ${setup.name} ${JSON.stringify(Object.fromEntries(answers))}`);
			cost('help');
		}
		if (wanted.includes('drafter')) {
			const report = await checkPlacements(complete, chats, runs);
			const { counts } = report;
			say(`drafter ${setup.name.padEnd(50)} drawn ${counts.drawn}/${counts.drafts} | wrong credit ${counts.wrongCredit}, from ${counts.notRight} messages | right placed ${counts.rightPlaced}/${counts.right}${counts.errors ? ` | INCOMPLETE, do not rank: ${counts.errors} call(s) never came back` : ''}`);
			print(JSON.stringify(report.runs.map(({ chat, repeat, outcome, placed }) => [chat, repeat, outcome, placed.map(({ turn, room, result }) => `${turn} ${result}: ${room}`)])));
			if (!counts.errors) drafted[setup.name] = drafterGroups(report, chats);
			cost('drafter');
		}
		await save();
	}
	const baseName = 'claude-sonnet-5-5@low';
	// Only on the gold set: no Jev design is picked on the unseen one.
	if (jevScores.length && values.set === 'gold') {
		const labels = new Map(practice.flatMap(({ id, turns }) => turns.flatMap((turn, at) => turn.role === 'learner' ? [[`${id}#${at / 2 + 1}`, turn.gold.answer && turn.gold.aided] as const] : [])));
		for (const line of rankingLines(jevScores, cases, labels, Boolean(helped[baseName]))) say(line);
	}
	const singles = Object.fromEntries(Object.entries(graded).map(([name, items]) => [name, { ...score(items, practice), cost: costs[`grader ${name}`]! }]));
	const pairs = Object.entries(graded).flatMap(([grader, items]) => Object.entries(helped).map(([help, answers]) => ({ name: `${grader} + help ${help}`, single: grader, rewritten: losesRightGrade(items, answers, asked),
		...score(pairItems(items, answers, asked), practice), cost: costs[`grader ${grader}`]! + costs[`help ${help}`]! })));
	// Without a grade the app would have judged later answers in that conversation differently, and no saved answer can show how.
	const unknown = pairs.filter(({ rewritten }) => rewritten);
	if (unknown.length) say(`\nNot ranked, because an unreadable help reply took away a right grade that later answers rest on: ${unknown.map(({ name }) => name).join(', ')}`);
	const base = singles[baseName];
	if (base?.unanswered) say('\nThe base is INCOMPLETE, so nothing is ranked.');
	else if (base) {
		say(`\nEvery grader, and every grader with every separate help check: fewest mistakes first, then fewest wrong credits, then cheapest. The base makes ${base.mistakes}.`);
		const ranked = [...Object.entries(singles).map(([name, each]) => ({ name, single: undefined, ...each })), ...pairs.filter(({ rewritten }) => !rewritten)].filter((each) => !each.unanswered)
			.sort((a, b) => a.mistakes - b.mistakes || a.wrongCredit - b.wrongCredit || a.cost - b.cost);
		for (const each of ranked) {
			say(`${creditLine(each.name, each)} | $${each.cost.toFixed(2)}`);
			say(againstLine(each.name, 'the base', base.groups, each.groups));
			// Few pairs are a confirmation, where a pair must also beat the grader picked to work alone.
			if (each.single && pairs.length <= 36) for (const [name, single] of Object.entries(singles)) if (name !== baseName && !single.unanswered) say(againstLine(each.name, `${name} alone`, single.groups, each.groups));
		}
	}
	const baseDrafts = drafted[baseName];
	if (wanted.includes('drafter') && !baseDrafts) say('\nThe base map drafter is INCOMPLETE, so nothing is ranked.');
	if (baseDrafts) for (const [name, groups] of Object.entries(drafted)) say(againstLine(`drafter ${name}`, 'the base', baseDrafts, groups));
	if (wanted.includes('tutor')) {
		const queue = [...ready];
		// An equal share of what the probes left, just under it so that rounding refuses none. Six run at once, so eight shares leave slack.
		const slice = (limit - spend.spent()) * 0.999 / Math.min(8, ready.length);
		await Promise.all(Array.from({ length: 6 }, async () => {
			for (let setup = queue.shift(); setup; setup = queue.shift()) {
				let settle;
				try { settle = spend.reserve(slice); } catch {
					say(`tutor ${setup.name}: not run, the limit was reached.`);
					continue;
				}
				const { run, log } = await runTutor(setup, scenarios, runs, slice);
				// A run that broke may have been billed, so it keeps its whole slice.
				settle(run?.spent);
				print(`::group::Tutor ${setup.name}\n${log.replaceAll('::group::', '').replaceAll('::endgroup::', '')}\n::endgroup::`);
				say(run ? `tutor ${tutorLine(setup.name, run, scenarios, runs)} | $${run.spent.toFixed(2)}` : `tutor ${setup.name}: INCOMPLETE, do not rank: the run broke.`);
				if (run) tutors[setup.name] = run.results;
				await save();
			}
		}));
		const failures = (results: TutorRun['results']) => Object.fromEntries(Object.entries(scenarioRuns(results)).map(([scenario, entry]) => [scenario, entry.runs - entry.clean]));
		const ranked = Object.entries(tutors).filter(([name, results]) => !tutorLine(name, { spent: 0, results }, scenarios, runs).includes('INCOMPLETE'));
		const own = ranked.find(([name]) => name === baseName);
		if (!own) say('\nThe base tutor is INCOMPLETE, so nothing is ranked.');
		else for (const [name, results] of ranked) say(againstLine(`tutor ${name}`, 'the base', failures(own[1]), failures(results)));
	}
	await save();
	print(`\nAll setups\n${lines.join('\n')}\n\nSpent about $${spend.spent().toFixed(2)} of $${limit}.${spend.refused() ? ' THE LIMIT STOPPED SOME WORK, so this comparison is incomplete.' : ''}`);
	print('A score shows agreement with hand labels on written conversations only. The best of many setups on one set is partly luck: confirm it on conversations it has not seen.');
}

if (process.argv[1]?.endsWith('evals/tutor/role-sweep.ts')) await main();
