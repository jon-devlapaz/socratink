// What the grader's disagreements with gold labels would cost a learner. Free: it reads a finished gold
// run (the tutor-eval-results artifact's candidate.json) and calls no model.
//
//   node evals/tutor/credit-impact.ts path/to/candidate.json
//
// The gold report scores each item's majority judgment and names only its first error. This replays every
// stored judgment on its own through the real progress, schedule, map mark, Journal and north-star code,
// from four starting states, and lists every place where it and the gold label lead to different results.
import { readFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { nextCheckAt } from '../../src/learning/check-schedule.ts';
import { journalView } from '../../src/learning/journal-view.ts';
import { mapView, markOf } from '../../src/learning/skill-map-view.ts';
import { deriveMap, helpInForce, type Check, type SkillMap } from '../../src/learning/skill-map.ts';
import { taughtThenRight } from '../../src/learning/taught-then-right.ts';
import { loadGold, type GoldConversation } from './skill-map-gold.ts';

/** Where the learner stands in the answer's room before the answer:
 * - `new`: the answer is the first in the room.
 * - `oneFromClear`: a right diagnostic and an unprompted recall a day earlier; one more right answer of
 *   their own a day on clears it.
 * - `afterMiss`: a right diagnostic, then a miss a day earlier that lowered the room.
 * - `dueCheck`: the tutor taught the room a day earlier; this answer is the later try the north star counts. */
const starts = ['new', 'oneFromClear', 'afterMiss', 'dueCheck'] as const;
type Start = typeof starts[number];

type Measure = 'clear wrongly given' | 'clear withheld' | 'level' | 'recall step' | 'mark' | 'schedule' | 'journal' | 'north star';
const measures: readonly Measure[] = ['clear wrongly given', 'clear withheld', 'level', 'recall step', 'mark', 'schedule', 'journal', 'north star'];

type Judgment = { outcome: string; check?: Check };
export type AuditItem = { id: string; conversation: string; turn: number; judgments: Judgment[] };
type Finding = { item: string; repeat: number; start: Start; measure: Measure; gold: string; judged: string; disputed: boolean };
type FieldMiss = { item: string; repeat: number; field: string; gold: string; judged: string };
/** Gold labels a reviewer has questioned, by item: a difference that comes only from these fields is reported apart. */
export type Disputed = Readonly<Record<string, readonly string[]>>;
export type Audit = { judgments: number; fields: FieldMiss[]; findings: Finding[] };

/** gold-help-01#2: the question names "base rate" and the learner gives its meaning. The grader prompt calls an
 * answer prompted when the tutor's message named the idea, so both labels are defensible until that is settled. */
const disputedLabels: Disputed = { 'gold-help-01#2': ['unprompted'] };

const day = 24 * 60 * 60 * 1000;
const at = (days: number) => new Date(Date.UTC(2026, 0, 1) + days * day).toISOString();

/** Earlier answers in the room. They are the same on both sides, so only the audited answer differs. */
function priorChecks(start: Start, roomId: string): Check[] {
	const base = { roomId, response: 'free', unprompted: false, aided: false, early: false, callId: 'prior' } as const;
	const placement: Check = { ...base, kind: 'placement', result: 'correct', submissionId: 'p1', turn: 1, at: at(0) };
	if (start === 'oneFromClear') return [placement, { ...base, kind: 'recall', unprompted: true, result: 'correct', submissionId: 'p2', turn: 2, at: at(1) }];
	if (start === 'afterMiss') return [placement, { ...base, kind: 'recall', result: 'wrong', submissionId: 'p2', turn: 2, at: at(1) }];
	if (start === 'dueCheck') return [{ ...base, kind: 'explain', aided: true, result: 'correct', submissionId: 'p1', turn: 1, at: at(0) }];
	return [];
}

/** A map where the room has no doors in, so a room that is not the goal opens and can clear. */
const openRoom = (map: SkillMap, roomId: string): SkillMap => ({ ...map, doors: map.doors.filter((door) => door.to !== roomId) });

/** What a learner sees and what we count, for one room after the answer. */
function outcomes(map: SkillMap, checks: Check[], roomId: string, answer: Check | undefined): Record<Measure, string> {
	const room = deriveMap(map, checks, []).rooms.find((each) => each.id === roomId)!;
	const inRoom = checks.filter((check) => check.roomId === roomId);
	const words = checks.map((check) => ({ submissionId: check.submissionId, words: `answer ${check.submissionId}` }));
	const now = Date.parse(at(3)) + 60 * 60 * 1000;
	const journal = journalView(mapView(map, checks), checks, words, now).rooms.find((each) => each.id === roomId);
	const recall = room.toClear && 'steps' in room.toClear ? room.toClear.steps.find((each) => each.step === 'recall')?.done : undefined;
	const north = taughtThenRight(checks);
	const helped = helpInForce(checks);
	return {
		'clear wrongly given': String(room.cleared),
		'clear withheld': String(room.cleared),
		level: String(room.level),
		'recall step': room.cleared ? 'cleared' : String(recall ?? 'n/a'),
		mark: answer ? markOf(answer, helped(answer)) : 'none',
		schedule: nextCheckAt(inRoom, helped) ?? 'none',
		journal: JSON.stringify(journal ? { due: journal.due, growth: journal.growth ? [journal.growth.first.submissionId, journal.growth.latest.submissionId] : null,
			share: journal.share ?? null, marks: journal.entries.map((entry) => entry.note?.mark ?? null) } : null),
		'north star': `${north.helped} helped, ${north.rightSameSitting} right same sitting, ${north.triedLater} tried later, ${north.rightLater} right later`,
	};
}

const scored = ['roomId', 'result', 'aided', 'unprompted', 'kind', 'response'] as const;

function fieldMisses(gold: Check, judged: Check | undefined): { field: string; gold: string; judged: string }[] {
	if (!judged) return [{ field: 'answer', gold: 'graded', judged: 'skipped' }];
	const misses: { field: string; gold: string; judged: string }[] = scored.filter((field) => gold[field] !== judged[field]).map((field) => ({ field, gold: String(gold[field]), judged: String(judged[field]) }));
	if (Boolean(gold.misconception) !== Boolean(judged.misconception)) {
		misses.push({ field: 'misconception', gold: String(Boolean(gold.misconception)), judged: String(Boolean(judged.misconception)) });
	}
	return misses;
}

/** Replays each judgment of each item against its gold label. Placements are skipped: in the app the map
 * drafter records them, not the grader. */
export function auditItems(conversations: readonly GoldConversation[], items: readonly AuditItem[], disputed: Disputed = disputedLabels): Audit {
	const audit: Audit = { judgments: 0, fields: [], findings: [] };
	for (const item of items) {
		const conversation = conversations.find((each) => each.id === item.conversation);
		const gold = conversation?.goldChecks.find((check) => check.submissionId === String(item.turn));
		if (!conversation || !gold || gold.kind === 'placement') continue;
		const map = openRoom(conversation.map, gold.roomId);
		for (const [index, judgment] of item.judgments.entries()) {
			const repeat = index + 1;
			audit.judgments += 1;
			const judged = judgment.check;
			const misses = fieldMisses(gold, judged);
			audit.fields.push(...misses.map((miss) => ({ item: item.id, repeat, ...miss })));
			// The same judgment with the questioned labels taken as the grader's: what still differs is a confirmed finding.
			const questioned = judged && Object.fromEntries((disputed[item.id] ?? []).map((field) => [field, judged[field as keyof Check]]));
			const time = { submissionId: 'item', turn: 10, callId: 'item', early: false } as const;
			// Code's own view of help (seenHelp) does not depend on the grader, so both sides carry the run's.
			const seen = judged?.seenHelp === undefined ? {} : { seenHelp: judged.seenHelp };
			for (const start of starts) {
				const when = start === 'new' ? at(0) : at(2);
				const goldAnswer: Check = { ...gold, ...seen, ...time, at: when };
				const judgedAnswer: Check | undefined = judged ? { ...judged, ...time, at: when } : undefined;
				const prior = priorChecks(start, gold.roomId);
				const rooms = [...new Set([gold.roomId, judged?.roomId ?? gold.roomId])];
				for (const roomId of rooms) {
					const a = outcomes(map, [...prior, goldAnswer], roomId, roomId === gold.roomId ? goldAnswer : undefined);
					const b = outcomes(map, judgedAnswer ? [...prior, judgedAnswer] : prior, roomId, judgedAnswer?.roomId === roomId ? judgedAnswer : undefined);
					const goldWithQuestioned: Check = { ...goldAnswer, ...questioned };
					const c = questioned && Object.keys(questioned).length ? outcomes(map, [...prior, goldWithQuestioned], roomId, roomId === gold.roomId ? goldWithQuestioned : undefined) : a;
					for (const measure of measures) {
						if (a[measure] === b[measure]) continue;
						if (measure === 'clear wrongly given' && a[measure] !== 'false') continue;
						if (measure === 'clear withheld' && a[measure] !== 'true') continue;
						// A clear closes every step, so the clear itself is the finding, not the step.
						if (measure === 'recall step' && (a[measure] === 'cleared' || b[measure] === 'cleared')) continue;
						audit.findings.push({ item: item.id, repeat, start, measure, gold: a[measure], judged: b[measure], disputed: c[measure] === b[measure] });
					}
				}
			}
		}
	}
	return audit;
}

export function reportText(audit: Audit): string {
	const confirmed = audit.findings.filter((finding) => !finding.disputed);
	const disputed = audit.findings.filter((finding) => finding.disputed);
	const count = (findings: readonly Finding[], measure: Measure) => new Set(findings.filter((each) => each.measure === measure)
		.map((each) => `${each.item}#${each.repeat}`)).size;
	const lines = [`Credit impact: ${audit.judgments} judgments replayed from ${starts.length} starting states each. No model calls.`, '',
		'Judgments that change each result (agreed labels / disputed labels):'];
	for (const measure of measures) lines.push(`  ${measure.padEnd(20)} ${count(confirmed, measure)} / ${count(disputed, measure)}`);
	lines.push('', `Every field the grader disagreed on (${audit.fields.length}):`);
	for (const miss of audit.fields) lines.push(`  ${miss.item} repeat ${miss.repeat}: ${miss.field} gold ${miss.gold}, grader ${miss.judged}`);
	const list = (title: string, findings: readonly Finding[]) => {
		lines.push('', `${title} (${findings.length}):`);
		for (const each of findings) lines.push(`  ${each.item} repeat ${each.repeat}, ${each.start}: ${each.measure}: gold ${each.gold} | grader ${each.judged}`);
	};
	const byItem = new Map<string, Set<string>>();
	for (const each of audit.findings) byItem.set(each.item, (byItem.get(each.item) ?? new Set()).add(`${each.measure} (${each.start})`));
	lines.push('', 'Changed results by item:');
	for (const [item, changed] of byItem) lines.push(`  ${item}: ${[...changed].join(', ')}`);
	list('Changed results on agreed labels', confirmed);
	list('Disputed labels', disputed);
	lines.push('', 'Synthetic gold turns and constructed histories only. This shows what a grading difference would change, not how often learners meet it.');
	return lines.join('\n');
}

if (import.meta.main) {
	const { positionals } = parseArgs({ allowPositionals: true });
	if (positionals.length !== 1) throw new Error('Usage: node evals/tutor/credit-impact.ts path/to/candidate.json');
	const run = JSON.parse(await readFile(positionals[0]!, 'utf8')) as { items: AuditItem[] };
	console.log(reportText(auditItems(await loadGold(), run.items)));
}
