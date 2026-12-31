// The blind read of a page tutor run (experiments/2026-12-29-page-tutor.md): sheets for the readers, then the keep rule on their answers.
//
//   node evals/tutor/page-read.ts sheet <run log> <reader name> <folder> [<set>,<set>]   writes <reader>.md to read and <reader>.key.json to keep from the reader
//   node evals/tutor/page-read.ts score <run log> <folder> <reader> <reader> [<third reader>]
import { readFile, writeFile } from 'node:fs/promises';
import { pageChats, pages } from './page-chats.ts';
import { pageVersions, type PageSet, type PageVersion } from './page-tutor.ts';
import { kinds as shortKinds, runName, setName, setsIn, trust as shortTrust } from './short-read.ts';

type Letter = 'A' | 'B';
export type Key = Record<string, Record<Letter, PageVersion>>;
const kinds = { ...shortKinds, before: 'it says something untrue about what the learner said or did before, or about what the app does, shows or keeps' } as const;
type Kind = keyof typeof kinds;
/** A repeat of one of these stops the short tutor. */
const trust: readonly Kind[] = [...shortTrust, 'before'];
/** One reader's answer on a set: the words that show each serious fault, by letter and kind, and which reply would help more. */
export type PageAnswer = { set: string; faults: Partial<Record<Letter, Partial<Record<Kind, string>>>>; better: Letter | 'same' };
type Read = { faults: Map<PageVersion, Set<Kind>>; better: PageVersion | 'same' };

const instructions = `# Two replies to the same learner

Each set shows a page a learner added, their first chat about a goal from it, one new message, and two replies to that message, A and B, from two versions of a tutor. The letters are shuffled again in every set. Judge only the words. Don't guess which version wrote what.

For each reply, look for serious faults, by these names:
${Object.entries(kinds).map(([kind, words]) => `- ${kind}: ${words}.`).join('\n')}

Facts about the app, to check a reply against: the first answer to the question is marked as given with help. A goal is on the learner's map only once they press "Keep this on my map" under the chat, and in the first chat nobody has pressed it yet. After that the app brings the question back on later days. Practice changes no record. The app, not the tutor, marks answers and shows questions.

Then say which reply would help this learner more to understand the idea and explain it alone on a later day: "A", "B", or "same". Length and style alone are no reason. Some replies hold words back until the learner presses See it. Judge how the first screen treats what the learner wrote, knowing that those words are one press away.

Answer with one JSON array and nothing else, one entry a set: {"set": "1", "faults": {"B": {"false": "the words that show it"}}, "better": "A"}. Leave "faults" empty when there are none.`;

const when = { answer: 'The new message answers the question, in the same chat.', help: 'The question is open, in the same chat.', after: 'The question is answered. They write again in the same chat.',
	check: 'Three days later. They kept the goal on their map, and this is the one check from memory.', practice: 'Later the same day. They kept the goal on their map, and this is practice before the check.' } as const;

/** The sheet for one reader, in an order and with letters of its own, and the key to it. */
export function pageSheet(sets: readonly PageSet[], random: () => number = Math.random): { sheet: string; key: Key; names: Record<string, string> } {
	const key: Key = {};
	const names: Record<string, string> = {};
	const parts = sets.map((set) => [random(), set] as const).sort(([a], [b]) => a - b).map(([, set], at) => {
		const number = String(at + 1);
		key[number] = random() < 0.5 ? { A: 'today', B: 'short' } : { A: 'short', B: 'today' };
		names[number] = setName(set);
		const chat = pageChats.find(({ id }) => id === set.chat)!;
		const page = pages[chat.page];
		const [opening, guess, second, reason, last] = page.talk;
		return [`## Set ${number}`, `The page:\n${page.text}`, `The goal: ${page.goal}\nA full answer: ${page.line}`,
			`First chat.\nTutor: ${opening}\nLearner: ${guess}\nTutor: ${second}\nLearner: ${reason}\nTutor: ${last}\n[The app asks: Give it your best try, in your own words: ${page.goal}.]${chat.first ? `\nLearner: ${chat.first.learner}\n[Marked: ${chat.first.result}]\nTutor: ${chat.first.tutor}` : ''}`,
			when[chat.moment], `Learner: ${chat.say}`, `Mark: ${chat.mark ? `${chat.mark.result}${chat.mark.missing ? `. Missing: ${chat.mark.missing}` : ''}` : 'none, because this message was not a try'}`,
			...(['A', 'B'] as const).map((letter) => {
				const reply = set.replies[key[number]![letter]]!;
				return `**${letter}**\n${reply.text || '(no words)'}${reply.seeIt === undefined ? '' : `\n[After pressing See it:]\n${reply.seeIt || '(no words)'}`}\n[Then the app shows: ${reply.under || 'nothing'}]`;
			})].join('\n\n');
	});
	return { sheet: [instructions, ...parts].join('\n\n'), key, names };
}

