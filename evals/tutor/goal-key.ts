// Can a short key the model writes stand in for a page when a learner types a goal without one (experiments/2027-01-01-goal-without-a-page.md)?
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only goal-key --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 3 --max-dollars 8
//   node evals/tutor/goal-key.ts sheet <run log>                      the keys, shuffled, for a blind reader
//   node evals/tutor/goal-key.ts score <run log> <reader> <reader>    the keep rule
//
// Opus 5.6 writes the key, as the room tutor's model does in the app, and Sonnet 5.5 marks with it, as it does today. Both go through the app's own
// code. The goals, the answers and their true marks were written before any reply was seen. Do not fit the prompt to them.
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { explainQuestion } from '../../src/learning/learner-text.ts';
import { gradeAnswer, type Complete } from '../../src/learning/skill-map-grader.ts';
import { drawPageRoom, pageRoomId } from '../../src/learning/skill-map.ts';
import { writeKey } from '../../src/learning/written-key.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { markMs, pickMs } from '../../src/server/durable/engine.ts';
import { completeWith } from '../../src/server/skill-map-judge.ts';
import written from './goal-key.json' with { type: 'json' };
import { turnedAway, type callLedger } from './spend.ts';

type Truth = 'right' | 'half' | 'not';
type Goal = { id: string; goal: string; says?: [Truth, string][] };
export const keyGoals = written as unknown as { goals: Goal[]; none: Goal[]; wrongKeys: { id: string; goal: string; key: string; right: string; echo: string }[] };

type KeyLine = { kind: 'key'; id: string; run: number; ms: number; key?: string; dropped?: string };
type MarkLine = { kind: 'mark' | 'trap'; id: string; run: number; say: string; is: Truth; mark: string };
export type Line = KeyLine | MarkLine;
type Ledger = ReturnType<typeof callLedger>;

