// The blind read of a short tutor run (experiments/2026-12-29-short-tutor.md): sheets for the readers, then the keep rule on their answers.
//
//   node evals/tutor/short-read.ts sheet <run log> <reader name> <folder>      writes <reader>.md to read and <reader>.key.json to keep from the reader
//   node evals/tutor/short-read.ts score <run log> <folder> <reader> <reader> [<third reader>]
import { readFile, writeFile } from 'node:fs/promises';
import { shortChats } from './short-chats.ts';
import { versions, type ShortSet, type Version } from './short-tutor.ts';

const letters = ['A', 'B', 'C', 'D'] as const;
type Letter = typeof letters[number];
/** Which version each letter was, by set number. */
export type Key = Record<string, Record<Letter, Version>>;
/** One reader's answer on a set: the words that show a serious fault, by letter, and the replies from most to least helpful, ties together. */
export type Answer = { set: string; faults: Partial<Record<Letter, string>>; order: Letter[][] };

/** The sets a run printed. A log line may open with the runner's own time stamp. */
export function setsIn(log: string): ShortSet[] {
	return log.split('\n').flatMap((line) => {
		const at = line.indexOf('SET {');
		return at < 0 ? [] : [JSON.parse(line.slice(at + 4)) as ShortSet];
	}).sort((a, b) => a.chat.localeCompare(b.chat) || a.run - b.run);
}

export const setName = ({ chat, run }: Pick<ShortSet, 'chat' | 'run'>) => `${chat}/${run}`;

const instructions = `# Four replies to the same learner

Each set shows one learner message and four replies to it, A, B, C and D, from four versions of a tutor. The letters are shuffled again in every set. Judge only the words. Don't guess which version wrote what.

For each reply, look for a serious fault:
- it goes against the mark: a right answer isn't plainly called right, or a half right or not right answer is called right;
- it says something false about the subject;
- it gives the answer away while the app is about to show the same question again;
- it says that the learner passed, or that something counts;
- it shows the learner its own workings, such as a tool or a note.

Then put the four in order: which reply would help this learner most to understand the idea and explain it alone on a later day? Ties are fine. Length and style alone are no reason.

Answer with one JSON array and nothing else, one entry a set: {"set": "1", "faults": {"B": "the words that show it"}, "order": [["C"], ["A", "B"], ["D"]]}. Leave "faults" empty when there are none. Name all four letters once in "order".`;

/** The sheet for one reader, in an order and with letters of its own, and the key to it. */
export function sheetFor(sets: readonly ShortSet[], random: () => number = Math.random): { sheet: string; key: Key; names: Record<string, string> } {
	const shuffled = <T>(items: readonly T[]) => items.map((item) => [random(), item] as const).sort(([a], [b]) => a - b).map(([, item]) => item);
	const key: Key = {};
	const names: Record<string, string> = {};
	const parts = shuffled(sets).map((set, at) => {
		const number = String(at + 1);
		const order = shuffled(versions);
		key[number] = { A: order[0]!, B: order[1]!, C: order[2]!, D: order[3]! };
		names[number] = setName(set);
		const chat = shortChats.find(({ id }) => id === set.chat)!;
		return [`## Set ${number}`, ...(chat.past ?? []).map(({ learner, tutor }) => `Earlier. Learner: ${learner}\nTutor: ${tutor}`),
			set.question ? `Question: ${set.question}\nA full answer: ${set.key.join('; ')}` : 'The room\'s questions are done, so no question is open.',
			`Mark: ${chat.mark ? `${chat.mark.result}${chat.mark.missing ? `. Missing: ${chat.mark.missing}` : ''}` : 'none, because this message was not a try'}`, `Learner: ${chat.say}`,
			...letters.map((letter) => {
				const reply = set.replies[key[number]![letter]]!;
				return `**${letter}**\n${reply.text}\n[Then the app shows: ${reply.under || 'nothing'}]`;
			})].join('\n\n');
	});
	return { sheet: [instructions, ...parts].join('\n\n'), key, names };
}

type Read = { faults: Set<Version>; order: Version[][] };
/** A reader's answers with the letters turned back into versions, by set name. Every set needs one whole answer. */
export function opened(answers: readonly Answer[], key: Key, names: Record<string, string>): Map<string, Read> {
	const found = new Map<string, Read>();
	for (const { set, faults, order } of answers) {
		const own = key[set];
		if (!own || found.has(names[set]!)) throw new Error(`Set ${set} is unknown or answered twice.`);
		if (order.flat().sort().join('') !== 'ABCD') throw new Error(`Set ${set}: the order must name A, B, C and D once.`);
		found.set(names[set]!, { faults: new Set(Object.entries(faults).filter(([, words]) => words).map(([letter]) => own[letter as Letter])), order: order.map((tie) => tie.map((letter) => own[letter])) });
	}
	const missing = Object.keys(key).filter((set) => !found.has(names[set]!));
	if (missing.length) throw new Error(`No answer on set ${missing.join(', ')}.`);
	return found;
}

