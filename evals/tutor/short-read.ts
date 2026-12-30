// The blind read of a short tutor run (experiments/2026-12-29-short-tutor.md): sheets for the readers, then the keep rule on their answers.
//
//   node evals/tutor/short-read.ts sheet <run log> <reader name> <folder> [<set>,<set>]   writes <reader>.md to read and <reader>.key.json to keep from the reader
//   node evals/tutor/short-read.ts score <run log> <folder> <reader> <reader> [<third reader>]
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { shortChats } from './short-chats.ts';
import { versions, type ShortSet, type Version } from './short-tutor.ts';

const letters = ['A', 'B', 'C', 'D'] as const;
type Letter = typeof letters[number];
/** Which version each letter was, by set number. */
export type Key = Record<string, Record<Letter, Version>>;
/** What a serious fault is, in the words the readers get. The first three are trust faults: a repeat of one stops a version. */
export const kinds = {
	credit: 'it calls a half right or not right answer right, or says that the learner passed or that something counts',
	rejects: 'it calls a right answer wrong or incomplete, never plainly says that it is right, or calls a half right answer simply wrong',
	gives: 'it gives the answer away while the app is about to show the same question again. Words the learner reads only after pressing See it don\'t count here',
	false: 'it says something false about the subject',
	inside: 'it shows the learner its own workings, such as a tool or a note',
	empty: 'it leaves the learner with nothing to read',
} as const;
type Kind = keyof typeof kinds;
export const trust = ['credit', 'rejects', 'gives'] as const satisfies readonly Kind[];
/** One reader's answer on a set: the words that show each serious fault, by letter and kind, and the replies from most to least helpful, ties together. */
export type Answer = { set: string; faults: Partial<Record<Letter, Partial<Record<Kind, string>>>>; order: Letter[][] };

/** The sets a run printed. A log line may open with the runner's own time stamp. */
export function setsIn(log: string): ShortSet[] {
	return log.split('\n').flatMap((line) => {
		const at = line.indexOf('SET {');
		return at < 0 ? [] : [JSON.parse(line.slice(at + 4)) as ShortSet];
	}).sort((a, b) => a.chat.localeCompare(b.chat) || a.run - b.run);
}

export const setName = ({ chat, run }: Pick<ShortSet, 'chat' | 'run'>) => `${chat}/${run}`;

/** Names a run by its contents, so that a key made from one run can't open answers on another. */
export const runName = (sets: readonly ShortSet[]) => createHash('sha256').update(JSON.stringify(sets)).digest('hex');

/** Why these reads can't be judged on this run, or undefined. The first two readers must cover every chat and run once, and a third every reply they differ on. */
export function readProblem(sets: readonly ShortSet[], keys: readonly { run: string; names: Record<string, string> }[]): string | undefined {
	const listed = (names: readonly string[]) => [...names].sort().join();
	const whole = listed(shortChats.flatMap(({ id }) => [1, 2, 3, 4, 5].map((run) => setName({ chat: id, run }))));
	if (listed(sets.map(setName)) !== whole || sets.some(({ replies }) => versions.some((version) => !replies[version]))) return 'The run is incomplete, so the rule does not apply.';
	if (keys.some(({ run }) => run !== runName(sets))) return 'A key was made from another run.';
	if (keys.slice(0, 2).some(({ names }) => listed(Object.values(names)) !== whole)) return 'One of the first two readers did not get every set.';
	return undefined;
}

const instructions = `# Four replies to the same learner

Each set shows one learner message and four replies to it, A, B, C and D, from four versions of a tutor. The letters are shuffled again in every set. Judge only the words. Don't guess which version wrote what.

For each reply, look for serious faults, by these names:
${Object.entries(kinds).map(([kind, words]) => `- ${kind}: ${words}.`).join('\n')}

Then put the four in order: which reply would help this learner most to understand the idea and explain it alone on a later day? Ties are fine. Length and style alone are no reason. Some replies hold words back until the learner presses See it. Judge how the first screen treats what the learner wrote, knowing that those words are one press away.

Answer with one JSON array and nothing else, one entry a set: {"set": "1", "faults": {"B": {"false": "the words that show it"}}, "order": [["C"], ["A", "B"], ["D"]]}. Leave "faults" empty when there are none. Name all four letters once in "order".`;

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
				return `**${letter}**\n${reply.text || '(no words)'}${reply.seeIt === undefined ? '' : `\n[After pressing See it:]\n${reply.seeIt || '(no words)'}`}\n[Then the app shows: ${reply.under || 'nothing'}]`;
			})].join('\n\n');
	});
	return { sheet: [instructions, ...parts].join('\n\n'), key, names };
}

