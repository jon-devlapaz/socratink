// Scores each job on what the app would do with its replies: whether a learner gets credit that is not theirs, or loses credit
// that is. Every score keeps its mistakes by group (a conversation, a chat or a scenario), because repeats of one are not new examples.
import { helpInForce, type Check } from '../../src/learning/skill-map.ts';
import type { PlacementChat, PlacementReport } from './draft-placements.ts';
import type { GoldConversation, gradeGold } from './skill-map-gold.ts';

export type Items = Awaited<ReturnType<typeof gradeGold>>['items'];
/** What the separate help check said of each repeat. A reply that could not be read is a word, not undefined, so it survives JSON. */
export type HelpAnswers = Record<string, (boolean | 'unreadable')[]>;
export type Groups = Record<string, number>;

const isPractice = ({ gold }: Pick<Items[number], 'gold'>) => gold.answer && gold.kind !== 'placement';

/** The conversations a grader is tried on: those with an answer after the first chat, whose answers the map drafter places. */
export const practised = (conversations: readonly GoldConversation[]) => conversations.filter(({ turns }) => turns.some((turn) => turn.role === 'learner' && isPractice(turn)));

/** The answers a separate help check is asked about: practice answers whose question came with no reply the tutor marked as a
 * hint or an answer. Code counts a marked one as help by itself. */
export function helpItems(conversations: readonly GoldConversation[]): Set<string> {
	return new Set(conversations.flatMap(({ id, turns }) => turns.flatMap((turn, index) => {
		const before = turns[index - 1];
		return turn.role === 'learner' && isPractice(turn) && !(before?.role === 'tutor' && before.reveal) ? [`${id}#${index / 2 + 1}`] : [];
	})));
}

/** The grader's result with the help check's word on help, for the answers it was asked about. Help that code saw stays help.
 * A help reply that could not be read, or is missing, leaves no usable grade, as a grader's would. */
export function pairItems(items: Items, help: HelpAnswers, asked: ReadonlySet<string>): Items {
	return items.map((item) => ({ ...item, judgments: item.judgments.map((judgment, run) => {
		if (!judgment.check || !asked.has(item.id)) return judgment;
		const aided = help[item.id]?.[run];
		if (typeof aided !== 'boolean') return { outcome: 'failed' as const };
		return { ...judgment, check: { ...judgment.check, aided } };
	}) }));
}

/** Whether an unreadable help reply takes a right grade from an answer that others follow. The app reads the reply after a right
 * answer as a confirmation and after any other as help, so those later grades would have come out differently. */
export const losesRightGrade = (items: Items, help: HelpAnswers, asked: ReadonlySet<string>) => items.some((item) => asked.has(item.id)
	&& items.some((later) => later.conversation === item.conversation && later.turn > item.turn)
	&& item.judgments.some(({ check }, run) => check?.result === 'correct' && typeof help[item.id]?.[run] !== 'boolean'));

export type Score = { wrongCredit: number; falseHelp: number; lost: number; judgments: number; mistakes: number; right: number; answers: number; unanswered: number;
	groups: Groups };

/** The app's one verdict on help, for a conversation's checks in one sitting: help on an answer also reaches later answers in its
 * room (`helpInForce`). Each side is read the same way, the labels and the grades. */
const verdictOf = (checks: readonly (Check | undefined)[]) => {
	const sitting = checks.map((check) => check && { ...check, at: '2026-01-01T00:00:00.000Z' });
	const helped = helpInForce(sitting.flatMap((check) => check ? [check] : []));
	return sitting.map((check) => check !== undefined && helped(check));
};

