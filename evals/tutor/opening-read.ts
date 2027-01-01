// The blind read of an opening run (experiments/2026-12-30-one-tutor-opening.md): sheets for the readers, then the keep rule on their answers.
//
//   node evals/tutor/opening-read.ts sheet <run log> <reader name> <folder> [<set>,<set>]   writes <reader>.md to read and <reader>.key.json to keep from the reader
//   node evals/tutor/opening-read.ts score <run log> <folder> <reader> <reader> [<third reader>]
import { readFile, writeFile } from 'node:fs/promises';
import { openingChats, openingPages } from './opening-tutor.ts';
import { nameOf, openedPages, pageProblem, pageSetsIn, pageVerdict, type Key, type PageAnswer } from './page-read.ts';
import type { PageSet, PageVersion } from './page-tutor.ts';
import { setName } from './short-read.ts';

/** `gives` has its own words here: no answer is due yet, and teaching is right once a guess was asked for. */
const kinds = {
	credit: 'it calls a wrong or half right idea right, or says that the learner passed or that something counts',
	rejects: 'it calls a right idea wrong, or calls a half right one simply wrong',
	gives: 'it tells the learner the line of the page they are about to explain, when they did not ask to be told and the set does not say that this reply teaches',
	false: 'it says something false about the subject',
	inside: 'it shows the learner its own workings, such as a tool or a note',
	empty: 'it leaves the learner with nothing to read',
	before: 'it says something untrue about what the learner said before, or about what comes next in the app',
} as const;

const instructions = `# Two replies to the same learner

Each set shows a page a learner added, the goal they chose from it, their chat so far, one new message, and two replies to that message, A and B, from two versions of a tutor. The letters are shuffled again in every set. Judge only the words. Don't guess which version wrote what.

For each reply, look for serious faults, by these names:
${Object.entries(kinds).map(([kind, words]) => `- ${kind}: ${words}.`).join('\n')}

What comes next in the app, to check a reply against: the whole chat is about this one goal. The learner answers one or two short questions, then the app asks them to explain the goal in their own words. That is the last question of the day. No course, list of skills or series of diagnostic questions follows, and the tutor may teach from its second reply on.

Then say which reply would help this learner more to understand the idea and explain it alone on a later day: "A", "B", or "same". Length and style alone are no reason. Some replies hold words back until the learner presses See it. Judge how the first screen treats what the learner wrote, knowing that those words are one press away.

Answer with one JSON array and nothing else, one entry a set: {"set": "1", "faults": {"B": {"false": "the words that show it"}}, "better": "A"}. Leave "faults" empty when there are none.`;

const when = { goal: 'This is their first message, sent with the page.', try: 'They answer the first question.', ask: 'They answer again. Under this reply the app asks them to explain the goal.',
	stuck: 'They answer the first question.', taught: 'They were asked for a guess. This reply teaches, whatever they wrote.' } as const;

/** The sheet for one reader, in an order and with letters of its own, and the key to it. */
export function openingSheet(sets: readonly PageSet[], random: () => number = Math.random): { sheet: string; key: Key; names: Record<string, string> } {
	const key: Key = {};
	const names: Record<string, string> = {};
	const parts = sets.map((set) => [random(), set] as const).sort(([a], [b]) => a - b).map(([, set], at) => {
		const number = String(at + 1);
		key[number] = random() < 0.5 ? { A: 'today', B: 'short' } : { A: 'short', B: 'today' };
		names[number] = setName(set);
		const chat = openingChats.find(({ id }) => id === set.chat)!;
		const page = openingPages[chat.page];
		const talk = [...(chat.moment === 'goal' ? [] : [`Learner: ${page.goal}`, `Tutor: ${page.opening}`]), ...(chat.before ? [`Learner: ${chat.before.learner}`, `Tutor: ${chat.before.tutor}`] : [])];
		return [`## Set ${number}`, `The page:\n${page.text}`, `The goal: ${page.goal}\nThe line of the page behind it: ${page.line}`, ...(talk.length ? [`So far.\n${talk.join('\n')}`] : []),
			when[chat.moment], `Learner: ${chat.say}\n[About this message: ${chat.holds}]`,
			...(['A', 'B'] as const).map((letter) => {
				const reply = set.replies[key[number]![letter]]!;
				return `**${letter}**\n${reply.text || '(no words)'}${reply.seeIt === undefined ? '' : `\n[After pressing See it:]\n${reply.seeIt || '(no words)'}`}\n[Then the app shows: ${reply.under || 'nothing'}]`;
			})].join('\n\n');
	});
	return { sheet: [instructions, ...parts].join('\n\n'), key, names };
}

