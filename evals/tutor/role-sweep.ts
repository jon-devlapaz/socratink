// Tries many model and effort setups for each of the app's model jobs in one paid run, so one approval covers a whole grid.
// The jobs do not feed each other here: the gold conversations are frozen, so a grader, a separate help check and the map
// drafter are each scored alone, and a tutor is run with the grader, the drafter and the learner held fixed.
// Every grader and help check pair is then worked out from the saved answers, with no further calls.
//
//   node evals/tutor/role-sweep.ts --live --roles grader,help,drafter --setups all --runs 1 --max-dollars 100
//
// Only the tutor-eval workflow runs this with --live. The spend is counted from each reply's tokens, and no call starts past
// the limit. Everything needed to read the result goes to the log, because the result file can't be downloaded from the cloud.
import { spawn } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { modelConfig } from '../../src/inference/index.ts';
import { resolveChatModel, type ChatModelEnvironment } from '../../src/inference/operator.ts';
import { fenced, parseGrade, type Complete } from '../../src/learning/skill-map-grader.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { converseWith } from '../../src/server/skill-map-judge.ts';
import { scenarioRuns } from './ci.ts';
import { modelRouteProblem } from './credential.ts';
import { checkPlacements, loadPlacementChats, placementChatsOf, printPlacements } from './draft-placements.ts';
import { creditCounts, gradeGold, loadGold, unseenDirectory, type GoldConversation } from './skill-map-gold.ts';

/** Dollars per million tokens, from the public price pages on 2026-12-28. Sol 6.2's price was not found, so it counts at Opus's. */
const prices: Record<string, { input: number; output: number }> = {
	'claude-haiku-5-5': { input: 0.1, output: 0.5 }, 'claude-sonnet-5-5': { input: 2, output: 10 }, 'claude-sonnet-5-6': { input: 2, output: 10 },
	'claude-opus-5-5': { input: 4, output: 20 }, 'claude-opus-5-6': { input: 4, output: 20 }, 'claude-fable-5-2': { input: 8, output: 40 },
	'gpt-6.2-sol': { input: 4, output: 20 },
};
const efforts = ['low', 'medium', 'high'];
const roles = ['grader', 'help', 'drafter', 'tutor'] as const;
type Role = typeof roles[number];
type Setup = { name: string; model: string; effort: string };
type Usage = { input: number; output: number; cacheRead: number; cacheWrite: number };
type Items = Awaited<ReturnType<typeof gradeGold>>['items'];
/** What the separate help check said of each repeat: undefined for a reply that could not be read. */
type HelpAnswers = Record<string, (boolean | undefined)[]>;

/** `all`, or a comma-separated list of model@effort. The live setup, Sonnet 5.5 at low, always runs, as the base. */
export function parseSetups(text: string): Setup[] {
	const names = text.trim() === 'all' ? Object.keys(prices).flatMap((model) => efforts.map((effort) => `${model}@${effort}`))
		: text.split(',').map((name) => name.trim()).filter(Boolean);
	return [...new Set(['claude-sonnet-5-5@low', ...names])].map((name) => {
		const [model = '', effort = '', ...rest] = name.split('@');
		if (!prices[model] || !efforts.includes(effort) || rest.length) throw new Error(`Unknown setup ${name}. Use model@effort with ${Object.keys(prices).join(', ')} and ${efforts.join(', ')}.`);
		return { name, model, effort };
	});
}

export function parseRoles(text: string): Role[] {
	const named = text.split(',').map((name) => name.trim()).filter(Boolean);
	const known = roles.filter((role) => named.includes(role));
	if (!named.length || known.length !== new Set(named).size) throw new Error(`Name the roles from: ${roles.join(', ')}.`);
	return known;
}

/** Cached input is counted at the full price, so the count is never below the bill. */
export function dollars(model: string, { input, output, cacheRead, cacheWrite }: Usage): number {
	const price = prices[model]!;
	return ((input + cacheRead + cacheWrite * 1.25) * price.input + output * price.output) / 1_000_000;
}

/** Stops new calls once the run has spent its limit. Calls already in flight still finish. */
export function budget(limit: number) {
	let spent = 0;
	return { add: (amount: number) => { spent += amount; }, spent: () => spent, left: () => limit - spent,
		check: () => { if (spent >= limit) throw new Error(`The run reached its limit of $${limit}.`); } };
}