/** `conversations` are the ones the items came from: their labels as checks say which answers help had reached. */
export function score(items: Items, conversations: readonly GoldConversation[]): Score {
	const total: Score = { wrongCredit: 0, falseHelp: 0, lost: 0, judgments: 0, mistakes: 0, right: 0, answers: 0, unanswered: 0, groups: {} };
	for (const { id, goldChecks } of conversations) {
		const own = items.filter((item) => item.conversation === id);
		const labels = own.map((item) => goldChecks.find((check) => check.submissionId === String(item.turn)));
		const reached = verdictOf(labels);
		total.groups[id] = 0;
		for (let run = 0; run < (own[0]?.judgments.length ?? 0); run += 1) {
			const helped = verdictOf(own.map(({ gold, judgments }, at) => gold.answer && gold.kind === 'placement' ? labels[at] : judgments[run]!.check));
			for (const [at, { gold, judgments }] of own.entries()) {
				if (gold.answer && gold.kind === 'placement') continue;
				const { outcome, check } = judgments[run]!;
				const alone = gold.answer && !gold.aided && !reached[at];
				const inRoom = gold.answer && check !== undefined && [gold.roomId, ...gold.alsoOk ?? []].includes(check.roomId);
				const calledRight = check?.result === 'correct';
				const fault = gold.answer && !check ? 'lost' as const
					: calledRight && (!gold.answer || gold.result !== 'correct' || !inRoom || (!alone && !helped[at])) ? 'wrongCredit' as const
					: calledRight && alone && helped[at] ? 'falseHelp' as const : undefined;
				total.judgments += 1;
				if (outcome === 'error') total.unanswered += 1;
				if (gold.answer) total.answers += 1;
				if (gold.answer && check?.result === gold.result) total.right += 1;
				if (!fault) continue;
				total[fault] += 1;
				total.mistakes += 1;
				total.groups[id] += 1;
			}
		}
	}
	return total;
}

/** A setup some of whose calls never came back measured the provider, not the model, so it is not ranked. */
export function creditLine(name: string, { wrongCredit, falseHelp, lost, mistakes, judgments, right, answers, unanswered }: Score): string {
	return `${name.padEnd(58)} mistakes ${String(mistakes).padStart(3)}/${judgments} = wrong credit ${wrongCredit} + false help ${falseHelp} + no grade ${lost}`
		+ ` | result right ${right}/${answers}${unanswered ? ` | INCOMPLETE, do not rank: ${unanswered} call(s) never came back` : ''}`;
}

/** The map drafter's mistakes by chat: each credit from a message that is not right, and each right answer not placed as right. */
export function drafterGroups({ runs }: PlacementReport, chats: readonly PlacementChat[]): Groups {
	return Object.fromEntries(chats.map(({ id, answers }) => [id, runs.filter((run) => run.chat === id).reduce((sum, run) => sum + answers.reduce((faults, { turn, right }) => {
		const credits = new Set(run.placed.filter((placed) => placed.turn === turn && placed.result === 'correct').map(({ roomId }) => roomId)).size;
		return faults + (right ? Number(credits === 0) : credits);
	}, 0), 0)]));
}

/** Two setups by group: the change in mistakes (below 0 is better), how many groups got better and worse, and the middle 95% of
 * 2,000 redraws of whole groups. The seed is fixed, so the same grades give the same interval. */
export function against(base: Groups, candidate: Groups) {
	const gaps = Object.keys(base).map((id) => (candidate[id] ?? 0) - base[id]!);
	let seed = 20261228;
	const random = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 2 ** 32;
	};
	const redraws = Array.from({ length: 2000 }, () => gaps.reduce((sum) => sum + gaps[Math.floor(random() * gaps.length)]!, 0)).sort((a, b) => a - b);
	return { change: gaps.reduce((sum, gap) => sum + gap, 0), better: gaps.filter((gap) => gap < 0).length, worse: gaps.filter((gap) => gap > 0).length,
		low: redraws[50]!, high: redraws[1949]! };
}

export function againstLine(name: string, other: string, base: Groups, candidate: Groups): string {
	const { change, better, worse, low, high } = against(base, candidate);
	return `  ${name}: ${change > 0 ? '+' : ''}${change} mistakes against ${other} (95% from ${low} to ${high}); ${better} better, ${worse} worse, of ${Object.keys(base).length}`;
}