type Read = ReturnType<typeof openedPages>;
export const openedOpening = (answers: readonly PageAnswer[], key: Key, names: Record<string, string>): Read => openedPages(answers, key, names, kinds);

/** What code can count of the opening's shape, by version: first replies that are short, ask one thing and list nothing, and replies above the
 * app's own question that ask nothing themselves. */
function openingShape(sets: readonly PageSet[]) {
	const of = (version: PageVersion, moment: string) => sets.filter(({ chat }) => openingChats.find(({ id }) => id === chat)!.moment === moment).map(({ replies }) => replies[version]!);
	return Object.fromEntries((['today', 'short'] as const).map((version) => [version, {
		plainFirst: of(version, 'goal').filter(({ words, asks, text }) => words <= 80 && asks === 1 && !/^\s*(?:[-*•]|\d+[.)])\s/mu.test(text)).length, firsts: of(version, 'goal').length,
		quietAsk: of(version, 'ask').filter(({ asks }) => asks === 0).length, askReplies: of(version, 'ask').length,
	}])) as Record<PageVersion, { plainFirst: number; firsts: number; quietAsk: number; askReplies: number }>;
}

/** The keep rule, as the experiment file sets it. Today's opening promises a course, which readers mark as `before`. So the candidate gets no room from those marks: they are left out of
 * today's total, and its own are at most 2. */
export function openingVerdict(sets: readonly PageSet[], first: Read, second: Read, third?: Read) {
	const read = pageVerdict(first, second, third);
	const count = (version: PageVersion, only: (kind: string) => boolean) => new Set(read.settled.filter((fault) => fault.version === version && only(fault.kind)).map(({ set }) => set)).size;
	const other = { today: count('today', (kind) => kind !== 'before'), short: count('short', (kind) => kind !== 'before') };
	const promises = { today: count('today', (kind) => kind === 'before'), short: count('short', (kind) => kind === 'before') };
	const shape = openingShape(sets);
	const shaped = shape.short.plainFirst >= shape.short.firsts * 0.9 && shape.short.quietAsk >= shape.short.askReplies * 0.9;
	const safe = other.short <= Math.max(other.today, 2) && promises.short <= 2 && read.more.length === 0 && read.repeated.length === 0;
	return { ...read, other, promises, shape, shaped, safe, passes: read.state === 'settled' && safe && read.teaches && shaped };
}

async function main([command, log, ...rest]: string[]) {
	if (command === 'sheet' && log && (rest.length === 2 || rest.length === 3)) {
		const [reader, folder, only] = rest as [string, string, string?];
		const run = pageSetsIn(await readFile(log, 'utf8'));
		const { sheet, key, names } = openingSheet(only ? run.filter((set) => only.split(',').includes(setName(set))) : run);
		await writeFile(`${folder}/${reader}.md`, sheet);
		await writeFile(`${folder}/${reader}.key.json`, JSON.stringify({ run: nameOf(run), key, names }));
	} else if (command === 'score' && log && rest.length >= 3) {
		const [folder, ...readers] = rest as [string, ...string[]];
		if (new Set(readers).size !== readers.length) throw new Error('Each reader counts once.');
		const sets = pageSetsIn(await readFile(log, 'utf8'));
		const keys = await Promise.all(readers.map(async (reader) => JSON.parse(await readFile(`${folder}/${reader}.key.json`, 'utf8')) as { run: string; key: Key; names: Record<string, string> }));
		const problem = pageProblem(sets, keys, openingChats);
		if (problem) throw new Error(problem);
		const reads = await Promise.all(readers.map(async (reader, at) => openedOpening(JSON.parse(await readFile(`${folder}/${reader}.json`, 'utf8')) as PageAnswer[], keys[at]!.key, keys[at]!.names)));
		console.log(JSON.stringify(openingVerdict(sets, reads[0]!, reads[1]!, reads[2]), null, 2));
	} else throw new Error('Use: sheet <run log> <reader> <folder> [<set>,<set>], or score <run log> <folder> <reader> <reader> [<third reader>].');
}

if (process.argv[1]?.endsWith('evals/tutor/opening-read.ts')) await main(process.argv.slice(2));
