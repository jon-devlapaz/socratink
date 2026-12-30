// Does the page line a suggested goal is marked against cover the whole goal? (experiments/2026-12-30-page-key.md)
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only page-key --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 2 --max-dollars 5
//   node evals/tutor/page-key.ts goals <run log> <folder>      goals.md for the blind reader, with no passage in it, and key.json to keep from them
//   node evals/tutor/page-key.ts passages <run log> <folder>   from the reader's goals.json: passages.md, for the second half of the read
//   node evals/tutor/page-key.ts person <run log> <folder>     from the reader's passages.json: person.md, the 20 items a person marks too
//   node evals/tutor/page-key.ts score <run log> <folder>      the keep rule, on goals.json, passages.json and person.json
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
/** The app gives up on a slower read (goals-route.ts), so its learner sees no goal. */
export const lateMs = 30_000;
/** The words on main before this experiment. */
const todayRule = 'For each goal also give "quote": one or two sentences from the document that teach it, copied exactly, character for character, 40 to 400 characters, no ellipsis.';

export type KeySet = { page: string; run: number; version: KeyVersion; outcome: 'read' | 'none' | 'threw' | 'late'; ms?: number; goals: { goal: string; line: string }[] };

/** One line a set goes to `print`, because the result file can't be downloaded from the cloud. */
export async function runKeys({ names, runs, sonnet, ledger, print }: { names: readonly string[]; runs: number; sonnet: ModelConfig; ledger?: ReturnType<typeof callLedger>;
	print: (line: string) => void }): Promise<KeySet[]> {
	const converse = converseWith(sonnet);
	const nothing = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
	const jobs = Array.from({ length: runs }, (_, run) => names.flatMap((page) => keyVersions.map((version) => ({ page, run: run + 1, version })))).flat();
	const sets: KeySet[] = [];
	let lost = false;
	const read = async (job: typeof jobs[number]): Promise<KeySet | undefined> => {
		const text = await readFile(new URL(`./pages/${job.page}.txt`, import.meta.url), 'utf8');
		const started = Date.now();
		let ms: number | undefined;
		const complete = async (prompt: string) => {
			if (!prompt.includes(quoteRule)) throw new Error('The goals prompt no longer holds the wording under test.');
			const content = job.version === 'today' ? prompt.replace(quoteRule, todayRule) : prompt;
			const reply = await converse({ messages: [{ role: 'user', content, timestamp: started }] }).catch((error: unknown) => {
				ledger?.ended(sonnet.modelId, nothing, 'broken');
				throw error;
			});
			ledger?.ended(sonnet.modelId, reply.usage, 'answered');
			ms = Date.now() - started;
			return reply.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('');
		};
		try {
			const goals = await goalLinesFrom(complete, text);
			if (ms! > lateMs) return { ...job, outcome: 'late', ms: ms!, goals: [] };
			// The route sends no line that is longer, and such a goal gets no written question.
			return { ...job, outcome: goals.length ? 'read' : 'none', ms: ms!, goals: goals.map(({ goal, line }) => ({ goal, line: line.length <= maxGoalLineLength ? line : '' })) };
		} catch (error) {
			print(`${job.page} run ${job.run} ${job.version}: ${(error as Error).message}`);
			return ms === undefined ? undefined : { ...job, outcome: 'threw', ms, goals: [] };
		}
	};
	await Promise.all(Array.from({ length: 4 }, async () => {
		for (let job = jobs.shift(); job && !lost; job = jobs.shift()) {
			// A provider that fails is asked once more. After that the run can't be judged, so it spends no more.
			const set = await read(job) ?? await read(job);
			if (!set) { lost = true; continue; }
			sets.push(set);
			print(`SET ${JSON.stringify(set)}`);
		}
	}));
	if (lost) print('INCOMPLETE: a page read got no reply twice, so the run stopped. Do not judge it.');
	return sets;
}

type Item = { page: string; version: KeyVersion; run: number; goal: string; line: string };
type Key = Record<string, Item>;
/** The first half of a read, from the document and the goal alone: what a full answer needs, and whether the goal is about a main idea. */
export type GoalMark = { item: string; needs: string; main: boolean };
/** The second half, once the passage is shown: whether it holds all of that, and whether it is a fair key. */
export type PassageMark = { item: string; covered: boolean; fair: boolean };

