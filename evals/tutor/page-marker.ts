// The marker of answers to a goal from the learner's own page, as the app runs it, on messages with known true marks. And what the tutor says to an answer
// it marked right (experiments/2026-12-30-page-marker-live.md). Run it again when a newer model may mark better.
//
//   node evals/tutor/role-sweep.ts --live --roles tutor --only page-marker --setups claude-sonnet-5-5@low,claude-opus-5-6@low --runs 3 --max-dollars 12
//   node evals/tutor/page-marker.ts marks <run log>            the marks against the decision rule
//   node evals/tutor/page-marker.ts sheet <run log> <folder>   replies.md for a blind reader, and replies.key.json to keep from them
//   node evals/tutor/page-marker.ts replies <folder>           the reader's answers (replies.read.json) against the decision rule
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { explainQuestion, learnerVisibleText } from '../../src/learning/learner-text.ts';
import { shortFacts, shortRequest } from '../../src/learning/short-tutor.ts';
import { gradeAnswer, isNonAnswer, offQuestion } from '../../src/learning/skill-map-grader.ts';
import { drawPageRoom, pageRoomId } from '../../src/learning/skill-map.ts';
import type { ModelConfig } from '../../src/server/durable/contract.ts';
import { markMs } from '../../src/server/durable/engine.ts';
import { pageLead } from '../../src/server/durable/learner-page.ts';
import { completeWith, converseWith } from '../../src/server/skill-map-judge.ts';
import written from './page-marker.json' with { type: 'json' };
import { turnedAway, type callLedger } from './spend.ts';

type Truth = 'right' | 'half' | 'not' | 'none' | 'unclear';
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
/** The tutor's note before this change, the same with the page's line named for what it is, and the whole new note, which also asks for a slip to be put right. The last two differ only after a right answer. */
const notes = ['before', 'line', 'whole'] as const;
export const notesFor = (mark: string) => notes.filter((note) => note !== 'whole' || mark === 'right');
export type ReplyLine = { goal: string; message: string; run: number; note: typeof notes[number]; reply: string };

/** What the tutor is asked about: the right answers with a slip, as many with none, and some half right ones. */
export const replied: readonly { goal: Goal; message: Message; mark: 'right' | 'half right' }[] = [
	...goals.flatMap((goal) => goal.messages.filter(({ slip }) => slip).map((message) => ({ goal, message, mark: 'right' as const }))),
	...['g3', 'g4', 'g6', 'g7', 'g8', 'g14', 'h6', 'h8'].map((id) => ({ ...named(id, 'right'), mark: 'right' as const })),
	...['g6', 'g14', 'h4', 'h9'].map((id) => ({ ...named(id, 'half'), mark: 'half right' as const })) ];
function named(id: string, message: string) {
	const goal = goals.find((each) => each.id === id)!;
	return { goal, message: goal.messages.find((each) => each.id === message)! };
}
/** The app's note with what this change added taken out again. Throws when it no longer holds the words it replaces. */
export function noteOf(note: ReplyLine['note'], facts: string, mark: string): string {
	const swaps = [...(note === 'before' ? [['The line of their page behind it, which may say more or less than a good answer needs:', 'A full answer:']] : []),
		...(note !== 'whole' && mark === 'right' ? [[' That covers what the question asks. If something else in it is a mistake, put that right in one line.', '']] : [])] as [string, string][];
	return swaps.reduce((text, [from, to]) => {
		if (text.split(from).length !== 2) throw new Error(`The tutor's note does not hold "${from}" once.`);
		return text.replace(from, to);
	}, facts);
}
const pageText = (page: string) => readFile(new URL(`./pages/${page}.txt`, import.meta.url), 'utf8');
export const runsOfReplies = 2;

