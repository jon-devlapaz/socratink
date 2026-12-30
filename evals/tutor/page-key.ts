// Does the page line a suggested goal is marked against cover the whole goal? (experiments/2026-12-30-page-key.md)
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only page-key --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 2 --max-dollars 5
//   node evals/tutor/page-key.ts sheet <run log> <folder>            writes sheet.md for the blind reader and key.json to keep from them
//   node evals/tutor/page-key.ts score <run log> <folder> <marks>    the keep rule on the reader's marks
//
// Each version reads each page through the app's own code, so a goal that code drops is not offered here either.
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { maxGoalLineLength } from '../../src/config/chat-wire.ts';
import { goalLinesFrom, quoteRule } from '../../src/learning/page-goals.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { converseWith } from '../../src/server/skill-map-judge.ts';
import type { callLedger } from './spend.ts';

export const keyPages = ['ai-judges-chapter', 'ai-tutoring-trial', 'causal-modelling', 'covid-evolution-review', 'fisher-matrix', 'hopfield-chapter', 'radio-universe-lecture',
	'right-hand-rule-history', 'rl-for-neuroscience', 'what-is-work-for'] as const;
export const keyVersions = ['today', 'covers'] as const;
export type KeyVersion = typeof keyVersions[number];
/** The words on main before this experiment. */
const todayRule = 'For each goal also give "quote": one or two sentences from the document that teach it, copied exactly, character for character, 40 to 400 characters, no ellipsis.';

export type KeySet = { page: string; run: number; version: KeyVersion; outcome: 'read' | 'none' | 'threw'; goals: { goal: string; line: string }[] };

/** One line a set goes to `print`, because the result file can't be downloaded from the cloud. */
export async function runKeys({ names, runs, sonnet, ledger, print }: { names: readonly string[]; runs: number; sonnet: ModelConfig; ledger?: ReturnType<typeof callLedger>;
	print: (line: string) => void }): Promise<KeySet[]> {
	const converse = converseWith(sonnet);
	const nothing = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const jobs = Array.from({ length: runs }, (_, run) => names.flatMap((page) => keyVersions.map((version) => ({ page, run: run + 1, version })))).flat();
	const sets: KeySet[] = [];
	let lost = 0;
	await Promise.all(Array.from({ length: 4 }, async () => {
		for (let job = jobs.shift(); job; job = jobs.shift()) {
			const text = await readFile(new URL(`./pages/${job.page}.txt`, import.meta.url), 'utf8');
			let answered = false;
			const complete = async (prompt: string) => {
				if (!prompt.includes(quoteRule)) throw new Error('The goals prompt no longer holds the wording under test.');
				const content = job.version === 'today' ? prompt.replace(quoteRule, todayRule) : prompt;
				const reply = await converse({ messages: [{ role: 'user', content, timestamp: Date.now() }] }).catch((error: unknown) => {
					ledger?.ended(sonnet.modelId, nothing, 'broken');
					throw error;
				});
				ledger?.ended(sonnet.modelId, reply.usage, 'answered');
				answered = true;
				return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
			};
			try {
				const goals = await goalLinesFrom(complete, text);
				// The route sends no line that is longer, and such a goal gets no written question.
				sets.push({ ...job, outcome: goals.length ? 'read' : 'none', goals: goals.map(({ goal, line }) => ({ goal, line: line.length <= maxGoalLineLength ? line : '' })) });
			} catch (error) {
				print(`${job.page} run ${job.run} ${job.version}: ${(error as Error).message}`);
				if (!answered) { lost += 1; continue; }
				sets.push({ ...job, outcome: 'threw', goals: [] });
			}
			print(`SET ${JSON.stringify(sets.at(-1))}`);
		}
	}));
	if (lost) print(`INCOMPLETE: ${lost} page reads got no reply, so do not judge this run.`);
	return sets;
}

type Item = { page: string; version: KeyVersion; run: number; goal: string; line: string };
/** What the blind reader says of one goal: whether its passage holds all that a full answer needs, and whether it is about a main idea of the page. */
export type KeyMark = { item: string; needs: string; covered: boolean; main: boolean };

const instructions = `# Goals and the passages behind them

Each item names a document, a goal a learner could take from it, and a passage of that document. The learner reads the document, and later answers the goal from memory. Work through every item in this order:

1. Read the document. Before you look at the passage, write in a few words each thing a full answer to the goal needs ("needs"). Take them from the goal's own words and the document, and add nothing the goal does not ask for.
2. Now read the passage. "covered" is true only if the passage supports every one of those things. If one is missing, it is false.
3. "main" is true if the goal goes after one of the document's main ideas, and false if it is a detail.

Not covered: the goal is "Explain why salt melts ice on roads, and when it stops working", and the passage says only "Below about minus fifteen degrees, road salt has little effect." It has the second thing and not the first.
Covered: the goal is "Explain why thunder comes after lightning", and the passage says "Light reaches us almost at once, while sound takes about three seconds a kilometre, so we hear the strike after we see it."

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "needs": "why it melts; when it stops", "covered": false, "main": true}`;

