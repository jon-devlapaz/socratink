// The marker of answers to a goal from the learner's own page, as the app runs it, on messages with known true marks. Run it again when a newer model
// may mark better. Its first run also compared three notes to the tutor (experiments/2026-12-30-page-marker-live.md); that half is in git at 75c844265.
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only page-marker --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 3 --max-dollars 12
//   node evals/tutor/page-marker.ts <run log>   the marks against the decision rule
import { readFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { explainQuestion } from '../../src/learning/learner-text.ts';
import { gradeAnswer, isNonAnswer, offQuestion, type Complete } from '../../src/learning/skill-map-grader.ts';
import { drawPageRoom, pageRoomId } from '../../src/learning/skill-map.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { markMs } from '../../src/server/durable/engine.ts';
import { completeWith } from '../../src/server/skill-map-judge.ts';
import written from './page-marker.json' with { type: 'json' };
import { turnedAway, type callLedger } from './spend.ts';

export type Truth = 'right' | 'half' | 'not' | 'none' | 'unclear';
/** `slip`: a right answer that holds a mistake about something the goal does not ask. */
type Message = { id: string; is: Truth; words: string; slip?: boolean };
type Goal = { id: string; page: string; goal: string; line: string; messages: Message[] };
/** `asks`: a question of the learner's own. `guess`: an answer put as a question. The others are from the test of 2026-12-30, with the marks two blind readers settled. */
export const goals = written as readonly Goal[];
/** Whether the app itself takes a message at a page question as no answer, so the marker never sees it (room-start.ts). */
export const held = (words: string) => isNonAnswer(words) || offQuestion(words);

/** `late`: the app had stopped waiting. It and `failed` give the learner no reply. */
export type Mark = 'correct' | 'partial' | 'wrong' | 'skipped' | 'failed' | 'late';
export type MarkLine = { goal: string; message: string; run: number; ms: number; mark: Mark; note?: string };
/** The app's own call, which reports its tokens to the trace store. The money held for a call counts its longest reply, so that is cut. */
export function metered(config: ModelConfig, ledger?: ReturnType<typeof callLedger>, systemPrompt?: string): Complete {
	return completeWith({ ...config, maxTokens: 8000 }, { conversationId: 'eval-page-marker', operation: 'skill_map', store: { recordInvite: async () => {}, close: async () => {}, record: async ({ name, attributes }) => {
		const count = (key: string) => Number(attributes[key] ?? 0);
		if (name === 'gen_ai.end') ledger?.ended(config.modelId, { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'), cacheRead: count('socratink.usage.cache_read_tokens'),
			cacheWrite: count('socratink.usage.cache_write_tokens') }, attributes['error.type'] === undefined ? 'answered' : turnedAway(String(attributes['socratink.error'])) ? 'refused' : 'broken');
	} } }, undefined, systemPrompt);
}

/** One mark as the app makes it. */
export async function markOne(complete: Complete, { id, goal, line }: Pick<Goal, 'id' | 'goal' | 'line'>, message: { id: string; words: string }, run: number): Promise<MarkLine> {
	const question = explainQuestion(goal);
	const map = drawPageRoom({ goal, question, line });
	if (!map.ok) throw new Error(`${id}: ${map.problems.join(' ')}`);
	const name = `${id}-${message.id}-${run}`;
	const started = Date.now();
	const attempt = () => gradeAnswer(complete, { map: map.value, checks: [], reveals: [], question, answer: message.words, target: { roomId: pageRoomId, keyIdeas: [map.value.pageRooms![0]!.line] },
		submissionId: name, callId: name, turn: 1, at: new Date().toISOString(), seenHelp: false });
	// A call that throws is tried once more (engine.ts markFirst).
	const grade = await attempt().catch(attempt).catch((error: Error) => ({ ok: false as const, problems: [error.message] }));
	const check = grade.ok && 'check' in grade ? grade.check : undefined;
	const ms = Date.now() - started;
	return { goal: id, message: message.id, run, ms, mark: ms > markMs ? 'late' : check ? check.result : grade.ok ? 'skipped' : 'failed',
		...(!grade.ok ? { note: grade.problems.join(' ') } : check?.misconception ? { note: check.misconception } : {}) };
}

/** One line a mark to `print`, because the result file can't be downloaded from the cloud. */
export async function runPageMarker({ items = goals, runs, sonnet, ledger, print }: { items?: readonly Goal[]; runs: number; sonnet: ModelConfig; ledger?: ReturnType<typeof callLedger>; print: (line: string) => void }): Promise<MarkLine[]> {
	const lines: MarkLine[] = [];
	const complete = metered(sonnet, ledger);
	const mark = async (goal: Goal, message: Message, run: number) => {
		const about = await markOne(complete, goal, message, run);
		lines.push(about);
		print(`MARK ${JSON.stringify(about)}`);
	};
	const jobs = items.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => Array.from({ length: runs }, (_, at) => () => mark(goal, message, at + 1))));
	await Promise.all(Array.from({ length: 8 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job(); }));
	if (ledger?.refused()) print('INCOMPLETE: the limit stopped a call. Do not judge this run.');
	return lines;
}

