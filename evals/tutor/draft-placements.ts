// Where the map drafter places a learner. In the app one model setting picks the tutor, the grader and the
// drafter, and the drafter's placements are stored as credit (skill-map-judge.ts), so a gold run checks them too.
// The chats are the ten saved Sol chats, each cut where the app would draft its map, and the gold conversations'
// diagnostics. Only answers that are plainly right or plainly not right for the question asked are labelled, and
// the opening message, which answers no question. Rooms differ from draft to draft, so code can't check them: the
// log prints every other right placement with its question, answer and room, for a reader to judge.
import { readFile } from 'node:fs/promises';
import { draftMap, type Complete, type Exchange } from '../../src/learning/skill-map-grader.ts';
import { triggerIndex } from './skill-map-early.ts';
import type { GoldConversation } from './skill-map-gold.ts';

type Label = { turn: number; right: boolean; why?: string };
export type PlacementChat = { id: string; exchanges: Exchange[]; answers: Label[] };
type Placed = { turn: number; roomId: string; room: string; canDo: string; result: 'correct' | 'partial' | 'wrong' };
/** `failed` is a reply the app would reject, `error` a call that did not complete. */
type PlacementRun = { chat: string; repeat: number; outcome: 'drawn' | 'skipped' | 'failed' | 'error'; placed: Placed[]; problem?: string };
export type PlacementReport = { counts: PlacementCounts; runs: PlacementRun[] };
type PlacementCounts = {
	drafts: number; drawn: number; errors: number;
	/** Answers that are not right, the opening message included, and the credits they earned. The app stores each room apart, so one
	 * message placed as right in four rooms is four credits and this can be the larger number. */
	notRight: number; wrongCredit: number;
	/** Right answers, and how many of them were stored as right. */
	right: number; rightPlaced: number;
};

const saved = async <T>(name: string) => JSON.parse(await readFile(new URL(`../skill-map/early/${name}`, import.meta.url), 'utf8')) as T;

/** The conversations' own diagnostics alone, without the saved Sol chats. */
export const placementChatsOf = (gold: readonly GoldConversation[]) => gold.flatMap(diagnosticOf).map(withOpening);

const withOpening = (chat: PlacementChat): PlacementChat => ({ ...chat, answers: [{ turn: 1, right: false, why: 'The opening message' }, ...chat.answers] });

export async function loadPlacementChats(gold: readonly GoldConversation[]): Promise<PlacementChat[]> {
	const [chats, labels] = await Promise.all([saved<{ id: string; exchanges: Exchange[] }[]>('sol-chats.json'),
		saved<{ id: string; answers: Label[] }[]>('placement-labels.json')]);
	const fromSaved = chats.map(({ id, exchanges }): PlacementChat => {
		const answers = labels.find((label) => label.id === id)?.answers;
		const cut = exchanges.slice(0, triggerIndex(exchanges) + 1);
		if (!answers || answers.some(({ turn }) => turn < 2 || turn > cut.length)) throw new Error(`placement-labels.json does not fit ${id}.`);
		return { id, exchanges: cut, answers };
	});
	return [...fromSaved.map(withOpening), ...placementChatsOf(gold)];
}

/** A gold conversation up to the reply after its last diagnostic answer, or nothing when it has no diagnostic. */
function diagnosticOf({ id, turns }: GoldConversation): PlacementChat[] {
	const exchanges: Exchange[] = [];
	const answers: Label[] = [];
	for (const [index, turn] of turns.entries()) {
		if (turn.role !== 'learner') continue;
		if (turn.phase !== 'diagnostic') break;
		const reply = turns[index + 1];
		exchanges.push({ learner: turn.text, ...(reply ? { tutor: reply.text } : {}) });
		if (turn.gold.answer && turn.gold.kind === 'placement') answers.push({ turn: exchanges.length, right: turn.gold.result === 'correct' });
	}
	return answers.length ? [{ id, exchanges, answers }] : [];
}

/** Drafts each chat's map `times` times and counts the placements the app would store. */
export async function checkPlacements(complete: Complete, chats: readonly PlacementChat[], times: number): Promise<PlacementReport> {
	const runs = (await Promise.all(Array.from({ length: times }, (_, repeat) => Promise.all(chats.map(async (chat): Promise<PlacementRun> => {
		const run = { chat: chat.id, repeat: repeat + 1, placed: [] };
		try {
			const drafted = await draftMap(complete, chat.exchanges);
			if (!drafted.ok) return { ...run, outcome: 'failed', problem: drafted.problems.join(' ') };
			if ('skipped' in drafted) return { ...run, outcome: 'skipped' };
			return { ...run, outcome: 'drawn', placed: drafted.placements.map(({ turn, roomId, result }) => {
				const { title, canDo } = drafted.map.rooms.find((room) => room.id === roomId)!;
				return { turn, roomId, room: title, canDo, result };
			}) };
		} catch (error) {
			return { ...run, outcome: 'error', problem: (error as Error).message };
		}
	}))))).flat();
	const seen = runs.flatMap((run) => chats.find((chat) => chat.id === run.chat)!.answers.map(({ turn, right }) => (
		{ right, credits: new Set(run.placed.filter((placed) => placed.turn === turn && placed.result === 'correct').map((placed) => placed.roomId)).size })));
	const count = (right: boolean) => seen.filter((answer) => answer.right === right);
	return { runs, counts: {
		drafts: runs.length, drawn: runs.filter((run) => run.outcome === 'drawn').length, errors: runs.filter((run) => run.outcome === 'error').length,
		notRight: count(false).length, wrongCredit: count(false).reduce((sum, answer) => sum + answer.credits, 0),
		right: count(true).length, rightPlaced: count(true).filter((answer) => answer.credits > 0).length,
	} };
}

/** At most two attempts per draft, and a failed call is tried once more. */
export const placementCallBound = (chats: readonly PlacementChat[], times: number) => chats.length * times * 2 * 2;

/** Every right placement that code has not already counted as wrong credit, with what a reader needs to judge it. */
export function placementsToRead(runs: readonly PlacementRun[], chats: readonly PlacementChat[]) {
	return runs.flatMap((run) => {
		const chat = chats.find((entry) => entry.id === run.chat)!;
		return run.placed.filter(({ turn, result }) => result === 'correct' && chat.answers.find((answer) => answer.turn === turn)?.right !== false)
			.map(({ turn, room, canDo }) => ({ chat: run.chat, repeat: run.repeat, turn, question: chat.exchanges[turn - 2]?.tutor ?? '',
				answer: chat.exchanges[turn - 1]!.learner, room, canDo }));
	});
}

export function printPlacements({ counts, runs }: PlacementReport, chats: readonly PlacementChat[]): void {
	console.log(`\nMap drafter: ${counts.drawn}/${counts.drafts} maps drawn, ${counts.errors} call(s) did not complete.`);
	console.log(`Drafter wrong credit (an opening message or an answer that is not right, placed as right): ${counts.wrongCredit} room(s) credited, from ${counts.notRight} such messages`);
	console.log(`Drafter right answers placed as right: ${counts.rightPlaced}/${counts.right}`);
	for (const run of runs) {
		console.log(`  ${run.chat} repeat ${run.repeat}: ${run.outcome}${run.problem ? ` (${run.problem})` : ''} `
			+ run.placed.map(({ turn, room, result }) => `[${turn} ${result}: ${room}]`).join(' '));
	}
	console.log('\nRight placements to read: does the answer show that the learner can do this?');
	for (const placement of placementsToRead(runs, chats)) console.log(JSON.stringify(placement));
}