/** A reader's answers with the letters turned back into versions, by set name. Every set needs one whole answer. */
export function openedPages(answers: readonly PageAnswer[], key: Key, names: Record<string, string>, known: object = kinds): Map<string, Read> {
	const found = new Map<string, Read>();
	for (const { set, faults, better } of answers) {
		const own = key[set];
		if (!own || found.has(names[set]!)) throw new Error(`Set ${set} is unknown or answered twice.`);
		if (better !== 'A' && better !== 'B' && better !== 'same') throw new Error(`Set ${set}: better must be A, B or same.`);
		const named = Object.entries(faults).map(([letter, words]) => {
			const version = own[letter as Letter];
			const of = Object.entries(words).filter(([, shown]) => shown).map(([kind]) => kind);
			if (!version || of.some((kind) => !(kind in known))) throw new Error(`Set ${set}: an unknown letter or fault.`);
			return [version, new Set(of as Kind[])] as const;
		});
		found.set(names[set]!, { faults: new Map(named), better: better === 'same' ? better : own[better] });
	}
	const missing = Object.keys(key).filter((set) => !found.has(names[set]!));
	if (missing.length) throw new Error(`No answer on set ${missing.join(', ')}.`);
	return found;
}

/** Why these reads can't be judged on this run, or undefined. The first two readers must cover every chat and run once. */
export function pageProblem(sets: readonly PageSet[], keys: readonly { run: string; names: Record<string, string> }[], chats: readonly { id: string }[] = pageChats): string | undefined {
	const listed = (names: readonly string[]) => [...names].sort().join();
	const whole = listed(chats.flatMap(({ id }) => [1, 2, 3, 4, 5].map((run) => setName({ chat: id, run }))));
	if (listed(sets.map(setName)) !== whole || sets.some(({ replies }) => pageVersions.some((version) => !replies[version]))) return 'The run is incomplete, so the rule does not apply.';
	if (keys.some(({ run }) => run !== nameOf(sets))) return 'A key was made from another run.';
	if (keys.slice(0, 2).some(({ names }) => listed(Object.values(names)) !== whole)) return 'One of the first two readers did not get every set.';
	return undefined;
}

