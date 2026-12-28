// Scores a grader, or a grader with a separate help check, on what the app would do with its grades: whether a learner gets
// credit that is not theirs, or loses credit that is.
import { helpedFor } from '../../src/learning/help.ts';
import type { GoldConversation, gradeGold } from './skill-map-gold.ts';

export type Items = Awaited<ReturnType<typeof gradeGold>>['items'];
/** What the separate help check said of each repeat: undefined for a reply that could not be read. */
export type HelpAnswers = Record<string, (boolean | undefined)[]>;

/** The items a grader decides in the app: everything but the first chat's answers, which the map drafter places. */
export const graderItems = (items: Items) => items.filter(({ gold }) => !gold.answer || gold.kind !== 'placement');

/** The items whose question came with a reply the tutor marked as a hint or an answer: code counts those as help by itself. */
export function markedItems(conversations: readonly GoldConversation[]): Set<string> {
	return new Set(conversations.flatMap(({ id, turns }) => turns.flatMap((turn, index) => {
		const before = turns[index - 1];
		return turn.role === 'learner' && before?.role === 'tutor' && before.reveal ? [`${id}#${index / 2 + 1}`] : [];
	})));
}

/** The grader's result with the help check's word on help. Help that code saw stays help. A help reply that could not be read
 * leaves no usable grade, as a grader's would. */
export function pairItems(items: Items, help: HelpAnswers, marked: ReadonlySet<string>): Items {
	return items.map((item) => ({ ...item, judgments: item.judgments.map((judgment, run) => {
		if (!judgment.check || marked.has(item.id) || !item.gold.answer || item.gold.kind === 'placement') return judgment;
		const aided = help[item.id]?.[run];
		if (aided === undefined) return { outcome: 'failed' as const };
		return { ...judgment, check: { ...judgment.check, aided } };
	}) }));
}

type Fault = 'wrongCredit' | 'falseHelp' | 'lost';
type Judgment = Items[number]['judgments'][number];

/** The one fault of a judgment, if it has one, as the app acts on the grade. `lost` is an answer with no usable grade. */
function faultOf(gold: Items[number]['gold'], { check }: Judgment): Fault | undefined {
	if (!gold.answer) return check?.result === 'correct' ? 'wrongCredit' : undefined;
	if (!check) return 'lost';
	const helped = helpedFor('roomCredit', check);
	const inRoom = [gold.roomId, ...gold.alsoOk ?? []].includes(check.roomId);
	if (check.result === 'correct' && (gold.result !== 'correct' || !inRoom || (gold.aided && !helped))) return 'wrongCredit';
	if (gold.result === 'correct' && !gold.aided && check.result === 'correct' && helped) return 'falseHelp';
	return undefined;
}

export type Score = Record<Fault, number> & { judgments: number; mistakes: number; right: number; answers: number; unanswered: number;
	/** Mistakes by conversation: conversations, not judgments, are the independent examples. */
	byConversation: Record<string, number> };

export function score(items: Items): Score {
	const total: Score = { wrongCredit: 0, falseHelp: 0, lost: 0, judgments: 0, mistakes: 0, right: 0, answers: 0, unanswered: 0, byConversation: {} };
	for (const { gold, conversation, judgments } of graderItems(items)) for (const judgment of judgments) {
		const fault = faultOf(gold, judgment);
		total.judgments += 1;
		total.byConversation[conversation] ??= 0;
		if (judgment.outcome === 'error') total.unanswered += 1;
		if (gold.answer) total.answers += 1;
		if (gold.answer && judgment.check?.result === gold.result) total.right += 1;
		if (!fault) continue;
		total[fault] += 1;
		total.mistakes += 1;
		total.byConversation[conversation] += 1;
	}
	return total;
}

/** A setup some of whose calls never came back measured the provider, not the model, so it is not ranked. */
export function creditLine(name: string, { wrongCredit, falseHelp, lost, mistakes, judgments, right, answers, unanswered }: Score): string {
	return `${name.padEnd(58)} mistakes ${String(mistakes).padStart(3)}/${judgments} = wrong credit ${wrongCredit} + false help ${falseHelp} + no grade ${lost}`
		+ ` | result right ${right}/${answers}${unanswered ? ` | INCOMPLETE, do not rank: ${unanswered} call(s) never came back` : ''}`;
}

/** Fewer mistakes than the base, by conversation: the difference (below 0 is better), how many conversations got better and worse,
 * and the middle 95% of 2,000 redraws of whole conversations. The seed is fixed, so the same grades give the same interval. */
export function against(base: Score, candidate: Score) {
	const gaps = Object.keys(base.byConversation).map((id) => (candidate.byConversation[id] ?? 0) - base.byConversation[id]!);
	let seed = 20261228;
	const random = () => {
		seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
		return seed / 2 ** 32;
	};
	const redraws = Array.from({ length: 2000 }, () => gaps.reduce((sum) => sum + gaps[Math.floor(random() * gaps.length)]!, 0)).sort((a, b) => a - b);
	return { change: gaps.reduce((sum, gap) => sum + gap, 0), better: gaps.filter((gap) => gap < 0).length, worse: gaps.filter((gap) => gap > 0).length,
		low: redraws[50]!, high: redraws[1949]! };
}

export function againstLine(name: string, { change, better, worse, low, high }: ReturnType<typeof against>): string {
	return `  ${name}: ${change > 0 ? '+' : ''}${change} mistakes against the base (95% from ${low} to ${high}); ${better} conversations better, ${worse} worse`;
}