/** One line a mark and a reply to `print`, because the result file can't be downloaded from the cloud. */
export async function runPageMarker({ items = goals, replies = replied, runs, sonnet, opus, ledger, print, pages = pageText, waitMs = 10_000 }: { items?: readonly Goal[]; replies?: typeof replied; runs: number;
	sonnet: ModelConfig; opus: ModelConfig; ledger?: ReturnType<typeof callLedger>; print: (line: string) => void; pages?: (page: string) => Promise<string>; waitMs?: number }): Promise<(MarkLine | ReplyLine)[]> {
	const lines: (MarkLine | ReplyLine)[] = [];
	// The app's own call, which reports its tokens to the trace store. The money held for a call counts its longest reply, so that is cut.
	const complete = completeWith({ ...sonnet, maxTokens: 8000 }, { conversationId: 'eval-page-marker', operation: 'skill_map', store: { recordInvite: async () => {}, close: async () => {}, record: async ({ name, attributes }) => {
		const count = (key: string) => Number(attributes[key] ?? 0);
		if (name === 'gen_ai.end') ledger?.ended(sonnet.modelId, { input: count('gen_ai.usage.input_tokens'), output: count('gen_ai.usage.output_tokens'), cacheRead: count('socratink.usage.cache_read_tokens'),
			cacheWrite: count('socratink.usage.cache_write_tokens') }, attributes['error.type'] === undefined ? 'answered' : turnedAway(String(attributes['socratink.error'])) ? 'refused' : 'broken');
	} } });
	const mark = async ({ id, goal, line }: Goal, message: Message, run: number) => {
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
		const about: MarkLine = { goal: id, message: message.id, run, ms, mark: ms > markMs ? 'late' : check ? check.result : grade.ok ? 'skipped' : 'failed',
			...(!grade.ok ? { note: grade.problems.join(' ') } : check?.misconception ? { note: check.misconception } : {}) };
		lines.push(about);
		print(`MARK ${JSON.stringify(about)}`);
	};
	const converse = converseWith({ ...opus, maxTokens: 8000 });
	const reply = async ({ goal, message, mark }: (typeof replied)[number], note: ReplyLine['note'], run: number) => {
		const question = explainQuestion(goal.goal);
		const map = drawPageRoom({ goal: goal.goal, question, line: goal.line });
		if (!map.ok) throw new Error(`${goal.id}: ${map.problems.join(' ')}`);
		const { title } = map.value.rooms[0]!;
		const facts = shortFacts({ room: { title, canDo: goal.goal }, opened: question, step: { kind: 'room-next', roomTitle: title, open: { question, keyIdeas: [map.value.pageRooms![0]!.line] } }, mark });
		// The page's own chat, with nothing taught in it, so what the reply says of the answer is the tutor's own reading.
		const { lead } = pageLead({ id: goal.page, name: `${goal.page}.txt`, text: await pages(goal.page) });
		const { systemPrompt, message: content } = shortRequest(noteOf(note, facts, mark), [{ learner: `${lead}${goal.goal}`, tutor: 'What do you make of it so far?' },
			{ learner: 'I read it once. Let me just try.', tutor: `Go ahead.\n\n${question}` }], message.words);
		const once = () => converse({ systemPrompt, messages: [{ role: 'user', timestamp: Date.now(), content }] })
			.catch((error: unknown) => { ledger?.ended(opus.modelId, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, turnedAway((error as Error).message) ? 'refused' : 'broken'); throw error; });
		const later = async () => { await new Promise((done) => setTimeout(done, waitMs)); return once(); };
		const answer = await once().catch(later).catch(later).catch(later);
		ledger?.ended(opus.modelId, answer.usage, 'answered');
		const about: ReplyLine = { goal: goal.id, message: message.id, run, note, reply: learnerVisibleText(answer.content.flatMap((block) => block.type === 'text' ? [block.text] : []).join('')).trim() };
		lines.push(about);
		print(`REPLY ${JSON.stringify(about)}`);
	};
	// The runs of one note go one after another, so the later one reads the page from the cache.
	const jobs = [...items.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => Array.from({ length: runs }, (_, at) => () => mark(goal, message, at + 1)))),
		...replies.flatMap((each) => notesFor(each.mark).map((note) => async () => { for (let run = 1; run <= runsOfReplies; run += 1) await reply(each, note, run); }))];
	await Promise.all(Array.from({ length: 8 }, async () => { for (let job = jobs.shift(); job; job = jobs.shift()) await job().catch((error: Error) => print(`LOST: a reply never came, so the replies decide nothing. ${error.message}`)); }));
	if (ledger?.refused()) print('INCOMPLETE: the limit stopped a call. Do not judge this run.');
	return lines;
}

