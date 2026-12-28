// Tries many model and effort setups for each of the app's model jobs in one paid run, so one approval covers a whole grid.
// The jobs do not feed each other here: the gold conversations are frozen, so a grader, a separate help check and the map
// drafter are each scored alone, and a tutor is run with the grader, the drafter and the learner held fixed.
// Every grader and help check pair is then worked out from the saved answers, with no further calls.
//
//   node evals/tutor/role-sweep.ts --live --roles grader,help,drafter --setups all --runs 1 --max-dollars 100
//
// A tutor setup may also be a whole one, tutor/grader/drafter, such as claude-opus-5-6@low/claude-sonnet-5-5@low/claude-opus-5-6@low.
//
// Only the tutor-eval workflow runs this with --live. Money is held before each call starts and settled from the reply's tokens
// (spend.ts), so no call starts past the limit. A tutor setup holds an eighth of the limit and stops after the conversation that
// reaches it, so six at once can pass the limit by at most six conversations. Everything needed to read the result goes to the log, because the result file can't be downloaded from the cloud.
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel, type ChatModelEnvironment } from '../../src/inference/operator.ts';
import { fenced, parseGrade, type Complete } from '../../src/learning/skill-map-grader.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { converseWith } from '../../src/server/skill-map-judge.ts';
import { scenarioRuns } from './ci.ts';
import { modelRouteProblem } from './credential.ts';
import { checkPlacements, loadPlacementChats, placementChatsOf } from './draft-placements.ts';
import { against, againstLine, creditLine, graderItems, markedItems, pairItems, score, type HelpAnswers, type Items, type Score } from './role-score.ts';
import { scenarios as allScenarios } from './scenarios.ts';
import { gradeGold, loadGold, unseenDirectory, type GoldConversation } from './skill-map-gold.ts';
import { budget, callEstimate, dollars, LimitReached, prices } from './spend.ts';

const efforts = ['low', 'medium', 'high'];
const roles = ['grader', 'help', 'drafter', 'tutor'] as const;
type Role = typeof roles[number];
type Job = { model: string; effort: string };
/** `grader` and `drafter` are set only for a whole setup, which only the tutor job runs. */
type Setup = Job & { name: string; grader?: Job; drafter?: Job };
/** The most one run may be given, so no single approval can spend the whole plan. */
export const mostDollars = 120;
const live: Job = { model: 'claude-sonnet-5-5', effort: 'low' };
/** What a tutor is tried on: the guards, first questions, hints, stuck learners, and whole rooms, where its answers are graded too. */
const pack = ['first-turn-diagnostic', 'i-dont-know-is-marked', 'hint-is-marked', 'hint-leaves-reasoning', 'tutorbench-binary-25', 'tutorbench-limit-table',
	'tutorbench-carrier-cross', 'tutorbench-pooled-proportion', 'tutorbench-titration-stuck', 'tutorbench-page-margins', 'room-script-right-recursion',
	'room-script-wrong-recursion', 'room-script-help-recursion', 'room-script-right-language-models', 'room-script-wrong-language-models',
	'room-script-help-language-models', 'room-repair-half-language-models', 'room-repair-wrong-recursion', 'room-repair-slip-base-rates',
	'due-check-right-base-rates', 'due-check-wrong-base-rates', 'later-check-hint-first-base-rates'];

/** The tutor job's scenarios: `pack` (the guards and the list above), `guards`, or names. */
export function parseScenarios(text: string): string[] {
	const guards = allScenarios.filter((scenario) => scenario.guard).map(({ name }) => name);
	const names = text.trim() === 'pack' ? [...new Set([...guards, ...pack])] : text.trim() === 'guards' ? guards : text.split(',').map((name) => name.trim()).filter(Boolean);
	const unknown = names.filter((name) => !allScenarios.some((scenario) => scenario.name === name));
	if (!names.length || unknown.length) throw new Error(`Name the tutor's scenarios: pack, guards, or names from pnpm eval:tutor --list. Unknown: ${unknown.join(', ') || 'none named'}.`);
	return names;
}