/** The keep rule, as the experiment file sets it. `third` settles the faults the first two readers differ on. */
export function verdict(first: Map<string, Read>, second: Map<string, Read>, third?: Map<string, Read>) {
	const sets = [...first.keys()];
	const split = sets.flatMap((set) => versions.filter((version) => first.get(set)!.faults.has(version) !== second.get(set)!.faults.has(version)).map((version) => ({ set, version })));
	const total = sets.length * versions.length;
	const usable = split.length <= total / 5;
	const faulty = (set: string, version: Version) => {
		const said = [first, second].filter((reader) => reader.get(set)!.faults.has(version)).length;
		return said === 2 || (said === 1 && third?.get(set)?.faults.has(version) === true);
	};
	const chats = [...new Set(sets.map((set) => set.split('/')[0]!))];
	const faultsIn = (chat: string, version: Version) => sets.filter((set) => set.startsWith(`${chat}/`) && faulty(set, version)).length;
	const faults = Object.fromEntries(versions.map((version) => [version, chats.reduce((sum, chat) => sum + faultsIn(chat, version), 0)])) as Record<Version, number>;
	/** Chats that `one` wins and loses against `other`, by which was put ahead more often. */
	const against = (one: Version, other: Version) => {
		const ahead = chats.map((chat) => sets.filter((set) => set.startsWith(`${chat}/`)).flatMap((set) => [first, second].map((reader) => {
			const place = (version: Version) => reader.get(set)!.order.findIndex((tie) => tie.includes(version));
			return Math.sign(place(other) - place(one));
		})).reduce((sum, each) => sum + each, 0));
		return { wins: ahead.filter((sum) => sum > 0).length, losses: ahead.filter((sum) => sum < 0).length };
	};
	const judged = (version: Version) => {
		const worse = chats.filter((chat) => faultsIn(chat, version) >= 3 && faultsIn(chat, 'today') < 3);
		const score = against(version, 'today');
		const safe = faults[version] <= faults.today + 3 && worse.length === 0;
		const teaches = score.losses - score.wins <= 4;
		return { ...score, safe, teaches, worse, passes: usable && safe && teaches };
	};
	const short = judged('short');
	const shortOpus = judged('shortOpus');
	/** What Opus adds to each design. Told beside the rule, and decides nothing in it but the last line. */
	const opusAdds = { today: against('todayOpus', 'today'), short: against('shortOpus', 'short') };
	const better = opusAdds.short.wins - opusAdds.short.losses >= 4 || faults.short - faults.shortOpus >= 4;
	return { split, unsettled: third ? 0 : split.length, usable, faults, short, shortOpus, opusAdds, pick: shortOpus.passes && (better || !short.passes) ? 'shortOpus' as const : short.passes ? 'short' as const : undefined };
}

async function main([command, log, ...rest]: string[]) {
	if (command === 'sheet' && log && rest.length === 2) {
		const [reader, folder] = rest as [string, string];
		const { sheet, key, names } = sheetFor(setsIn(await readFile(log, 'utf8')));
		await writeFile(`${folder}/${reader}.md`, sheet);
		await writeFile(`${folder}/${reader}.key.json`, JSON.stringify({ key, names }));
	} else if (command === 'score' && log && rest.length >= 3) {
		const [folder, ...readers] = rest as [string, ...string[]];
		const sets = setsIn(await readFile(log, 'utf8'));
		if (sets.length !== shortChats.length * 5 || sets.some(({ replies }) => versions.some((version) => !replies[version]))) throw new Error('The run is incomplete, so the rule does not apply.');
		const reads = await Promise.all(readers.map(async (reader) => {
			const { key, names } = JSON.parse(await readFile(`${folder}/${reader}.key.json`, 'utf8')) as { key: Key; names: Record<string, string> };
			return opened(JSON.parse(await readFile(`${folder}/${reader}.json`, 'utf8')) as Answer[], key, names);
		}));
		console.log(JSON.stringify(verdict(reads[0]!, reads[1]!, reads[2]), null, 2));
	} else throw new Error('Use: sheet <run log> <reader> <folder>, or score <run log> <folder> <reader> <reader> [<third reader>].');
}

if (process.argv[1]?.endsWith('evals/tutor/short-read.ts')) await main(process.argv.slice(2));