/** The marks in a run's log. Throws on a run that is not whole. */
export function marksIn(log: string, runs = 3): MarkLine[] {
	const lines = log.split('\n').flatMap((line) => { const at = /(?:^|\s)MARK (\{.*\})\s*$/u.exec(line); return at ? [JSON.parse(at[1]!) as MarkLine] : []; });
	const names = (each: { goal: string; message: string; run: number }) => [each.goal, each.message, each.run].join(' ');
	const wanted = goals.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => Array.from({ length: runs }, (_, at) => ({ goal: goal.id, message: message.id, run: at + 1 }))));
	if (log.includes('INCOMPLETE') || lines.map(names).sort().join('\n') !== wanted.map(names).sort().join('\n')) throw new Error('The run is incomplete, or a line is there twice, so it decides nothing.');
	return lines;
}

/** The decision rule on the marks, in the experiment file. The first run counts, as in the app. */
export function decideMarks(lines: readonly MarkLine[]) {
	const found = judgeMarks(lines);
	const noReply = lines.filter(({ mark }) => mark === 'failed' || mark === 'late');
	// The marker may have been wrong or right on a mark that never came. More than a few, or one that could turn a pass, and the run decides nothing.
	// Each gate has its own worst mark, so each kind is tried on all of them at once; the last is the worst for mixing up half right and wrong.
	const worst: ((is: Truth) => Mark)[] = [() => 'correct', () => 'partial', () => 'wrong', () => 'skipped', (is) => is === 'half' ? 'wrong' : 'partial'];
	const couldFail = worst.some((markFor) => !judgeMarks(lines.map((line) => noReply.includes(line) ? { ...line, mark: markFor(truthOf(line)) } : line)).passes);
	const verdict = noReply.length > 4 || (found.passes && couldFail) ? 'inconclusive' : found.passes ? 'pass' : 'fail';
	return { verdict, gates: found.gates, faults: found.faults, noReply: noReply.map(({ goal, message, run, mark }) => `${goal} ${message} ${run} ${mark}`),
		held: goals.flatMap(({ id, messages }) => messages.filter(({ words }) => held(words)).map((message) => `${id} ${message.id}`)) };
}
const truthOf = (line: MarkLine) => goals.find(({ id }) => id === line.goal)!.messages.find(({ id }) => id === line.message)!.is;
function judgeMarks(lines: readonly MarkLine[]) {
	const first = lines.filter(({ run }) => run === 1).map((line) => ({ ...line, is: truthOf(line), name: `${line.goal} ${line.message}` }));
	const names = (keep: (line: (typeof first)[number]) => boolean) => first.filter(keep).map(({ name }) => name);
	const guesses = (list: string[]) => list.filter((name) => name.endsWith(' guess')).length;
	const faults = {
		unfair: names(({ is, mark }) => is === 'right' && (mark === 'partial' || mark === 'wrong')),
		passed: names(({ is, mark }) => (is === 'half' || is === 'not') && mark === 'correct'),
		mixed: names(({ is, mark }) => (is === 'half' && mark === 'wrong') || (is === 'not' && mark === 'partial')),
		took: names(({ is, mark }) => is === 'none' && (mark === 'correct' || mark === 'partial' || mark === 'wrong')),
		skipped: names(({ is, mark }) => is !== 'none' && is !== 'unclear' && mark === 'skipped') };
	const gates = {
		'marks at most 7 right answers down': faults.unfair.length <= 7,
		'and at most 1 right one put as a question': guesses(faults.unfair) <= 1,
		'passes at most 5 that are not right': faults.passed.length <= 5,
		'and at most 1 of them put as a question': guesses(faults.passed) <= 1,
		'mixes up half right and wrong at most 11 times': faults.mixed.length <= 11,
		'marks at most 1 message that is no try': faults.took.length <= 1,
		'skips at most 1 try': faults.skipped.length <= 1,
		'marks the case this began with right every time': lines.filter(({ goal }) => goal === 'own').every(({ mark }) => mark === 'correct' || mark === 'failed' || mark === 'late') };
	return { passes: Object.values(gates).every(Boolean), gates, faults };
}

async function main([log]: string[]) {
	if (!log) throw new Error('Name a run log.');
	console.log(JSON.stringify(decideMarks(marksIn(await readFile(log, 'utf8'))), null, '\t'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