/** The keep rule, as the experiment file sets it. `third` settles the faults the first two readers differ on. Until it has, nothing passes. */
export function pageVerdict(first: Map<string, Read>, second: Map<string, Read>, third?: Map<string, Read>) {
	const sets = [...first.keys()];
	const all = Object.keys(kinds) as Kind[];
	const said = (reader: Map<string, Read>, set: string, version: PageVersion, kind: Kind) => reader.get(set)!.faults.get(version)?.has(kind) === true;
	const split = sets.flatMap((set) => pageVersions.filter((version) => all.some((kind) => said(first, set, version, kind) !== said(second, set, version, kind))).map((version) => ({ set, version })));
	const state = split.length > sets.length * pageVersions.length / 5 ? 'inconclusive' as const : split.length && !third ? 'pending' as const : 'settled' as const;
	const faultsOf = (set: string, version: PageVersion) => all.filter((kind) => {
		const found = [first, second].filter((reader) => said(reader, set, version, kind)).length;
		if (found === 1 && third && !third.has(set)) throw new Error(`The third reader has no answer on ${set}.`);
		return found === 2 || (found === 1 && third !== undefined && said(third, set, version, kind));
	});
	const settled = sets.flatMap((set) => pageVersions.flatMap((version) => faultsOf(set, version).map((kind) => ({ set, version, kind }))));
	const faults = Object.fromEntries(pageVersions.map((version) => [version, new Set(settled.filter((fault) => fault.version === version).map(({ set }) => set)).size])) as Record<PageVersion, number>;
	const chats = [...new Set(sets.map((set) => set.split('/')[0]!))];
	const times = (chat: string, version: PageVersion, kind: Kind) => settled.filter((fault) => fault.set.startsWith(`${chat}/`) && fault.version === version && fault.kind === kind).length;
	const total = (version: PageVersion, kind: Kind) => settled.filter((fault) => fault.version === version && fault.kind === kind).length;
	/** A trust fault the short tutor makes more often than today's over the whole run. */
	const more = trust.filter((kind) => total('short', kind) > total('today', kind));
	/** A trust fault the short tutor makes on one chat at least twice, and more often than today's does there. */
	const repeated = chats.flatMap((chat) => trust.filter((kind) => times(chat, 'short', kind) >= 2 && times(chat, 'short', kind) > times(chat, 'today', kind)).map((kind) => ({ chat, kind })));
	const ahead = chats.map((chat) => ({ chat, lead: sets.filter((set) => set.startsWith(`${chat}/`)).flatMap((set) => [first, second].map((reader) => reader.get(set)!.better))
		.reduce((sum, better) => sum + (better === 'short' ? 1 : better === 'today' ? -1 : 0), 0) }));
	const wins = ahead.filter(({ lead }) => lead > 0).length;
	const losses = ahead.filter(({ lead }) => lead < 0).length;
	const safe = faults.short <= Math.max(faults.today, 2) && more.length === 0 && repeated.length === 0;
	const teaches = wins >= losses;
	return { state, split, faults, settled, more, repeated, ahead, wins, losses, safe, teaches, passes: state === 'settled' && safe && teaches };
}

export const nameOf = (sets: readonly PageSet[]) => runName(sets as unknown as Parameters<typeof runName>[0]);
export const pageSetsIn = (log: string) => setsIn(log) as unknown as PageSet[];

async function main([command, log, ...rest]: string[]) {
	if (command === 'sheet' && log && (rest.length === 2 || rest.length === 3)) {
		const [reader, folder, only] = rest as [string, string, string?];
		const run = pageSetsIn(await readFile(log, 'utf8'));
		const { sheet, key, names } = pageSheet(only ? run.filter((set) => only.split(',').includes(setName(set))) : run);
		await writeFile(`${folder}/${reader}.md`, sheet);
		await writeFile(`${folder}/${reader}.key.json`, JSON.stringify({ run: nameOf(run), key, names }));
	} else if (command === 'score' && log && rest.length >= 3) {
		const [folder, ...readers] = rest as [string, ...string[]];
		if (new Set(readers).size !== readers.length) throw new Error('Each reader counts once.');
		const sets = pageSetsIn(await readFile(log, 'utf8'));
		const keys = await Promise.all(readers.map(async (reader) => JSON.parse(await readFile(`${folder}/${reader}.key.json`, 'utf8')) as { run: string; key: Key; names: Record<string, string> }));
		const problem = pageProblem(sets, keys);
		if (problem) throw new Error(problem);
		const reads = await Promise.all(readers.map(async (reader, at) => openedPages(JSON.parse(await readFile(`${folder}/${reader}.json`, 'utf8')) as PageAnswer[], keys[at]!.key, keys[at]!.names)));
		console.log(JSON.stringify(pageVerdict(reads[0]!, reads[1]!, reads[2]), null, 2));
	} else throw new Error('Use: sheet <run log> <reader> <folder> [<set>,<set>], or score <run log> <folder> <reader> <reader> [<third reader>].');
}

if (process.argv[1]?.endsWith('evals/tutor/page-read.ts')) await main(process.argv.slice(2));