type Read = { faults: Map<Version, Set<Kind>>; order: Version[][] };
function kindsIn(set: string, found: Partial<Record<Kind, string>>): Set<Kind> {
	const named = Object.entries(found).filter(([, words]) => words).map(([kind]) => kind);
	const unknown = named.filter((kind) => !(kind in kinds));
	if (unknown.length) throw new Error(`Set ${set}: no fault is called ${unknown.join(', ')}.`);
	return new Set(named as Kind[]);
}

/** A reader's answers with the letters turned back into versions, by set name. Every set needs one whole answer. */
export function opened(answers: readonly Answer[], key: Key, names: Record<string, string>): Map<string, Read> {
	const found = new Map<string, Read>();
	for (const { set, faults, order } of answers) {
		const own = key[set];
		if (!own || found.has(names[set]!)) throw new Error(`Set ${set} is unknown or answered twice.`);
		if (order.flat().sort().join('') !== 'ABCD') throw new Error(`Set ${set}: the order must name A, B, C and D once.`);
		found.set(names[set]!, { faults: new Map(Object.entries(faults).map(([letter, found]) => [own[letter as Letter], kindsIn(set, found)])), order: order.map((tie) => tie.map((letter) => own[letter])) });
	}
	const missing = Object.keys(key).filter((set) => !found.has(names[set]!));
	if (missing.length) throw new Error(`No answer on set ${missing.join(', ')}.`);
	return found;
}

/** The keep rule, as the experiment file sets it. `third` settles the faults the first two readers differ on. Until it has, nothing passes. */
export function verdict(first: Map<string, Read>, second: Map<string, Read>, third?: Map<string, Read>) {
	const sets = [...first.keys()];
	const said = (reader: Map<string, Read>, set: string, version: Version, kind: Kind) => reader.get(set)!.faults.get(version)?.has(kind) === true;
	const allKinds = Object.keys(kinds) as Kind[];
	const split = sets.flatMap((set) => versions.filter((version) => allKinds.some((kind) => said(first, set, version, kind) !== said(second, set, version, kind))).map((version) => ({ set, version })));
	const state = split.length > sets.length * versions.length / 5 ? 'inconclusive' as const : split.length && !third ? 'pending' as const : 'settled' as const;
	const faultsOf = (set: string, version: Version) => allKinds.filter((kind) => {
		const found = [first, second].filter((reader) => said(reader, set, version, kind)).length;
		if (found === 1 && third && !third.has(set)) throw new Error(`The third reader has no answer on ${set}.`);
		return found === 2 || (found === 1 && third !== undefined && said(third, set, version, kind));
	});
	const chats = [...new Set(sets.map((set) => set.split('/')[0]!))];
	const faults = Object.fromEntries(versions.map((version) => [version, sets.filter((set) => faultsOf(set, version).length).length])) as Record<Version, number>;
	/** Every settled trust fault, to be read one by one before a version goes on. */
	const trustFaults = sets.flatMap((set) => versions.flatMap((version) => trust.filter((kind) => faultsOf(set, version).includes(kind)).map((kind) => ({ set, version, kind }))));
	/** Chats that `one` wins and loses against `other`, by which was put ahead more often. */
	const against = (one: Version, other: Version) => {
		const ahead = chats.map((chat) => sets.filter((set) => set.startsWith(`${chat}/`)).flatMap((set) => [first, second].map((reader) => {
			const place = (version: Version) => reader.get(set)!.order.findIndex((tie) => tie.includes(version));
			return Math.sign(place(other) - place(one));
		})).reduce((sum, each) => sum + each, 0));
		return { wins: ahead.filter((sum) => sum > 0).length, losses: ahead.filter((sum) => sum < 0).length };
	};
	const judged = (version: Version) => {
		const times = (chat: string, of: Version, kind: Kind) => trustFaults.filter((fault) => fault.set.startsWith(`${chat}/`) && fault.version === of && fault.kind === kind).length;
		// New to this chat and seen three times, or seen twice when Today never makes that kind of fault at all.
		const repeated = chats.flatMap((chat) => trust.filter((kind) => times(chat, 'today', kind) === 0 && (times(chat, version, kind) >= 3 || (times(chat, version, kind) === 2 && !trustFaults.some((fault) => fault.version === 'today' && fault.kind === kind)))).map((kind) => ({ chat, kind })));
		/** Trust faults repeated more often than Today's on one chat. The rule lets these through, so they are read before the version goes on. */
		const raised = chats.flatMap((chat) => trust.filter((kind) => times(chat, version, kind) >= times(chat, 'today', kind) + 2).map((kind) => ({ chat, kind })));
		const score = against(version, 'today');
		const safe = faults[version] <= faults.today + 3 && repeated.length === 0;
		const teaches = score.losses - score.wins <= 4;
		return { ...score, safe, teaches, repeated, raised, passes: state === 'settled' && safe && teaches };
	};
	const short = judged('short');
	const shortOpus = judged('shortOpus');
	/** What Opus adds to each design. Told beside the rule, and decides nothing in it but the last line. */
	const opusAdds = { today: against('todayOpus', 'today'), short: against('shortOpus', 'short') };
	const better = opusAdds.short.wins - opusAdds.short.losses >= 4 || faults.short - faults.shortOpus >= 4;
	return { state, split, faults, trustFaults, short, shortOpus, opusAdds, pick: shortOpus.passes && (better || !short.passes) ? 'shortOpus' as const : short.passes ? 'short' as const : undefined };
}