/** At most `size` calls at once. A call the provider fails is tried up to three more times, with a longer wait each time. */
export function pooled(complete: Complete, size: number, check: () => void, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms))): Complete {
	let running = 0;
	const queue: (() => void)[] = [];
	return async (prompt) => {
		if (running >= size) await new Promise<void>((go) => queue.push(go));
		else running += 1;
		try {
			for (let attempt = 1; ; attempt += 1) {
				check();
				try { return await complete(prompt); } catch (error) {
					if (attempt === 4) throw error;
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

/** The grader's result with the help check's word on help. A reply the tutor marked as help keeps the app's own reading, which no
 * model changes. A help reply that could not be read leaves no usable grade, as a grader's would. */
export function pairItems(items: Items, help: HelpAnswers, marked: ReadonlySet<string>): Items {
	return items.map((item) => ({ ...item, judgments: item.judgments.map((judgment, run) => {
		if (!judgment.check || marked.has(item.id) || !item.gold.answer || item.gold.kind === 'placement') return judgment;
		const aided = help[item.id]?.[run];
		if (aided === undefined) return { outcome: 'failed' as const };
		return { ...judgment, check: { ...judgment.check, aided } };
	}) }));
}

/** The items whose question came with a reply the tutor marked as a hint or an answer. */
export function markedItems(conversations: readonly GoldConversation[]): Set<string> {
	return new Set(conversations.flatMap(({ id, turns }) => turns.flatMap((turn, index) => {
		const before = turns[index - 1];
		return turn.role === 'learner' && before?.role === 'tutor' && before.reveal ? [`${id}#${index / 2 + 1}`] : [];
	})));
}

/** One line per setup: the counts the keep rule reads, over every judgment. */
export function creditLine(name: string, items: Items): string {
	const credit = creditCounts(items);
	const answers = items.flatMap(({ gold, judgments }) => judgments.flatMap(({ check }) => gold.answer ? [check?.result === gold.result] : []));
	return `${name.padEnd(58)} wrong credit ${String(credit.wrongCredit).padStart(3)} | false help ${String(credit.falseHelp).padStart(3)}/${credit.unaidedRight}`
		+ ` | result right ${answers.filter(Boolean).length}/${answers.length} | graded ${credit.judged}/${credit.expected} | failed calls ${credit.errors}`;
}

const configFor = (setup: Setup, environment: ChatModelEnvironment): ModelConfig => {
	const model = resolveChatModel({ ...environment, SOCRATINK_TUTOR_MODEL: setup.model, SOCRATINK_TUTOR_EFFORT: setup.effort });
	if (!model) throw new Error(`No key for ${setup.model}.`);
	return modelConfig(model);
};

/** Runs the tutor suite for one setup in its own process, its results in its own folder, with every other job on the live model. */
async function runTutor(setup: Setup, only: string, runs: number): Promise<{ line: string; spent: number; log: string }> {
	const directory = `.cache/role-sweep/${setup.name.replaceAll(/[^a-z0-9.-]/gu, '-')}`;
	await mkdir(directory, { recursive: true });
	const live = { SOCRATINK_GRADER_MODEL: 'claude-sonnet-5-5', SOCRATINK_GRADER_EFFORT: 'low', SOCRATINK_DRAFTER_MODEL: 'claude-sonnet-5-5', SOCRATINK_DRAFTER_EFFORT: 'low',
		SOCRATINK_LEARNER_MODEL: 'claude-haiku-5-5' };
	const child = spawn(process.execPath, ['evals/tutor/cli.ts', '--live', '--only', only, '--runs', String(runs), '--out', directory], { stdio: ['ignore', 'pipe', 'pipe'],
		env: { ...process.env, ...live, SOCRATINK_TUTOR_MODEL: setup.model, SOCRATINK_TUTOR_EFFORT: setup.effort } });
	let log = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk: Buffer) => { log += chunk.toString(); });
	const code = await new Promise<number | null>((done) => child.on('close', done));
	const file = (await readdir(directory)).filter((name) => name.endsWith('.json')).sort().at(-1);
	if (!file) return { line: `${setup.name}: did not run (exit ${code})`, spent: 0, log };
	const saved = JSON.parse(await readFile(`${directory}/${file}`, 'utf8')) as { tokens: Usage; results: Parameters<typeof scenarioRuns>[0] };
	const byScenario = Object.entries(scenarioRuns(saved.results));
	const clean = byScenario.reduce((sum, [, entry]) => sum + entry.clean, 0);
	const skipped = byScenario.reduce((sum, [, entry]) => sum + entry.skipped, 0);
	const total = byScenario.reduce((sum, [, entry]) => sum + entry.runs, 0);
	return { log, spent: dollars(setup.model, saved.tokens),
		line: `${setup.name.padEnd(28)} clean ${clean}/${total}, ${skipped} with a skipped check | ${byScenario.map(([name, entry]) => `${name} ${entry.clean}/${entry.runs}`).join(', ')}` };
}

async function main() {
	const { values } = parseArgs({ options: { live: { type: 'boolean', default: false }, roles: { type: 'string', default: 'grader,help,drafter' },
		setups: { type: 'string', default: 'all' }, runs: { type: 'string', default: '1' }, set: { type: 'string', default: 'gold' }, only: { type: 'string', default: 'guards' }, 'max-dollars': { type: 'string', default: '25' } } });
	const wanted = parseRoles(values.roles);
	const setups = parseSetups(values.setups);
	const runs = Number(values.runs);
	const limit = Number(values['max-dollars']);
	if (!Number.isInteger(runs) || runs < 1 || runs > 5) throw new Error('--runs must be a whole number from 1 to 5.');
	if (values.set !== 'gold' && values.set !== 'unseen') throw new Error('--set must be gold or unseen.');
	if (!(limit > 0 && limit <= 300)) throw new Error('--max-dollars must be above 0 and at most 300.');
	console.log(`Paid sweep: ${wanted.join(', ')} on ${setups.length} setups, ${runs} run(s) each on the ${values.set} conversations, at most $${limit}.\n${setups.map(({ name }) => name).join(', ')}`);
	if (!values.live) {
		console.log('This calls real models. Add --live to run it.');
		process.exit(2);
	}
	const spend = budget(limit);
	const conversations = await loadGold(values.set === 'unseen' ? unseenDirectory : undefined);
	const chats = values.set === 'unseen' ? placementChatsOf(conversations) : await loadPlacementChats(conversations);
	const questions = await helpQuestions(conversations);
	const marked = markedItems(conversations);
	const graded: Record<string, Items> = {};
	const helped: Record<string, HelpAnswers> = {};
	const lines: string[] = [];
	const say = (line: string) => { lines.push(line); console.log(line); };
	const ready: Setup[] = [];
	for (const setup of setups) {
		const problem = await modelRouteProblem(configFor(setup, process.env));
		if (problem) say(`${setup.name}: left out. ${problem}`);
		else ready.push(setup);
	}
	for (const setup of ready.filter(() => wanted.some((role) => role !== 'tutor'))) {
		if (spend.left() <= 0) { say(`${setup.name}: not run, the limit was reached.`); continue; }
		const converse = converseWith(configFor(setup, process.env));
		const before = spend.spent();
		const times: number[] = [];
		const complete = pooled(async (prompt) => {
			const started = Date.now();
			const reply = await converse({ messages: [{ role: 'user', content: prompt, timestamp: started }] });
			spend.add(dollars(setup.model, reply.usage));
			times.push(Date.now() - started);
			return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
		}, 6, spend.check);
		if (wanted.includes('grader')) {
			const { items } = await gradeGold(complete, conversations, runs);
			graded[setup.name] = items;
			say(creditLine(`grader ${setup.name}`, items));
			for (const item of items) if (item.gold.answer) console.log(`  item ${setup.name} ${item.id} ${item.judgments.map(({ outcome, check }) => check ? `${check.result}/${check.roomId}/${check.aided ? 'aided' : 'alone'}` : outcome).join(' ')}`);
		}
		if (wanted.includes('help')) {
			const answers = await Promise.all(Object.entries(questions).map(async ([id, question]) => [id, await Promise.all(Array.from({ length: runs }, async () => {
				const said = await complete(helpPrompt(question)).then(parseGrade, () => undefined) as { aided?: unknown } | undefined;
				return typeof said?.aided === 'boolean' ? said.aided : undefined;
			}))] as const));
			helped[setup.name] = Object.fromEntries(answers);
			console.log(`  help ${setup.name} ${JSON.stringify(helped[setup.name])}`);
		}
		if (wanted.includes('drafter')) {
			const report = await checkPlacements(complete, chats, runs);
			say(`drafter ${setup.name.padEnd(50)} drawn ${report.counts.drawn}/${report.counts.drafts} | wrong credit ${report.counts.wrongCredit}/${report.counts.notRight} | right placed ${report.counts.rightPlaced}/${report.counts.right} | failed calls ${report.counts.errors}`);
			printPlacements(report, chats);
		}
		times.sort((a, b) => a - b);
		say(`  ${setup.name}: $${(spend.spent() - before).toFixed(2)}, ${times.length} calls, median ${times[Math.floor(times.length / 2)] ?? 0} ms, slowest tenth from ${times[Math.floor(times.length * 0.9)] ?? 0} ms. Total $${spend.spent().toFixed(2)}.`);
	}
	if (Object.keys(helped).length) {
		say('\nEvery grader with every separate help check, worked out from the answers above');
		for (const [grader, items] of Object.entries(graded)) for (const [help, answers] of Object.entries(helped)) say(creditLine(`${grader} + help ${help}`, pairItems(items, answers, marked)));
	}
	if (wanted.includes('tutor')) {
		const queue = [...ready];
		await Promise.all(Array.from({ length: 3 }, async () => {
			for (let setup = queue.shift(); setup; setup = queue.shift()) {
				if (spend.left() <= 0) { say(`${setup.name}: not run, the limit was reached.`); continue; }
				const { line, spent, log } = await runTutor(setup, values.only, runs);
				spend.add(spent);
				console.log(`::group::Tutor ${setup.name}\n${log.replaceAll('::group::', '').replaceAll('::endgroup::', '')}\n::endgroup::`);
				say(`tutor ${line} | $${spent.toFixed(2)}`);
			}
		}));
	}
	await mkdir('.cache/tutor-eval', { recursive: true });
	await writeFile('.cache/tutor-eval/role-sweep.json', JSON.stringify({ setups, runs, graded, helped, spent: spend.spent() }));
	console.log(`\nAll setups\n${lines.join('\n')}\n\nSpent about $${spend.spent().toFixed(2)} of $${limit}.`);
	console.log('A score shows agreement with hand labels on written conversations only. The best of many setups on one set is partly luck: confirm it on conversations it has not seen.');
}

if (process.argv[1]?.endsWith('evals/tutor/role-sweep.ts')) await main();
