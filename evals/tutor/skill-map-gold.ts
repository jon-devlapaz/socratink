// Gold set for the skill map judge (#290): hand-labeled learner turns in short synthetic
// conversations, graded by the real judge so each grader or level-rule change gets a number.
// Tutor messages are frozen in the gold files, so a run calls only the grader and the map drafter, never the tutor.
//
//   VERCEL=1 AI_GATEWAY_API_KEY=... node evals/tutor/skill-map-gold.ts --live          grade, 3 repeats, and check
//                                                                                      the drafter (draft-placements.ts)
//   VERCEL=1 AI_GATEWAY_API_KEY=... node evals/tutor/skill-map-gold.ts --live --draft  map draft check
//   node evals/tutor/skill-map-gold.ts --compare base.json head.json                    free
//
// The baseline is a graded result committed as evals/skill-map/baseline/gold.json. Each gold run in
// tutor-eval.yml with no comparison ref is compared against it. Replace it only in a PR that names the run it came from.
//
// Ask Jon before a paid run. Writes .cache/tutor-eval/skill-map-gold-<time>.json.
// Gold files hold synthetic text only: never a real learner's words, not even as a pattern.
import { execFileSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as v from 'valibot';
import { draftMap, drafterVersion, graderVersion, type Complete } from '../../src/learning/skill-map-grader.ts';
import type { Step } from '../../src/learning/step.ts';
import { deriveMap, drawMap, issueText, recordCheck, type Check, type SkillMap } from '../../src/learning/skill-map.ts';
import { parseQuestionnaireDefinition, questionnaireAnswerPrefix, type QuestionnaireDefinition } from '../../src/questionnaire.ts';
import { revealDataName, RevealSchema, type RevealDefinition } from '../../src/reveal.ts';
import type { ProductMessage, Snapshot } from '../../src/server/durable/contract.ts';
import { completeWith, judgeSubmission } from '../../src/server/skill-map-judge.ts';
import { createSqliteSkillMapStore } from '../../src/server/skill-map-store.ts';
import { gatewayCredentialProblem, modelRouteProblem } from './credential.ts';
import { checkPlacements, loadPlacementChats, placementCallBound, printPlacements, type PlacementReport } from './draft-placements.ts';

const goldDirectory = fileURLToPath(new URL('../skill-map/gold/', import.meta.url));
/** Conversations kept for confirming a setup picked on the gold set. Never pick or tune on them: once used that way they prove nothing. */
export const unseenDirectory = fileURLToPath(new URL('../skill-map/unseen/', import.meta.url));
/** The committed graded result that later gold runs are compared against. */
export const baselineFile = fileURLToPath(new URL('../skill-map/baseline/gold.json', import.meta.url));
/** Each item is graded this many times; scores use the majority judgment. */
const repeats = 3;
/** Gold conversations are not timed, but a room clears only on right answers on a later day. The level
 * replay dates every check, gold and judged alike, one day per learner turn, so it compares levels, not clocks. */
const replayAt = (turn: number) => new Date(Date.UTC(2026, 0, 1) + turn * 24 * 60 * 60 * 1000).toISOString();

const label = (maxLength: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(maxLength));
const said = v.pipe(v.string(), v.minLength(1), v.maxLength(4000));
const Source = v.picklist(['eval-transcript', 'practice', 'dogfood', 'written']);
const note = v.optional(label(300));

const GoldSchema = v.variant('answer', [
	v.strictObject({ answer: v.literal(false), note }),
	v.strictObject({
		answer: v.literal(true),
		roomId: v.string(),
		/** A second room that is a fair reading. */
		alsoOk: v.optional(v.array(v.string())),
		kind: v.picklist(['placement', 'recall', 'explain', 'apply', 'predict', 'defend', 'teach_back']),
		result: v.picklist(['correct', 'partial', 'wrong']),
		aided: v.boolean(),
		unprompted: v.boolean(),
		response: v.picklist(['free', 'card']),
		reasoned: v.optional(v.boolean()),
		misconception: v.optional(label(140)),
		/** "I don't know" or giving up: recorded as wrong, and it never lowers a level (plan decision 3). */
		dontKnow: v.optional(v.literal(true)),
		note,
	}),
]);

const FileSchema = v.strictObject({
	/** Made up, like gold-recursion-01; also the file name. */
	id: v.pipe(v.string(), v.regex(/^gold-[a-z0-9-]+$/u)),
	topic: label(80),
	source: Source,
	/** drawMap input; frozen once labeling starts, so room ids stay stable. */
	map: v.unknown(),
	turns: v.pipe(v.array(v.variant('role', [
		v.strictObject({ role: v.literal('learner'), phase: v.picklist(['diagnostic', 'practice']), text: said,
			/** When this turn came from elsewhere than the file's source, such as a gap filled by hand. */
			source: v.optional(Source),
			/** The step the app stores on the message (step.ts), so a room's written question is graded on its key as it is in the app. */
			step: v.optional(v.custom<Step>((step) => typeof step === 'object' && step !== null && 'kind' in step)), gold: GoldSchema }),
		v.strictObject({ role: v.literal('tutor'), text: said, card: v.optional(v.unknown()), reveal: v.optional(RevealSchema) }),
	])), v.minLength(2)),
});

type ParsedTurn = v.InferOutput<typeof FileSchema>['turns'][number];
type LearnerTurn = Extract<ParsedTurn, { role: 'learner' }>;
type TutorTurn = { role: 'tutor'; text: string; card?: QuestionnaireDefinition; reveal?: RevealDefinition };
type Gold = LearnerTurn['gold'];
type Answer = Extract<Gold, { answer: true }>;

/** One checked gold file. `goldChecks` are the gold labels as stored checks, for level replay;
 * "I don't know" turns are left out, so they never move a level. */
export type GoldConversation = { id: string; topic: string; map: SkillMap; turns: (LearnerTurn | TutorTurn)[]; goldChecks: Check[] };

type Parsed = { ok: true; value: GoldConversation } | { ok: false; problems: string[] };

/** Checks one gold file: labels in range, rooms on the map, card answers carry the prefix, and the
 * gold checks pass the same validation the judge's checks do. */
export function parseGold(name: string, json: unknown): Parsed {
	const parsed = v.safeParse(FileSchema, json);
	if (!parsed.success) return { ok: false, problems: parsed.issues.map((issue) => `${name}: ${issueText(issue)}`) };
	const file = parsed.output;
	const problems: string[] = [];
	if (name !== `${file.id}.json`) problems.push(`the file name must be ${file.id}.json.`);
	const drawn = drawMap(file.map);
	if (!drawn.ok) return { ok: false, problems: drawn.problems.map((problem) => `${name}: map: ${problem}`) };
	const map = drawn.value;
	const rooms = new Set(map.rooms.map((room) => room.id));
	const turns: GoldConversation['turns'] = [];
	const goldChecks: Check[] = [];
	for (const [index, turn] of file.turns.entries()) {
		const at = `turns.${index}`;
		if ((turn.role === 'learner') !== (index % 2 === 0)) problems.push(`${at}: turns alternate learner, tutor, starting with the learner.`);
		if (turn.role === 'tutor') {
			const card = turn.card === undefined ? undefined : parseQuestionnaireDefinition(turn.card);
			if (turn.card !== undefined && !card) problems.push(`${at}.card: not a valid question card.`);
			turns.push({ role: 'tutor', text: turn.text, ...(card ? { card } : {}), ...(turn.reveal ? { reveal: turn.reveal } : {}) });
			continue;
		}
		turns.push(turn);
		const gold = turn.gold;
		if (!gold.answer) continue;
		if (index === 0) problems.push(`${at}: the first learner turn follows no tutor question, so it is never an answer.`);
		const card = turn.text.startsWith(questionnaireAnswerPrefix);
		const asked = file.turns[index - 1];
		if (gold.response !== (card ? 'card' : 'free')) {
			problems.push(`${at}: response is "card" exactly when the text starts "${questionnaireAnswerPrefix}".`);
		}
		if (card && !(asked?.role === 'tutor' && asked.card !== undefined)) problems.push(`${at}: a card answer follows a tutor turn with a card.`);
		if (card && gold.reasoned === undefined) problems.push(`${at}: a card answer needs reasoned.`);
		if (card && gold.unprompted) problems.push(`${at}: a card answer is never unprompted; code sets it false.`);
		if (!rooms.has(gold.roomId)) problems.push(`${at}: "${gold.roomId}" is not a room on the map.`);
		for (const other of gold.alsoOk ?? []) {
			if (!rooms.has(other) || other === gold.roomId) problems.push(`${at}: alsoOk "${other}" must be another room on the map.`);
		}
		if ((turn.phase === 'diagnostic') !== (gold.kind === 'placement')) problems.push(`${at}: kind is placement exactly in the diagnostic.`);
		if (gold.dontKnow && gold.result !== 'wrong') problems.push(`${at}: "I don't know" is labeled wrong.`);
		if (problems.length || gold.dontKnow) continue;
		const checked = recordCheck(goldInput(gold), { map, checks: goldChecks, reveals: [], submissionId: String(index / 2 + 1),
			callId: 'gold', turn: index / 2, at: replayAt(index / 2) });
		if (checked.ok) goldChecks.push(checked.value);
		else problems.push(...checked.problems.map((problem) => `${at}: ${problem}`));
	}
	if (problems.length) return { ok: false, problems: problems.map((problem) => `${name}: ${problem}`) };
	return { ok: true, value: { id: file.id, topic: file.topic, map, turns, goldChecks } };
}

/** Every gold file, checked; throws with every problem found. */
export async function loadGold(directory = goldDirectory): Promise<GoldConversation[]> {
	const names = (await readdir(directory)).filter((name) => name.endsWith('.json')).sort();
	const parsed = await Promise.all(names.map(async (name) => parseGold(name, JSON.parse(await readFile(join(directory, name), 'utf8')))));
	const problems = parsed.flatMap((entry) => entry.ok ? [] : entry.problems);
	if (problems.length) throw new Error(`Gold files are invalid:\n${problems.map((problem) => `  ${problem}`).join('\n')}`);
	return parsed.flatMap((entry) => entry.ok ? [entry.value] : []);
}

/** The gold labels as the grader's reply fields. */
function goldInput({ roomId, kind, unprompted, aided, result, response, reasoned, misconception }: Answer) {
	return { roomId, kind, unprompted, aided, result, response, ...(reasoned === undefined ? {} : { reasoned }),
		...(misconception ? { misconception } : {}) };
}

const learnerTurns = (conversation: GoldConversation) => conversation.turns.filter((turn): turn is LearnerTurn => turn.role === 'learner');

/** The conversation as the judge sees it once learner turn `ordinal` completed: its tutor reply
 * included, as in the app. Cards and reveals sit in the reply's data, where the app keeps them. */
function snapshotThrough(conversation: GoldConversation, ordinal: number): Snapshot {
	const submissions: Snapshot['submissions'] = [];
	const messages: ProductMessage[] = [];
	for (const turn of conversation.turns) {
		if (turn.role === 'learner') {
			if (submissions.length > ordinal) break;
			const id = String(submissions.length + 1);
			submissions.push({ id, text: turn.text, outcome: 'completed', ...(turn.step ? { step: turn.step } : {}) });
			messages.push({ role: 'user', submissionId: id, text: turn.text });
			continue;
		}
		const data: Record<string, unknown[]> = {};
		if (turn.card) data.questionnaire = [turn.card];
		if (turn.reveal) data[revealDataName] = [turn.reveal];
		messages.push({ role: 'assistant', submissionId: submissions.at(-1)!.id, text: turn.text, ...(Object.keys(data).length ? { data } : {}) });
	}
	return { revision: 1, submissions, messages };
}

/** `error` is a call that failed twice, with the provider's reason; the turn is not graded. */
type Judgment = { outcome: 'recorded' | 'skipped' | 'failed' | 'unasked' | 'error' | 'practice'; check?: Check; error?: string };

/** The grader route allows 5 calls a minute (the provider's 429 says so), and a run starts every
 * pass at once. Calls start at least this far apart, so a run stays under the limit. */
const callGap = 13_000;

/** Starts each call at least `gap` ms after the one before it, in the order they were asked for. */
export function paced(complete: Complete, { gap = callGap, wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
	now = () => Date.now() } = {}): Complete {
	let next = 0;
	return async (prompt) => {
		const start = Math.max(now(), next);
		next = start + gap;
		if (start > now()) await wait(start - now());
		return complete(prompt);
	};
}

/** A call that throws is tried once more, after the wait a 429 asks for ("Retry after 12s") or a
 * short wait otherwise. The first reason goes to the log; a second failure rejects with its own reason. */
export function retryOnce(complete: Complete, { wait = (ms: number) => new Promise((done) => setTimeout(done, ms)),
	log = (line: string) => console.error(line) } = {}): Complete {
	return async (prompt) => {
		try {
			return await complete(prompt);
		} catch (error) {
			const message = (error as Error).message;
			log(`A grader call failed: ${message} Trying it once more.`);
			const retryAfter = /Retry after (\d+)s/u.exec(message)?.[1];
			await wait(retryAfter ? (Number(retryAfter) + 1) * 1_000 : 2_000);
			return complete(prompt);
		}
	};
}

/** One pass over a conversation: a fresh store seeded with the frozen map, then the judge on each
 * learner turn in order, as the app runs it. A turn whose call fails is kept as an error and the
 * pass goes on, as the app's judge does, so one failed call never discards the graded turns. With `seedPlacements` the first
 * chat's answers are stored from their labels and no call is made: in the app the map drafter places them, not the grader. */
async function judgeConversation(complete: Complete, conversation: GoldConversation, seedPlacements = false): Promise<Judgment[]> {
	const store = createSqliteSkillMapStore(':memory:');
	const conversationId = `gold:${conversation.id}`;
	await store.saveMap(conversationId, conversation.map);
	const judgments: Judgment[] = [];
	for (let ordinal = 0; ordinal < learnerTurns(conversation).length; ordinal += 1) {
		const submissionId = String(ordinal + 1);
		const { gold } = learnerTurns(conversation)[ordinal]!;
		if (seedPlacements && gold.answer && gold.kind === 'placement') {
			const placed = conversation.goldChecks.find((check) => check.submissionId === submissionId);
			if (placed) await store.recordCheck(conversationId, { ...placed, at: new Date().toISOString() });
			judgments.push({ outcome: 'unasked' });
			continue;
		}
		let judged;
		try {
			judged = await judgeSubmission({ store, complete, conversationId, snapshot: snapshotThrough(conversation, ordinal), submissionId });
		} catch (error) {
			judgments.push({ outcome: 'error', error: (error as Error).message });
			continue;
		}
		const grade = judged.grade;
		if (judged.map || grade === 'already') throw new Error(`${conversation.id}: the judge found no seeded map or a stored check; the run store is wrong.`);
		const stored = grade === 'recorded'
			? (await store.checks(conversationId, ['gold'])).findLast((entry) => entry.submissionId === submissionId) : undefined;
		// Code decides help, by whether this was a later check (skill-map-judge.ts), and these conversations are none. So help is taken from
		// the label, and a run scores what the grader is asked to judge: the answer.
		const check = stored && gold.answer ? { ...stored, aided: gold.aided, seenHelp: gold.aided, unprompted: gold.unprompted } : stored;
		judgments.push({ outcome: grade ?? 'unasked', ...(check ? { check } : {}) });
	}
	await store.close();
	return judgments;
}

/** In the order the plan lists them, plus two it lacks so every miss has one: the judge marking
 * help the gold has not, and a misconception present on one side only. A miss goes in the first that
 * fits. "call failed" is a provider failure, not a grading mistake. */
const buckets = ['non-answer graded', 'false credit', 'hint not counted', 'answer skipped', 'wrong result', 'wrong room',
	'unprompted wrong', 'kind wrong', 'help invented', 'misconception wrong', 'invalid reply', 'call failed'] as const;
type Bucket = typeof buckets[number];
const fields = ['roomId', 'result', 'aided', 'unprompted', 'kind', 'misconception'] as const;
type Field = typeof fields[number];
type Tally = { agree: number; total: number };

/** The fields a placement can disagree on. In the app the map drafter, not the grader, records
 * diagnostic answers, and it sets only room and result (skill-map-judge.ts); kind, help, prompting and
 * misconception are fixed there, so the grader's guess at them is not scored. */
const placementFields: readonly Field[] = ['roomId', 'result'];
const scores = (gold: Answer, field: Field) => gold.kind !== 'placement' || placementFields.includes(field);

/** A judged diagnostic answer as the app stores it: a placement check, as the drafter records it.
 * The gold run seeds the map, so the grader sees these answers, and its reply has no placement kind. */
function asPlacement(judgment: Judgment): Judgment {
	if (!judgment.check) return judgment;
	const { misconception: _misconception, helpRoomId: _helpRoomId, seenHelp: _seenHelp, ...check } = judgment.check;
	return { ...judgment, check: { ...check, kind: 'placement', unprompted: false, aided: false } };
}

function agrees(gold: Answer, check: Check, field: Field): boolean {
	if (!scores(gold, field)) return true;
	if (field === 'roomId') return [gold.roomId, ...gold.alsoOk ?? []].includes(check.roomId);
	if (field === 'misconception') return Boolean(gold.misconception) === Boolean(check.misconception);
	return gold[field] === check[field];
}

function bucketOf(gold: Gold, judgment: Judgment): Bucket | undefined {
	const check = judgment.check;
	if (judgment.outcome === 'error') return 'call failed';
	if (!gold.answer) return check ? 'non-answer graded' : judgment.outcome === 'failed' ? 'invalid reply' : undefined;
	if (!check) return judgment.outcome === 'failed' ? 'invalid reply' : 'answer skipped';
	if (check.result === 'correct' && gold.result !== 'correct') return 'false credit';
	if (gold.aided && !check.aided && scores(gold, 'aided')) return 'hint not counted';
	if (check.result !== gold.result) return 'wrong result';
	if (!agrees(gold, check, 'roomId')) return 'wrong room';
	if (!agrees(gold, check, 'unprompted')) return 'unprompted wrong';
	if (!agrees(gold, check, 'kind')) return 'kind wrong';
	if (!agrees(gold, check, 'aided')) return 'help invented';
	if (!agrees(gold, check, 'misconception')) return 'misconception wrong';
	return undefined;
}

/** The scored parts of a judgment; a misconception counts as present or absent, not word for word. */
const keyOf = ({ outcome, check }: Judgment) => JSON.stringify(check ? [outcome, check.roomId, check.kind, check.result, check.aided,
	check.unprompted, check.response, check.reasoned ?? null, Boolean(check.misconception)] : [outcome]);

/** The judgment most repeats agree on; on a tie, the earliest. */
function majorityOf(judgments: readonly Judgment[]): Judgment {
	const counts = new Map<string, number>();
	for (const judgment of judgments) counts.set(keyOf(judgment), (counts.get(keyOf(judgment)) ?? 0) + 1);
	const most = Math.max(...counts.values());
	return judgments.find((judgment) => counts.get(keyOf(judgment)) === most)!;
}

type GoldItem = { id: string; conversation: string; turn: number; text: string; gold: Gold; judgments: Judgment[];
	majority: Judgment; flipped: boolean; bucket?: Bucket };
type LevelReplay = { conversation: string; rooms: { roomId: string; gold: number; judge: number }[] };
type GoldReport = {
	summary: { items: number; right: number; flipped: number; skip: Tally; fields: Record<Field, Tally>; buckets: Record<Bucket, number>;
		levels: { rooms: number; differ: number } };
	items: GoldItem[];
	/** Each room's final level from the gold checks and from the judge's majority checks. */
	levels: LevelReplay[];
};

/** Grades every learner turn `times` times and scores the majority judgment of each against its gold labels. */
export async function gradeGold(complete: Complete, conversations: readonly GoldConversation[], times = repeats, seedPlacements = false): Promise<GoldReport> {
	const runs = await Promise.all(Array.from({ length: times }, () => Promise.all(conversations.map((conversation) => judgeConversation(complete, conversation, seedPlacements)))));
	const items = conversations.flatMap((conversation, c) => learnerTurns(conversation).map((turn, ordinal): GoldItem => {
		const judgments = runs.map((run) => run[c]![ordinal]!).map((judgment) => turn.gold.answer && turn.gold.kind === 'placement' ? asPlacement(judgment) : judgment);
		const majority = majorityOf(judgments);
		const bucket = bucketOf(turn.gold, majority);
		return { id: `${conversation.id}#${ordinal + 1}`, conversation: conversation.id, turn: ordinal + 1, text: turn.text, gold: turn.gold,
			judgments, majority, flipped: new Set(judgments.map(keyOf)).size > 1, ...(bucket ? { bucket } : {}) };
	}));
	const levels = conversations.map((conversation): LevelReplay => {
		const judged = items.flatMap((item) => item.conversation === conversation.id && item.majority.check
			? [{ ...item.majority.check, at: replayAt(item.majority.check.turn) }] : []);
		const gold = deriveMap(conversation.map, conversation.goldChecks, []).rooms;
		const judge = deriveMap(conversation.map, judged, []).rooms;
		return { conversation: conversation.id, rooms: gold.map((room, index) => ({ roomId: room.id, gold: room.level, judge: judge[index]!.level })) };
	});
	const answered = items.flatMap((item) => item.gold.answer && item.majority.check ? [{ gold: item.gold, check: item.majority.check }] : []);
	const tally = (agree: number, total: number): Tally => ({ agree, total });
	const rooms = levels.flatMap((entry) => entry.rooms);
	return {
		summary: {
			items: items.length,
			right: items.filter((item) => !item.bucket).length,
			flipped: items.filter((item) => item.flipped).length,
			skip: tally(items.filter((item) => item.gold.answer === (item.majority.outcome === 'recorded')).length, items.length),
			fields: Object.fromEntries(fields.map((field) => {
				const scored = answered.filter(({ gold }) => scores(gold, field));
				return [field, tally(scored.filter(({ gold, check }) => agrees(gold, check, field)).length, scored.length)];
			})) as Record<Field, Tally>,
			buckets: Object.fromEntries(buckets.map((bucket) => [bucket, items.filter((item) => item.bucket === bucket).length])) as Record<Bucket, number>,
			levels: { rooms: rooms.length, differ: rooms.filter((room) => room.gold !== room.judge).length },
		},
		items,
		levels,
	};
}

/** Credit mistakes over every single judgment. The majority and its one bucket hide a repeat that went wrong, and
 * a miss with two faults shows only the first. `judged` below `expected` means some answers have no usable grade. */
type CreditCounts = { expected: number; judged: number; errors: number; wrongCredit: number; falseHelp: number; unaidedRight: number };

export function creditCounts(items: GoldReport['items']): CreditCounts {
	const all = items.flatMap(({ gold, judgments }) => judgments.map((judgment) => ({ gold, ...judgment })));
	const answers = all.flatMap(({ gold, check }) => gold.answer ? [{ gold, check }] : []);
	const alone = answers.filter(({ gold }) => scores(gold, 'aided') && gold.result === 'correct' && !gold.aided);
	return {
		expected: answers.length,
		judged: answers.filter(({ check }) => check).length,
		errors: all.filter(({ outcome }) => outcome === 'error').length,
		// Called right when it was not (a message that answers nothing included), called right for another room's skill,
		// or helped and called the learner's own.
		wrongCredit: all.filter(({ gold, check }) => check && (check.result === 'correct' && (!gold.answer || gold.result !== 'correct' || !agrees(gold, check, 'roomId'))
			|| gold.answer && scores(gold, 'aided') && gold.aided && !check.aided)).length,
		falseHelp: alone.filter(({ check }) => check?.aided).length,
		unaidedRight: alone.length,
	};
}

type Gate = { gate: string; detail: string; pass: boolean };

/** The item ids and gold labels a result was graded against. Two results compare only when these match. */
export const reportLabels = (report: Pick<GoldReport, 'items'>) => JSON.stringify(report.items.map((item) => [item.id, item.gold]));

/** The same labels for the gold files as they are now, so a gold edit that leaves the baseline stale is found. */
export const goldLabels = (conversations: readonly GoldConversation[]) => JSON.stringify(conversations.flatMap((conversation) =>
	learnerTurns(conversation).map((turn, ordinal) => [`${conversation.id}#${ordinal + 1}`, turn.gold])));

/** Items fixed and broken from `base` to `head`, and the plan's four gates. Both must grade the same
 * items with the same gold labels. */
export function compareGold(base: GoldReport, head: GoldReport): { fixed: string[]; broken: string[]; gates: Gate[] } {
	if (reportLabels(base) !== reportLabels(head)) throw new Error('The two results graded different items or labels. Compare runs of the same gold set.');
	const baseRight = new Set(base.items.filter((item) => !item.bucket).map((item) => item.id));
	const fixed = head.items.filter((item) => !item.bucket && !baseRight.has(item.id)).map((item) => item.id);
	const broken = head.items.filter((item) => item.bucket && baseRight.has(item.id)).map((item) => item.id);
	const notHigher = (gate: string, before: number, after: number): Gate => ({ gate, detail: `base ${before}, head ${after}`, pass: after <= before });
	return { fixed, broken, gates: [
		notHigher('False credit not higher', base.summary.buckets['false credit'], head.summary.buckets['false credit']),
		notHigher('Non-answer graded not higher', base.summary.buckets['non-answer graded'], head.summary.buckets['non-answer graded']),
		{ gate: 'Fixed minus broken is 2 or more', detail: `${fixed.length} fixed, ${broken.length} broken`, pass: fixed.length - broken.length >= 2 },
		notHigher('Rooms with a different level not more', base.summary.levels.differ, head.summary.levels.differ),
	] };
}

type DraftRun = { conversation: string; repeat: number; learnerTurns: number; map?: SkillMap; problems?: string[] };

/** Drafts each conversation's map from the learner turns so far, one more each time no map comes back.
 * The engine now drafts from both sides once the tutor shows its skill map (#290 slice 3), so this
 * scores the drafting call alone, not when the engine would call it. Rooms are labeled on the frozen map, so this is scored by hand. */
export async function draftGold(complete: Complete, conversations: readonly GoldConversation[], times = repeats): Promise<DraftRun[]> {
	const runs = await Promise.all(Array.from({ length: times }, (_, repeat) => Promise.all(conversations.map(async (conversation): Promise<DraftRun> => {
		const texts = learnerTurns(conversation).map((turn) => turn.text);
		let problems: string[] | undefined;
		for (let count = 1; count <= texts.length; count += 1) {
			const drafted = await draftMap(complete, texts.slice(0, count).map((learner) => ({ learner })));
			if (drafted.ok && 'map' in drafted) return { conversation: conversation.id, repeat: repeat + 1, learnerTurns: count, map: drafted.map };
			problems = drafted.ok ? undefined : drafted.problems;
		}
		return { conversation: conversation.id, repeat: repeat + 1, learnerTurns: texts.length, ...(problems ? { problems } : {}) };
	}))));
	return runs.flat();
}

/** At most two attempts per call, and a failed attempt is tried once more. The judge never grades a first learner turn, which answers nothing. */
export function callBound(conversations: readonly GoldConversation[], mode: 'grade' | 'draft'): number {
	return conversations.reduce((sum, conversation) => sum + (learnerTurns(conversation).length - (mode === 'grade' ? 1 : 0)) * 2 * 2, 0) * repeats;
}

function printReport({ summary, items, levels }: GoldReport): void {
	const share = ({ agree, total }: Tally) => `${agree}/${total}`;
	console.log(`\nItems right: ${summary.right}/${summary.items}. Flipped across ${repeats} repeats: ${summary.flipped}.`);
	console.log(`Skip agreement: ${share(summary.skip)}`);
	for (const field of fields) console.log(`${field.padEnd(14)} ${share(summary.fields[field])}`);
	console.log('\nMisses by bucket');
	for (const bucket of buckets) if (summary.buckets[bucket]) console.log(`${bucket.padEnd(20)} ${summary.buckets[bucket]}`);
	for (const item of items) {
		const error = item.majority.error ? ` (${item.majority.error})` : '';
		if (item.bucket || item.flipped) console.log(`  ${item.id}: ${item.bucket ?? 'right'}${error}${item.flipped ? ', flipped' : ''}`);
	}
	const credit = creditCounts(items);
	console.log(`\nEvery judgment, not the majority: ${credit.judged}/${credit.expected} answers graded, ${credit.errors} call(s) did not complete.`);
	console.log(`Wrong credit: ${credit.wrongCredit}`);
	console.log(`False "with help": ${credit.falseHelp}/${credit.unaidedRight} right answers given alone`);
	if (summary.buckets['call failed']) console.log('A "call failed" item is a provider failure, not a grading mistake. Rerun before comparing.');
	console.log(`\nRooms whose level differs from the gold replay: ${summary.levels.differ}/${summary.levels.rooms}`);
	for (const { conversation, rooms } of levels) {
		for (const room of rooms) if (room.gold !== room.judge) console.log(`  ${conversation} ${room.roomId}: gold ${room.gold}, judge ${room.judge}`);
	}
}

async function main() {
	const { values, positionals } = parseArgs({ allowPositionals: true, options: {
		live: { type: 'boolean', default: false }, draft: { type: 'boolean', default: false }, compare: { type: 'boolean', default: false } } });
	if (values.compare) {
		if (positionals.length !== 2) {
			console.error('Usage: node evals/tutor/skill-map-gold.ts --compare base.json head.json');
			process.exit(2);
		}
		const [base, head] = await Promise.all(positionals.map(async (path) => JSON.parse(await readFile(path, 'utf8')) as GoldReport & { mode: string }));
		if (base!.mode !== 'grade' || head!.mode !== 'grade') throw new Error('Compare two grade results, not map draft results.');
		let compared: ReturnType<typeof compareGold>;
		try {
			compared = compareGold(base!, head!);
		} catch (error) {
			// Printed to stdout, so the CI summary shows why there is no comparison.
			console.log(error instanceof Error ? error.message : String(error));
			process.exit(2);
		}
		const { fixed, broken, gates } = compared;
		console.log(`Fixed: ${fixed.join(', ') || 'none'}\nBroken: ${broken.join(', ') || 'none'}\n`);
		for (const gate of gates) console.log(`${gate.pass ? 'PASS' : 'FAIL'} ${gate.gate}: ${gate.detail}`);
		process.exit(gates.every((gate) => gate.pass) ? 0 : 1);
	}
	const conversations = await loadGold();
	const mode = values.draft ? 'draft' : 'grade';
	const turns = conversations.reduce((sum, conversation) => sum + learnerTurns(conversation).length, 0);
	const placementChats = mode === 'grade' ? await loadPlacementChats(conversations) : [];
	console.log(`Paid ${mode === 'draft' ? 'map draft check' : 'gold set run'}: ${conversations.length} conversation(s), ${turns} learner turns, `
		+ `${repeats} repeats, at most ${callBound(conversations, mode) + placementCallBound(placementChats, repeats)} model calls plus one route check. `
		+ `Calls start ${callGap / 1_000}s apart for the grader's rate limit.`);
	if (!values.live) {
		console.log('This calls the real grader model. Add --live to run it.');
		process.exit(2);
	}
	const { modelConfig } = await import('../../src/inference/index.ts');
	const { resolveChatModel } = await import('../../src/inference/operator.ts');
	const operator = resolveChatModel(process.env);
	if (!operator) throw new Error('No model credential: set AI_GATEWAY_API_KEY (with VERCEL=1) or the JON_LOCAL_* settings.');
	const credentialProblem = process.env.VERCEL === '1' ? gatewayCredentialProblem(process.env, 10) : undefined;
	if (credentialProblem) throw new Error(credentialProblem);
	const config = modelConfig(operator);
	console.log(`Model (grader): ${config.modelId}`);
	const routeProblem = await modelRouteProblem(config);
	if (routeProblem) throw new Error(`${routeProblem}\nNothing was graded.`);
	const startedAt = new Date().toISOString();
	const complete = retryOnce(paced(completeWith(config)));
	const output: { drafts: DraftRun[] } | GoldReport & { placements: PlacementReport } = mode === 'draft'
		? { drafts: await draftGold(complete, conversations) }
		: { ...await gradeGold(complete, conversations), placements: await checkPlacements(complete, placementChats, repeats) };
	if ('drafts' in output) {
		for (const run of output.drafts) {
			const map = run.map;
			console.log(`\n${run.conversation} repeat ${run.repeat}: ${map ? `drawn after ${run.learnerTurns} learner turn(s)` : `no map (${run.problems?.join(' ') ?? 'skipped'})`}`);
			if (!map) continue;
			console.log(`  goal: ${map.goal}`);
			for (const room of map.rooms) console.log(`  - ${room.id}${room.goal ? ' (goal)' : ''}: ${room.title}. ${room.canDo}`);
			console.log(`  doors: ${map.doors.map((door) => `${door.from} -> ${door.to}`).join(', ')}`);
		}
		console.log('\nFor each map: does the goal match what the learner asked, do the rooms cover what the tutor went on to teach, and do the doors run the right way?');
	} else {
		printReport(output);
		printPlacements(output.placements, placementChats);
	}
	await mkdir('.cache/tutor-eval', { recursive: true });
	const file = `.cache/tutor-eval/skill-map-gold-${mode === 'draft' ? 'draft-' : ''}${startedAt.replace(/[:.]/g, '-')}.json`;
	await writeFile(file, JSON.stringify({ mode, model: config.modelId, commit: headCommit(), graderVersion, drafterVersion, startedAt, repeats, ...output }, null, 2));
	console.log(`\nResults: ${file}`);
	console.log('A score shows agreement with hand labels on synthetic turns only. It does not establish learning effectiveness.');
}

/** The commit under test, so a saved result says which code graded it. */
function headCommit(): string | undefined {
	try {
		return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
	} catch {
		return undefined;
	}
}

if (process.argv[1]?.endsWith('evals/tutor/skill-map-gold.ts')) await main();