/** `all`, or a comma-separated list of model@effort. The live setup, Sonnet 5.5 at low, always runs, as the base. */
export function parseSetups(text: string): Setup[] {
	const names = text.trim() === 'all' ? Object.keys(prices).flatMap((model) => efforts.map((effort) => `${model}@${effort}`))
		: text.split(',').map((name) => name.trim()).filter(Boolean);
	return [...new Set(['claude-sonnet-5-5@low', ...names])].map((name) => {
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
	return ['ANTHROPIC_API_KEY', 'JON_LOCAL_API_KEY', 'AI_GATEWAY_API_KEY'].reduce((clean, name) => {
		const key = environment[name]?.trim();
		return key ? clean.split(key).join('[redacted]') : clean;
	}, text);
}

type TutorRun = { spent: number; results: Parameters<typeof scenarioRuns>[0] };

/** The one line a tutor setup is read by. A setup that missed a conversation is not ranked. */
export function tutorLine(name: string, { results }: TutorRun, scenarios: readonly string[], runs: number): string {
	const counted = scenarioRuns(results);
	const entries = scenarios.map((scenario) => [scenario, counted[scenario] ?? { clean: 0, runs: 0, skipped: 0 }] as const);
	const sum = (key: 'clean' | 'runs' | 'skipped') => entries.reduce((total, [, entry]) => total + entry[key], 0);
	const missing = scenarios.length * runs - sum('runs');
	return `${name.padEnd(28)} clean ${sum('clean')}/${sum('runs')}, ${sum('skipped')} with a skipped check${missing ? ` | INCOMPLETE, do not rank: ${missing} conversation(s) missing` : ''}`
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
		env: { ...process.env, SOCRATINK_TUTOR_MODEL: setup.model, SOCRATINK_TUTOR_EFFORT: setup.effort, SOCRATINK_GRADER_MODEL: grader.model, SOCRATINK_GRADER_EFFORT: grader.effort,
			SOCRATINK_DRAFTER_MODEL: drafter.model, SOCRATINK_DRAFTER_EFFORT: drafter.effort, SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5' } });
	let log = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { log += chunk.toString(); });
	const code = await new Promise<number | null>((done) => child.on('close', done));
	const file = (await readdir(directory)).find((name) => name.endsWith('.json'));
	// Exit 1 only says that a check failed. Any other code, or no file, is a run that broke.
	if (!file || (code !== 0 && code !== 1)) return { log: `${log}\nThe run broke (exit ${code}).` };
	return { log, run: JSON.parse(await readFile(`${directory}/${file}`, 'utf8')) as TutorRun };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, roles: { type: 'string', default: 'grader,help,drafter' },
		setups: { type: 'string', default: 'all' }, runs: { type: 'string', default: '1' }, set: { type: 'string', default: 'gold' }, only: { type: 'string', default: 'pack' }, 'max-dollars': { type: 'string', default: '25' } } });
	const wanted = parseRoles(values.roles);
	const setups = parseSetups(values.setups);
	const scenarios = wanted.includes('tutor') ? parseScenarios(values.only) : [];
	const runs = Number(values.runs);
	const limit = Number(values['max-dollars']);
	if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error('--runs must be a whole number from 1 to 5.');
	if (values.set !== 'gold' && values.set !== 'unseen') throw new Error('--set must be gold or unseen.');
	if (!(limit > 0 && limit <= mostDollars)) throw new Error(`--max-dollars must be above 0 and at most ${mostDollars}.`);
	if (setups.some((setup) => setup.grader) && wanted.some((role) => role !== 'tutor')) throw new Error('A whole setup runs with --roles tutor only.');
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
	const marked = markedItems(conversations);
	const questions = Object.fromEntries(Object.entries(await helpQuestions(conversations)).filter(([id]) => !marked.has(id)));
	const graded: Record<string, Items> = {};
	const helped: Record<string, HelpAnswers> = {};
	const ready: Setup[] = [];
	const unusable = new Map<string, string | undefined>();
	const problemOf = async (job: Job) => {
		const key = `${job.model}@${job.effort}`;
		if (!unusable.has(key)) {
			spend.reserve(0.02)();
			unusable.set(key, await modelRouteProblem(configFor(job, process.env)));
		}
		return unusable.get(key);
	};
	for (const setup of setups) {
		const problems = [];
		for (const job of [setup, setup.grader, setup.drafter]) if (job) problems.push(await problemOf(job));
		const problem = problems.find(Boolean);
		if (problem) say(`${setup.name}: left out. ${problem}`);
		else ready.push(setup);
	}
	for (const setup of ready.filter(() => wanted.some((role) => role !== 'tutor'))) {
		const converse = converseWith(configFor(setup, process.env));
		let times: number[] = [];
		let before = spend.spent();
		const complete = pooled(async (prompt) => {
			const settle = spend.reserve(callEstimate(setup.model, prompt));
			const started = Date.now();
			try {
				const reply = await converse({ messages: [{ role: 'user', content: prompt, timestamp: started }] });
				settle(dollars(setup.model, reply.usage));
				times.push(Date.now() - started);
				return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
			} catch (error) {
				// A failed call may still be billed, so it keeps its whole estimate.
				settle();
				throw error;
			}
		}, 6);
		const cost = (job: string) => {
			times.sort((a, b) => a - b);
			say(`  ${job} ${setup.name}: $${(spend.spent() - before).toFixed(2)}, ${times.length} calls, median ${times[Math.floor(times.length / 2)] ?? 0} ms, slowest tenth from ${times[Math.floor(times.length * 0.9)] ?? 0} ms`);
			times = [];
			before = spend.spent();
		};
		if (wanted.includes('grader')) {
			const { items } = await gradeGold(complete, conversations, runs);
			graded[setup.name] = items;
			say(creditLine(`grader ${setup.name}`, score(items)));
			for (const item of graderItems(items)) print(`  item ${setup.name} ${item.id} ${item.judgments.map(({ outcome, check }) => check ? `${check.result}/${check.roomId}/${check.aided ? 'aided' : check.seenHelp ? 'seen' : 'alone'}` : outcome).join(' ')}`);
			cost('grader');
		}
		if (wanted.includes('help')) {
			const answers = await Promise.all(Object.entries(questions).map(async ([id, question]) => [id, await Promise.all(Array.from({ length: runs }, async () => {
				const reply = await complete(helpPrompt(question)).catch(() => undefined);
				if (reply === undefined) return 'no reply' as const;
				const said = parseGrade(reply) as { aided?: unknown } | undefined;
				return typeof said?.aided === 'boolean' ? said.aided : undefined;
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
			cost('drafter');
		}
	}
	const scores: Record<string, Score> = Object.fromEntries(Object.entries(graded).map(([name, items]) => [name, score(items)]));
	for (const [grader, items] of Object.entries(graded)) for (const [help, answers] of Object.entries(helped)) scores[`${grader} + help ${help}`] = score(pairItems(items, answers, marked));
	const base = scores['claude-sonnet-5-5@low'];
	if (base) {
		say(`\nEvery grader, and every grader with every separate help check, fewest mistakes first. The base makes ${base.mistakes}.`);
		const ranked = Object.entries(scores).filter(([, each]) => !each.unanswered).sort(([, a], [, b]) => a.mistakes - b.mistakes || a.wrongCredit - b.wrongCredit || b.right - a.right);
		for (const [name, each] of ranked) {
			say(creditLine(name, each));
			if (!base.unanswered) say(againstLine(name, against(base, each)));
		}
	}
	const tutors: Record<string, TutorRun['results']> = {};
	if (wanted.includes('tutor')) {
		const queue = [...ready];
		await Promise.all(Array.from({ length: 6 }, async () => {
			for (let setup = queue.shift(); setup; setup = queue.shift()) {
				const slice = limit / 8;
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
			}
		}));
	}
	await mkdir('.cache/tutor-eval', { recursive: true });
	await writeFile('.cache/tutor-eval/role-sweep.json', scrub(JSON.stringify({ setups, runs, set: values.set, graded, helped, tutors, spent: spend.spent() })));
	print(`\nAll setups\n${lines.join('\n')}\n\nSpent about $${spend.spent().toFixed(2)} of $${limit}.${spend.refused() ? ' THE LIMIT STOPPED SOME WORK, so this comparison is incomplete.' : ''}`);
	print('A score shows agreement with hand labels on written conversations only. The best of many setups on one set is partly luck: confirm it on conversations it has not seen.');
}

if (process.argv[1]?.endsWith('evals/tutor/role-sweep.ts')) await main();