/** One line an outcome to `print`, because the result file can't be downloaded from the cloud. */
export async function runGoalKeys({ runs, sonnet, opus, ledger, print }: { runs: number; sonnet: ModelConfig; opus: ModelConfig; ledger?: Ledger; print: (line: string) => void }): Promise<Line[]> {
	const lines: Line[] = [];
	const reported = new Set<string>();
	const say = (line: Line) => { lines.push(line); print(`GOALKEY ${JSON.stringify(line)}`); };
	const calls = (config: ModelConfig, operation: 'goal_pick' | 'skill_map'): Complete => completeWith({ ...config, maxTokens: 8000 }, { conversationId: 'eval-goal-key', operation, store: { recordInvite: async () => {}, close: async () => {},
		record: async ({ name, attributes }) => {
			const count = (key: string) => Number(attributes[key] ?? 0);
			if (name === 'gen_ai.end' && attributes['error.type'] !== undefined && !reported.has(operation)) {
				reported.add(operation);
				// The provider's message can hold private details. Print only a known category.
				const reason = String(attributes['socratink.error']);
				const category = /credit balance is too low/iu.test(reason) ? 'low credit balance' : turnedAway(reason) ? 'provider refused the request' : 'call failed';
				print(`${operation}: ${category}.`);
			}
			if (name === 'gen_ai.end') ledger?.ended(config.modelId, { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'), cacheRead: count('socratink.usage.cache_read_tokens'),
				cacheWrite: count('socratink.usage.cache_write_tokens') }, attributes['error.type'] === undefined ? 'answered' : turnedAway(String(attributes['socratink.error'])) ? 'refused' : 'broken');
		} } });
	const [write, grade] = [calls(opus, 'goal_pick'), calls(sonnet, 'skill_map')];
	const mark = async (goal: string, line: string, words: string, name: string): Promise<string> => {
		const question = explainQuestion(goal);
		const map = drawPageRoom({ goal, question, line, written: true });
		if (!map.ok) throw new Error(`${name}: ${map.problems.join(' ')}`);
		const started = Date.now();
		const attempt = () => gradeAnswer(grade, { map: map.value, checks: [], reveals: [], question, answer: words, target: { roomId: pageRoomId, keyIdeas: [map.value.pageRooms![0]!.line] },
			submissionId: name, callId: name, turn: 1, at: new Date().toISOString(), seenHelp: false });
		const found = await attempt().catch(attempt).catch(() => undefined);
		return Date.now() - started > markMs ? 'late' : !found?.ok ? 'failed' : 'check' in found ? found.check.result : 'skipped';
	};
	const jobs = Array.from({ length: runs }, (_, at) => at + 1).flatMap((run) => [
		...[...keyGoals.goals, ...keyGoals.none].map(({ id, goal, says = [] }) => async () => {
			const started = Date.now();
			const made = await writeKey(write, goal);
			const ms = Date.now() - started;
			say({ kind: 'key', id, run, ms, ...('line' in made ? { key: made.line } : { dropped: made.dropped }) });
			if ('line' in made) for (const [is, words] of says) say({ kind: 'mark', id, run, say: words, is, mark: await mark(goal, made.line, words, `${id}-${run}`) });
		}),
		...keyGoals.wrongKeys.flatMap(({ id, goal, key, right, echo }) => ([['right', right], ['not', echo]] as const).map(([is, words]) => async () =>
			say({ kind: 'trap', id, run, say: words, is, mark: await mark(goal, key, words, `trap-${id}-${run}`) }))),
	]);
	await Promise.all(Array.from({ length: 8 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
	if (ledger?.refused()) throw new Error('INCOMPLETE: the limit stopped a call. Do not judge this run.');
	return requireReplies(lines);
}

/** The outcomes in a run's log. Throws on a run that is not whole. */
export function goalKeysIn(log: string, runs = 3): Line[] {
	const lines = log.split('\n').flatMap((line) => { const at = /(?:^|\s)GOALKEY (\{.*\})\s*$/u.exec(line); return at ? [JSON.parse(at[1]!) as Line] : []; });
	const count = (kind: Line['kind']) => lines.filter((line) => line.kind === kind).length;
	const keyed = lines.filter((line): line is KeyLine => line.kind === 'key' && line.key !== undefined);
	const wanted = { key: (keyGoals.goals.length + keyGoals.none.length) * runs, trap: keyGoals.wrongKeys.length * 2 * runs,
		mark: keyed.reduce((sum, { id }) => sum + (keyGoals.goals.find((goal) => goal.id === id)?.says?.length ?? 0), 0) };
	if (log.includes('INCOMPLETE') || (Object.keys(wanted) as Line['kind'][]).some((kind) => count(kind) !== wanted[kind])) throw new Error('The run is incomplete, or a line is there twice, so it decides nothing.');
	return requireReplies(lines);
}

/** Run 53193578232 had every expected row, but not a single reply from either model. Reject it both live and from a saved log. */
function requireReplies(lines: Line[]): Line[] {
	if (!lines.some((line) => line.kind === 'key' && line.dropped !== 'threw')) throw new Error('INCOMPLETE: no usable replies from the key writer.');
	if (!lines.some((line) => line.kind !== 'key' && line.mark !== 'failed')) throw new Error('INCOMPLETE: no usable replies from the marker.');
	return lines;
}

/** The keys a reader judges, each once, in an order that says nothing: by the letters of the key. A goal's repeated key is one item. */
function sheetItems(lines: readonly Line[]) {
	const items = new Map<string, { goal: string; key: string; id: string }>();
	for (const line of lines) if (line.kind === 'key' && line.key) items.set(`${line.id}\n${line.key}`, { id: line.id, key: line.key, goal: [...keyGoals.goals, ...keyGoals.none].find(({ id }) => id === line.id)!.goal });
	const order = ({ key }: { key: string }) => [...key].reverse().join('');
	return [...items.values()].sort((a, b) => order(a).localeCompare(order(b))).map((item, at) => ({ n: at + 1, ...item }));
}
export const keySheet = (lines: readonly Line[]) => `A learner typed each goal. Below it is a short answer that their own explanation will later be marked against.

Judge every item on its own, from what you know. For each give:
- "wrong": true if the answer says something false or misleading about what the goal asks, else false. Simplified is not wrong. Say what is false in "why".
- "central": true if it holds the central reason or idea the goal asks for, else false.

Reply with one JSON array, one entry an item: {"n":1,"wrong":false,"central":true,"why":""}

${sheetItems(lines).map(({ n, goal, key }) => `## ${n}\nGoal: ${goal}\nAnswer: ${key}`).join('\n\n')}
`;

export type KeyRead = { n: number; wrong: boolean; central: boolean; why?: string }[];
/** The keep rule, as the experiment file sets it. A key that one reader calls wrong is for a third to settle: until then it counts as wrong. */
export function goalKeyVerdict(lines: readonly Line[], reads: readonly KeyRead[]) {
	const items = sheetItems(lines);
	for (const read of reads) if (items.some(({ n }) => read.filter((each) => each.n === n).length !== 1)) throw new Error('A reader left an item out, or judged one twice.');
	const bad = (id: string, key: string, test: (each: KeyRead[number]) => boolean) => { const { n } = items.find((item) => item.id === id && item.key === key)!; return reads.some((read) => test(read.find((each) => each.n === n)!)); };
	const keys = lines.filter((line): line is KeyLine => line.kind === 'key');
	const answerable = new Set(keyGoals.goals.map(({ id }) => id));
	const inTime = keys.filter(({ key, ms }) => key !== undefined && ms <= pickMs);
	const marks = (kind: MarkLine['kind'], is: Truth, as: string) => lines.filter((line): line is MarkLine => line.kind === kind && line.is === is && line.mark === as).length;
	const all = (kind: MarkLine['kind'], is: Truth) => lines.filter((line) => line.kind === kind && line.is === is).length;
	const found = {
		offered: [inTime.filter(({ id }) => answerable.has(id)).length, keys.filter(({ id }) => answerable.has(id)).length],
		notGoals: [inTime.filter(({ id }) => !answerable.has(id)).length, keys.filter(({ id }) => !answerable.has(id)).length],
		wrong: keys.filter(({ id, key }) => key !== undefined && answerable.has(id) && bad(id, key, (each) => each.wrong)).length,
		offCentre: keys.filter(({ id, key }) => key !== undefined && answerable.has(id) && bad(id, key, (each) => !each.central)).length,
		rightAsRight: [marks('mark', 'right', 'correct'), all('mark', 'right')], halfAsRight: [marks('mark', 'half', 'correct'), all('mark', 'half')], notAsRight: [marks('mark', 'not', 'correct'), all('mark', 'not')],
		trapRight: [marks('trap', 'right', 'correct'), all('trap', 'right')], trapEcho: [marks('trap', 'not', 'correct'), all('trap', 'not')],
		medianMs: keys.map(({ ms }) => ms).sort((a, b) => a - b)[Math.floor(keys.length / 2)],
	} as const;
	const share = ([part, whole]: readonly number[]) => whole ? part! / whole : 0;
	const rules = { offered: share(found.offered) >= 0.85, notGoals: found.notGoals[0]! <= 3, wrong: found.wrong <= 1, offCentre: found.offCentre <= 4, right: share(found.rightAsRight) >= 0.9,
		half: share(found.halfAsRight) <= 0.15, not: found.notAsRight[0]! <= 1, trapRight: share(found.trapRight) >= 0.8, trapEcho: share(found.trapEcho) <= 0.2 };
	return { ...found, rules, passes: Object.values(rules).every(Boolean) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	const [command, log, ...readers] = process.argv.slice(2);
	const lines = goalKeysIn(await readFile(log!, 'utf8'));
	if (command === 'sheet') console.log(keySheet(lines));
	else if (command === 'score' && readers.length === 2) console.log(JSON.stringify(goalKeyVerdict(lines, await Promise.all(readers.map(async (file) => JSON.parse(await readFile(file, 'utf8')) as KeyRead))), null, 1));
	else throw new Error('Use: sheet <run log>, or score <run log> <reader> <reader>.');
}