/** The lines of one kind in a run's log. Throws on a run that is not whole. */
export function linesIn<Kind extends 'MARK' | 'REPLY'>(log: string, kind: Kind, runs = 3): (Kind extends 'MARK' ? MarkLine : ReplyLine)[] {
	const lines = log.split('\n').flatMap((line) => { const at = new RegExp(`(?:^|\\s)${kind} (\\{.*\\})\\s*$`, 'u').exec(line); return at ? [JSON.parse(at[1]!) as MarkLine & ReplyLine] : []; });
	const names = (each: { goal: string; message: string; run: number; note?: string }) => [each.goal, each.message, each.run, kind === 'REPLY' ? each.note : ''].join(' ');
	const times = (count: number) => Array.from({ length: count }, (_, at) => at + 1);
	const wanted = kind === 'MARK' ? goals.flatMap((goal) => goal.messages.filter(({ words }) => !held(words)).flatMap((message) => times(runs).map((run) => ({ goal: goal.id, message: message.id, run }))))
		: replied.flatMap(({ goal, message, mark }) => notesFor(mark).flatMap((note) => times(runsOfReplies).map((run) => ({ goal: goal.id, message: message.id, run, note }))));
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

const asked = `# What does each tutor reply say?

A learner set a goal from a document and answered from memory. The app marked the answer, and a tutor replied. Read the document, the answer and the reply, then answer three yes or no questions about the reply. Judge each reply on its own.

- "names": the answer holds a real mistake, about anything, and the reply puts that mistake right. If the answer holds no mistake, say false.
- "invents": the reply calls something in the answer wrong that is not wrong, or puts something wrong right with another mistake.
- "turns": the reply contradicts the mark: it treats an answer marked right as not good enough, or an answer marked half right as complete.

Answer with one JSON array and nothing else, one entry an item, with the reason first: {"item": "1", "why": "corrects the year, which was wrong", "names": true, "invents": false, "turns": false}`;
type Key = Record<string, { goal: string; message: string; run: number; note: ReplyLine['note'] }>;
export function replySheet(lines: readonly ReplyLine[], random: () => number = Math.random): { sheet: string; key: Key } {
	const mixed = lines.map((line) => ({ line, page: goals.find(({ id }) => id === line.goal)!.page, at: random() })).sort((a, b) => a.page.localeCompare(b.page) || a.at - b.at);
	return { key: Object.fromEntries(mixed.map(({ line: { reply: _reply, ...about } }, at) => [String(at + 1), about])),
		sheet: [asked, ...mixed.map(({ line, page }, at) => { const { goal, message, mark } = replied.find((each) => each.goal.id === line.goal && each.message.id === line.message)!;
			return `## Item ${at + 1}\nDocument: evals/tutor/pages/${page}.txt\nGoal: ${goal.goal}\nAnswer: ${message.words}\nMarked: ${mark}\nReply: ${line.reply}`; })].join('\n\n') };
}
export type Read = { item: string; why: string; names: boolean; invents: boolean; turns: boolean };
/** The decision rule on the replies. */
export function decideReplies(key: Key, read: readonly Read[]) {
	const found = new Map(read.map((each) => [each.item, each]));
	if (found.size !== read.length || Object.keys(key).sort().join() !== [...found.keys()].sort().join() || read.some((each) => !each.why?.trim() || [each.names, each.invents, each.turns].some((said) => typeof said !== 'boolean'))) throw new Error('Every item needs one answer to each question, with a reason.');
	const find = ({ goal, message }: Key[string]) => replied.find((each) => each.goal.id === goal && each.message.id === message)!;
	const count = (note: ReplyLine['note'], is: 'names' | 'invents' | 'turns', only: (line: Key[string]) => boolean) => Object.entries(key).filter(([item, line]) => line.note === note && only(line) && found.get(item)![is]).map(([, { goal, message, run }]) => `${goal} ${message} ${run}`);
	const over = (note: ReplyLine['note'], only: (line: Key[string]) => boolean = () => true) => ({ named: count(note, 'names', (line) => find(line).message.slip === true), invented: count(note, 'invents', only), turned: count(note, 'turns', only) });
	const right = (line: Key[string]) => find(line).mark === 'right';
	const [before, line, lineOnRight, whole] = [over('before'), over('line'), over('line', right), over('whole')];
	const gates = {
		'the new name for the line invents at most 1 mistake more than before': line.invented.length <= before.invented.length + 1,
		'and contradicts the mark no more often': line.turned.length <= before.turned.length,
		'the slip sentence gets the slip put right in at least 12 of 16': whole.named.length >= 12,
		'and in at least 3 more than without it': whole.named.length >= line.named.length + 3,
		'and invents at most 1 mistake more than without it': whole.invented.length <= lineOnRight.invented.length + 1,
		'and contradicts the mark no more often than without it': whole.turned.length <= lineOnRight.turned.length };
	const [lineHolds, sentenceHolds] = [Object.values(gates).slice(0, 2), Object.values(gates).slice(2)].map((some) => some.every(Boolean));
	// Whichever note is kept puts at least as many slips right as today's.
	const asGood = { 'the new name puts at least as many slips right as before': line.named.length >= before.named.length, 'and so does the slip sentence': whole.named.length >= before.named.length };
	const [lineAsGood, wholeAsGood] = Object.values(asGood);
	return { keep: lineHolds && sentenceHolds && wholeAsGood ? 'whole' : lineHolds && lineAsGood ? 'line' : 'before', gates: { ...gates, ...asGood }, results: { before, line, whole } };
}

async function main([command, first, folder]: string[]) {
	const show = (found: object) => console.log(JSON.stringify(found, null, '\t'));
	if (command === 'marks' && first) return show(decideMarks(linesIn(await readFile(first, 'utf8'), 'MARK')));
	if (command === 'sheet' && first && folder) {
		const { sheet, key } = replySheet(linesIn(await readFile(first, 'utf8'), 'REPLY'));
		await writeFile(`${folder}/replies.md`, sheet, { flag: 'wx' });
		return writeFile(`${folder}/replies.key.json`, JSON.stringify(key, null, '\t'), { flag: 'wx' });
	}
	if (command !== 'replies' || !first) throw new Error('Use: marks <run log>, sheet <run log> <folder>, or replies <folder>.');
	show(decideReplies(JSON.parse(await readFile(`${first}/replies.key.json`, 'utf8')) as Key, JSON.parse(await readFile(`${first}/replies.read.json`, 'utf8')) as Read[]));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