const goalsAsked = `# What would a full answer need?

Each item names a document and a goal a learner could take from it. The learner reads the document, and later answers the goal from memory. For each item, read the document and then:

- "needs": in a few words, each thing a full answer to the goal needs. Take them from the goal's own words and the document, and add nothing the goal does not ask for.
- "main": true if the goal goes after one of the document's main ideas, false if it is a detail.

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "needs": "why it melts; when it stops", "main": true}`;
const passagesAsked = `# Does the passage hold it?

The same items, now each with a passage of its document and what was said a full answer needs. For each item:

- "covered": true only if the passage supports every one of those things. If one is missing, it is false.
- "fair": false if the goal's own words already give the passage's answer away, or if the document rejects or corrects what the passage says. Otherwise true.

Not covered: the goal is "Explain why salt melts ice on roads, and when it stops working", and the passage says only "Below about minus fifteen degrees, road salt has little effect." It has the second thing and not the first.
Covered: the goal is "Explain why thunder comes after lightning", and the passage says "Light reaches us almost at once, while sound takes about three seconds a kilometre, so we hear the strike after we see it."

Answer with one JSON array and nothing else, one entry an item: {"item": "1", "covered": false, "fair": true}`;

/** Every goal, in an order of its own within each document. Nothing on the sheet says which version wrote it, and no passage is on it. */
export function goalSheet(sets: readonly KeySet[], random: () => number = Math.random): { sheet: string; key: Key } {
	const key: Key = {};
	const parts = keyPages.flatMap((page) => {
		const items = sets.filter((set) => set.page === page).flatMap(({ version, run, goals }) => goals.map((goal) => ({ page, version, run, ...goal })));
		return items.map((item) => [random(), item] as const).sort(([a], [b]) => a - b).map(([, item]) => {
			const number = String(Object.keys(key).length + 1);
			key[number] = item;
			return `## Item ${number}\nDocument: evals/tutor/pages/${page}.txt\n\nGoal: ${item.goal}`;
		});
	});
	return { sheet: [goalsAsked, ...parts].join('\n\n'), key };
}

/** The items whose goal has a passage, or the ones named. */
export function passageSheet(key: Key, goals: readonly GoalMark[], items = withLine(key)): string {
	const needs = marksOf(goals, Object.keys(key), ({ needs, main }) => typeof needs === 'string' && needs.trim() !== '' && typeof main === 'boolean');
	return [passagesAsked, ...items.map((item) => `## Item ${item}\nDocument: evals/tutor/pages/${key[item]!.page}.txt\n\nGoal: ${key[item]!.goal}\n\nA full answer needs: ${needs.get(item)!.needs}\n\nPassage: ${key[item]!.line}`)].join('\n\n');
}

const withLine = (key: Key) => Object.keys(key).filter((item) => key[item]!.line);
const share = (part: number, whole: number) => whole ? part / whole : 0;

/** The marks by item. Every item needs one whole mark. */
function marksOf<Mark extends { item: string }>(marks: readonly Mark[], items: readonly string[], whole: (mark: Mark) => boolean): Map<string, Mark> {
	const found = new Map(marks.map((mark) => [mark.item, mark]));
	const wrong = items.filter((item) => { const mark = found.get(item); return !mark || !whole(mark); });
	if (wrong.length || found.size !== marks.length || marks.some(({ item }) => !items.includes(item))) throw new Error(`Every item needs one whole mark. Wrong or missing: ${wrong.join(', ') || 'one is named twice or unknown'}.`);
	return found;
}
const passageMarks = (key: Key, marks: readonly PassageMark[], items = withLine(key)) => marksOf(marks, items, ({ covered, fair }) => typeof covered === 'boolean' && typeof fair === 'boolean');

const forPerson = 20;
/** The items a person marks too: half that the reader called not covered, as saying "covered" to all of them could agree by luck. */
export function personItems(key: Key, marks: readonly PassageMark[], random: () => number = Math.random): string[] {
	const read = passageMarks(key, marks);
	const mixed = (items: string[]) => items.map((item) => [random(), item] as const).sort(([a], [b]) => a - b).map(([, item]) => item);
	const missed = mixed(withLine(key).filter((item) => !read.get(item)!.covered)).slice(0, forPerson / 2);
	return mixed([...missed, ...mixed(withLine(key).filter((item) => read.get(item)!.covered)).slice(0, forPerson - missed.length)]);
}

/** The keep rule, as the experiment file sets it. A goal with no line counts as offered and not covered. With too few goals, or with no person
 * who agrees with the reader, it decides nothing. */