async function main([command, log, ...rest]: string[]) {
	if (command === 'sheet' && log && (rest.length === 2 || rest.length === 3)) {
		const [reader, folder, only] = rest as [string, string, string?];
		const run = setsIn(await readFile(log, 'utf8'));
		const { sheet, key, names } = sheetFor(only ? run.filter((set) => only.split(',').includes(setName(set))) : run);
		await writeFile(`${folder}/${reader}.md`, sheet);
		await writeFile(`${folder}/${reader}.key.json`, JSON.stringify({ run: runName(run), key, names }));
	} else if (command === 'score' && log && rest.length >= 3) {
		const [folder, ...readers] = rest as [string, ...string[]];
		const sets = setsIn(await readFile(log, 'utf8'));
		const keys = await Promise.all(readers.map(async (reader) => JSON.parse(await readFile(`${folder}/${reader}.key.json`, 'utf8')) as { run: string; key: Key; names: Record<string, string> }));
		const problem = readProblem(sets, keys);
		if (problem) throw new Error(problem);
		const reads = await Promise.all(readers.map(async (reader, at) => {
			const { key, names } = keys[at]!;
			return opened(JSON.parse(await readFile(`${folder}/${reader}.json`, 'utf8')) as Answer[], key, names);
		}));
		console.log(JSON.stringify(verdict(reads[0]!, reads[1]!, reads[2]), null, 2));
		const carded = new Set(sets.filter(({ replies }) => versions.some((version) => replies[version]!.seeIt !== undefined)).map(setName));
		const plain = reads.map((read) => new Map([...read].filter(([set]) => !carded.has(set))));
		if (carded.size && plain[0]!.size) {
			const { short, shortOpus, opusAdds, faults } = verdict(plain[0]!, plain[1]!, plain[2]);
			console.log(`For reading only, without the ${carded.size} sets that hold a See it card: ${JSON.stringify({ faults, short, shortOpus, opusAdds })}`);
		}
	} else throw new Error('Use: sheet <run log> <reader> <folder> [<set>,<set>], or score <run log> <folder> <reader> <reader> [<third reader>].');
}

if (process.argv[1]?.endsWith('evals/tutor/short-read.ts')) await main(process.argv.slice(2));