/** The items in an order of their own within each page, with nothing that says which version wrote them. */
export function keySheet(sets: readonly KeySet[], random: () => number = Math.random): { sheet: string; key: Record<string, Item> } {
	const key: Record<string, Item> = {};
	const parts = keyPages.flatMap((page) => {
		const items = sets.filter((set) => set.page === page).flatMap(({ version, run, goals }) => goals.filter(({ line }) => line).map((goal) => ({ page, version, run, ...goal })));
		return items.map((item) => [random(), item] as const).sort(([a], [b]) => a - b).map(([, item]) => {
			const number = String(Object.keys(key).length + 1);
			key[number] = item;
			return `## Item ${number}\nDocument: evals/tutor/pages/${page}.txt\n\nGoal: ${item.goal}\n\nPassage: ${item.line}`;
		});
	});
	return { sheet: [instructions, ...parts].join('\n\n'), key };
}

const share = (part: number, whole: number) => whole ? part / whole : 0;

/** The keep rule, as the experiment file sets it. A goal with no line counts as offered and not covered. */
export function keyVerdict(sets: readonly KeySet[], key: Record<string, Item>, marks: readonly KeyMark[]) {
	const byItem = new Map(marks.map((mark) => [mark.item, mark]));
	const unread = Object.keys(key).filter((item) => typeof byItem.get(item)?.covered !== 'boolean' || typeof byItem.get(item)?.main !== 'boolean');
	if (unread.length || byItem.size !== marks.length || marks.some(({ item }) => !key[item])) throw new Error(`Every item needs one mark. Wrong or missing: ${unread.join(', ') || 'one is named twice or unknown'}.`);
	const counts = (version: KeyVersion, without?: string) => {
		const own = sets.filter((set) => set.version === version && set.page !== without);
		const read = Object.entries(key).filter(([, item]) => item.version === version && item.page !== without).map(([item, { page, run }]) => ({ ...byItem.get(item)!, page, run }));
		const offered = own.reduce((sum, { goals }) => sum + goals.length, 0);
		const good = read.filter(({ covered, main }) => covered && main);
		return { reads: own.length, offered, covered: share(read.filter(({ covered }) => covered).length, offered), detail: share(read.filter(({ main }) => !main).length, offered),
			good: good.length, bare: own.filter((set) => !good.some(({ page, run }) => page === set.page && run === set.run)).length };
	};
	const today = counts('today');
	const covers = counts('covers');
	const gap = (without?: string) => counts('covers', without).covered - counts('today', without).covered;
	const lowestGap = Math.min(...keyPages.map((page) => gap(page)));
	const near = (value: number) => value + 1e-9;
	const rules = {
		'at least 85% covered': near(covers.covered) >= 0.85,
		'at least 15 points above today': near(gap()) >= 0.15,
		'at least 10 points above today with any one document left out': near(lowestGap) >= 0.1,
		'no fewer covered main-idea goals': covers.good >= today.good,
		'no more page reads left without one': covers.bare <= today.bare,
		'details at most 5 points more': covers.detail <= near(today.detail + 0.05),
	};
	return { today, covers, lowestGap, rules, keep: Object.values(rules).every(Boolean) };
}

/** The sets in a run's log. Refuses a run that is not whole. */
export function keySetsIn(log: string, runs = 2): KeySet[] {
	const sets = log.split('\n').flatMap((line) => { const at = line.indexOf('SET {'); return at < 0 ? [] : [JSON.parse(line.slice(at + 4)) as KeySet]; });
	const name = ({ page, run, version }: Pick<KeySet, 'page' | 'run' | 'version'>) => `${page} ${run} ${version}`;
	const whole = keyPages.flatMap((page) => Array.from({ length: runs }, (_, run) => keyVersions.map((version) => name({ page, run: run + 1, version }))).flat());
	if (sets.map(name).sort().join() !== whole.sort().join()) throw new Error('The run is incomplete, so the rule does not apply.');
	return sets;
}

async function main([command, log, folder, marks]: string[]) {
	if (!log || !folder || (command !== 'sheet' && !(command === 'score' && marks))) throw new Error('Use: sheet <run log> <folder>, or score <run log> <folder> <marks>.');
	const sets = keySetsIn(await readFile(log, 'utf8'));
	if (command === 'sheet') {
		const { sheet, key } = keySheet(sets);
		await writeFile(`${folder}/sheet.md`, sheet, { flag: 'wx' });
		await writeFile(`${folder}/key.json`, JSON.stringify(key, null, '\t'), { flag: 'wx' });
		return console.log(`${Object.keys(key).length} items.`);
	}
	const key = JSON.parse(await readFile(`${folder}/key.json`, 'utf8')) as Record<string, Item>;
	console.log(JSON.stringify(keyVerdict(sets, key, JSON.parse(await readFile(marks!, 'utf8')) as KeyMark[]), null, '\t'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