export function keyVerdict(sets: readonly KeySet[], key: Key, goals: readonly GoalMark[], passages: readonly PassageMark[], person: readonly PassageMark[] = []) {
	const first = marksOf(goals, Object.keys(key), ({ main }) => typeof main === 'boolean');
	const second = passageMarks(key, passages);
	const counts = (version: KeyVersion, only: (page: string) => boolean = () => true) => {
		const own = sets.filter((set) => set.version === version && only(set.page));
		const items = Object.entries(key).filter(([, item]) => item.version === version && only(item.page)).map(([item, { page, run }]) => ({ page, run, main: first.get(item)!.main, ...(second.get(item) ?? { covered: false, fair: true }) }));
		const good = items.filter(({ covered, main, fair }) => covered && main && fair);
		return { offered: items.length, noLine: Object.values(key).filter((item) => item.version === version && only(item.page) && !item.line).length,
			covered: share(items.filter(({ covered, fair }) => covered && fair).length, items.length), detail: share(items.filter(({ main }) => !main).length, items.length),
			unfair: share(items.filter(({ fair }) => !fair).length, items.length), good: good.length,
			bare: own.filter((set) => !good.some(({ page, run }) => page === set.page && run === set.run)).length,
			ended: Object.fromEntries(['read', 'none', 'threw', 'late'].map((outcome) => [outcome, own.filter((set) => set.outcome === outcome).length])) };
	};
	const today = counts('today');
	const covers = counts('covers');
	const gap = (only?: (page: string) => boolean) => counts('covers', only).covered - counts('today', only).covered;
	const pages = Object.fromEntries(keyPages.map((page) => [page, { today: counts('today', (name) => name === page), covers: counts('covers', (name) => name === page) }]));
	const lowestGap = Math.min(...keyPages.map((page) => gap((name) => name !== page)));
	const near = (value: number) => value + 1e-9;

	const asked = person.map(({ item }) => item);
	const own = passageMarks(key, person, asked);
	const same = asked.filter((item) => own.get(item)!.covered === second.get(item)?.covered).length;
	const missed = asked.filter((item) => second.get(item)?.covered === false);
	const sameMissed = missed.filter((item) => !own.get(item)!.covered).length;
	const enoughMissed = Math.min(forPerson / 2, withLine(key).filter((item) => !second.get(item)!.covered).length);
	const undecided = [
		...(today.offered < 40 || covers.offered < 40 ? ['a version offered fewer than 40 goals'] : []),
		...(Object.values(pages).filter((page) => page.today.offered && page.covers.offered).length < 8 ? ['fewer than 8 documents have goals from both versions'] : []),
		...(asked.length < forPerson || missed.length < enoughMissed ? [`a person has not marked ${forPerson} items, ${enoughMissed} of them ones the reader called not covered`] : []),
		...(asked.length && same < 0.8 * asked.length ? ['the person and the reader agree on fewer than 16 of 20'] : []),
		...(missed.length && sameMissed < 0.7 * missed.length ? ['they agree on fewer than 7 in 10 of the ones not covered'] : []),
	];
	const rules = {
		'at least 85% covered': near(covers.covered) >= 0.85,
		'at least 15 points above today': near(gap()) >= 0.15,
		'at least 10 points above today with any one document left out': near(lowestGap) >= 0.1,
		'no fewer covered main-idea goals': covers.good >= today.good,
		'no more page reads left without one': covers.bare <= today.bare,
		'details at most 5 points more': covers.detail <= near(today.detail + 0.05),
		'unfair keys at most 5 points more': covers.unfair <= near(today.unfair + 0.05),
	};
	return { verdict: undecided.length ? 'decides nothing' as const : Object.values(rules).every(Boolean) ? 'keep' as const : 'drop' as const,
		undecided, rules, today, covers, lowestGap, person: { asked: asked.length, same, missed: missed.length, sameMissed }, pages };
}

/** The sets in a run's log. Refuses a run that is not whole. */
export function keySetsIn(log: string, runs = 2): KeySet[] {
	const sets = log.split('\n').flatMap((line) => { const at = line.indexOf('SET {'); return at < 0 ? [] : [JSON.parse(line.slice(at + 4)) as KeySet]; });
	const name = ({ page, run, version }: Pick<KeySet, 'page' | 'run' | 'version'>) => `${page} ${run} ${version}`;
	const whole = keyPages.flatMap((page) => Array.from({ length: runs }, (_, run) => keyVersions.map((version) => name({ page, run: run + 1, version }))).flat());
	if (sets.map(name).sort().join() !== whole.sort().join()) throw new Error('The run is incomplete, so the rule does not apply.');
	return sets;
}

async function main([command, log, folder]: string[]) {
	if (!log || !folder || !['goals', 'passages', 'person', 'score'].includes(command!)) throw new Error('Use: goals, passages, person or score, then <run log> <folder>.');
	const sets = keySetsIn(await readFile(log, 'utf8'));
	const write = (name: string, words: string) => writeFile(`${folder}/${name}`, words, { flag: 'wx' });
	const json = async <Value>(name: string) => JSON.parse(await readFile(`${folder}/${name}`, 'utf8')) as Value;
	if (command === 'goals') {
		const { sheet, key } = goalSheet(sets);
		await write('goals.md', sheet);
		return write('key.json', JSON.stringify(key, null, '\t'));
	}
	const key = await json<Key>('key.json');
	const goals = await json<GoalMark[]>('goals.json');
	if (command === 'passages') return write('passages.md', passageSheet(key, goals));
	const passages = await json<PassageMark[]>('passages.json');
	if (command === 'person') return write('person.md', passageSheet(key, goals, personItems(key, passages)));
	console.log(JSON.stringify(keyVerdict(sets, key, goals, passages, await json<PassageMark[]>('person.json')), null, '\t'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
