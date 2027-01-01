import { helpedFor } from './help.ts';
import * as v from 'valibot';
import { maxGoalLineLength } from '../config/chat-wire.ts';

/** The typed skill map (#290 stage 1, slice 1). The tutor proposes a map and judges
 * answers; code here validates both and derives every level and room state from the
 * stored checks. The model never sets a level. One map per conversation: the
 * conversation id is the map id. Not yet given to the tutor as tools. */

const roomId = v.pipe(v.string(), v.regex(/^[a-z0-9-]{2,40}$/u));
const text = (maxLength: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(maxLength));

const RoomSchema = v.strictObject({
	id: roomId,
	title: text(60),
	canDo: text(140),
	goal: v.optional(v.boolean()),
	/** Re-draws only: ids from the previous version this room splits from or merges. */
	replaces: v.optional(v.array(roomId)),
});

const DrawMapInputSchema = v.strictObject({
	goal: text(200),
	targetLevel: v.optional(v.picklist([4, 5])),
	rooms: v.pipe(v.array(RoomSchema), v.minLength(4), v.maxLength(10)),
	/** `from` comes before `to`. A hard door, or one with no kind, keeps `to` shut until `from` is cleared: `to` cannot
	 * be done without it. A soft door only suggests the order. `why` names what `to` uses from `from`. */
	doors: v.array(v.strictObject({ from: roomId, to: roomId, kind: v.optional(v.picklist(['hard', 'soft'])), why: v.optional(text(200)) })),
	otherBranches: v.optional(v.array(text(60))),
	/** Re-draws only: what changed and why, shown to the learner. */
	reason: v.optional(text(140)),
});

type DrawMapInput = v.InferOutput<typeof DrawMapInputSchema>;
type Room = DrawMapInput['rooms'][number];
/** The written question of a room drawn from the learner's own page, and the page line it is graded against.
 * Set by code only (`drawPageRoom`); the line is the answer key, so it never goes to the browser. */
type PageRoom = { roomId: string; question: string; line: string;
	/** The learner brought no page: Socratink wrote the line (written-key.ts). */
	written?: true };
/** `kept`: when the learner pressed "Keep this on my map" under a goal from their page (keep-route.ts), and null until they do.
 * Until then the stored map only holds their answer's grade: it is on no list and has no check (Jon, 2026-12-29). Absent on every
 * other map, and on page rooms made before the press existed. */
export type SkillMap = Omit<DrawMapInput, 'targetLevel'> & { version: number; targetLevel: 4 | 5; pageRooms?: PageRoom[]; kept?: string | null };
/** A map its learner has not asked for: nothing may show it, list it or start a visit on it. */
export const unkept = (map: SkillMap | undefined): boolean => map?.kept === null;

/** The line loses its double quotes and control characters, so page text can neither close the quotes the key is
 * shown in nor start a new line in a prompt. */
export const cleanPageLine = (line: string) => line.replaceAll('"', '\'').replace(/\p{Cc}/gu, '').trim();
const PageRoomInputSchema = v.strictObject({
	goal: text(200),
	question: text(300),
	line: v.pipe(v.string(), v.transform(cleanPageLine), v.minLength(20), v.maxLength(maxGoalLineLength)),
	written: v.optional(v.literal(true)),
});

/** Server-set fields (`turn`, `at`, `submissionId`, `callId`) are not part of the input, and the
 * strict object refuses them. */
/** The longest stored note on a learner's wrong idea. The grader cuts a longer one (skill-map-grader.ts). */
export const misconceptionLimit = 140;
const RecordCheckInputSchema = v.strictObject({
	roomId,
	kind: v.picklist(['placement', 'recall', 'explain', 'apply', 'predict', 'defend', 'teach_back']),
	unprompted: v.boolean(),
	aided: v.boolean(),
	result: v.picklist(['correct', 'partial', 'wrong']),
	response: v.picklist(['free', 'card']),
	reasoned: v.optional(v.boolean()),
	confidence: v.optional(v.picklist(['sure', 'unsure'])),
	/** The idea to clear, in the tutor's words, never a quote of the learner. */
	misconception: v.optional(text(misconceptionLimit)),
	/** The learner said they don't know or gave up. Recorded as wrong, and it never lowers a level (#290 decision 3). */
	dontKnow: v.optional(v.literal(true)),
});

export type Check = v.InferOutput<typeof RecordCheckInputSchema> & {
	/** The learner submission this check judges. One effective check per submission and room. */
	submissionId: string;
	/** The tool call that made this judgment. A replay reruns the same call; a correction is a new one. */
	callId: string;
	/** The judged submission's turn, also on a later correction of it. */
	turn: number;
	at: string;
	/** The room was not open when the check was recorded. A later re-draw does not change it. */
	early: boolean;
	/** What made this judgment, so checks from a grader later found wrong can be set aside and levels derived again. */
	by?: CheckSource;
	/** Code's own view of help (seen-help.ts): the tutor's reveal marks or a long explanation, with no grader judgment. Absent on placements and on checks stored before it. */
	seenHelp?: boolean;
	/** The room the help in the answered question was about, when the tutor marked that question as a reveal.
	 * Named by the grader, checked against the map by code. It ties the tutor's reveal to a room, so the
	 * help window and "still helped" rules reach that room and not the room of whatever answer came next. */
	helpRoomId?: string;
	/** Code showed this answer's question under the room's assigned reading or written lesson (room-start.ts),
	 * so the answer is aided. The map names a reading as such, so a learner who had no hint sees why. Absent on older checks. */
	helpFrom?: 'reading' | 'lesson';
	/** This answers a room's written check on a later day (due-check.ts): the count of that room's later checks answered
	 * before it. It says which check this was; `item` says which question. Set by code. */
	later?: number;
	/** The room's written question this answered, as its place in the room's list (curated-maps.ts), so practice can ask
	 * a missed one again (practice-queue.ts). Set by code. Absent on placements, on answers to the tutor's own
	 * questions and on checks stored before it. */
	item?: number;
};

/** The grader prompt version and the model asked. Stamped by the server, never by the model. */
export type CheckSource = { grader: string; model: string };

/** A reveal the tutor marked, at the learner turn it answered. The tutor names no room when it marks
 * one; the grader names it when it grades the answer to that message, and the check stores it as
 * `helpRoomId`. A reveal with no room (one whose answer was never graded, or a placement turn) makes
 * the very next answer aided, whatever room that answer is about. */
export type RoomReveal = { roomId?: string; turn: number;
	/** When the help was given, where a stored check dates it: help wears off by the next sitting (`stillHelped`). */
	at?: string };

/** A reveal in the turn that asked the question or the turn that answers it makes the answer aided. */
const aidedTurns = 1;
/** "A check on content you revealed in the last few turns does not count" (chat-policy.ts). */
const recentRevealTurns = 3;

type Result<T> = { ok: true; value: T } | { ok: false; problems: string[] };

export function drawMap(input: unknown, previous?: SkillMap): Result<SkillMap> {
	const parsed = v.safeParse(DrawMapInputSchema, input);
	if (!parsed.success) return { ok: false, problems: parsed.issues.map(issueText) };
	const drawn = { ...parsed.output, targetLevel: parsed.output.targetLevel ?? 4, version: previous?.version ?? 0 };
	if (previous && JSON.stringify(drawn) === JSON.stringify(previous)) return { ok: true, value: previous };
	const { rooms, doors } = parsed.output;
	const ids = new Set<string>();
	const problems: string[] = [];
	for (const room of rooms) {
		if (ids.has(room.id)) problems.push(`Room id "${room.id}" is used twice.`);
		ids.add(room.id);
	}
	for (const door of doors) {
		for (const end of [door.from, door.to]) if (!ids.has(end)) problems.push(`A door names "${end}", which is not a room.`);
		if (door.from === door.to) problems.push(`Room "${door.from}" cannot require itself.`);
	}
	const goals = rooms.filter((room) => room.goal);
	if (goals.length !== 1) problems.push(`The map needs exactly one goal room; it has ${goals.length}.`);
	const previousIds = new Set(previous?.rooms.map((room) => room.id));
	for (const room of rooms) {
		for (const old of room.replaces ?? []) {
			if (!previousIds.has(old)) problems.push(`Room "${room.id}" replaces "${old}", which is not in the previous map.`);
		}
	}
	if (problems.length) return { ok: false, problems };
	if (hasCycle(rooms, doors)) return { ok: false, problems: ['The doors form a cycle. A room cannot require itself through other rooms.'] };
	const goal = goals[0]!.id;
	for (const room of rooms) {
		if (room.id !== goal && !leadsTo(room.id, goal, doors)) problems.push(`Room "${room.id}" has no path of doors to the goal room.`);
	}
	if (problems.length) return { ok: false, problems };
	return { ok: true, value: { ...drawn, version: drawn.version + 1 } };
}

/** The id of the only room on such a map. */
export const pageRoomId = 'page-1';

/** The one-room map of a goal the learner took from their own page. Built by code, never by the model drafter, so
 * `drawMap` keeps its room count. The room has no goal flag, as no other room comes before it. */
export function drawPageRoom(input: v.InferInput<typeof PageRoomInputSchema>): Result<SkillMap> {
	const parsed = v.safeParse(PageRoomInputSchema, input);
	if (!parsed.success) return { ok: false, problems: parsed.issues.map(issueText) };
	const { goal, question, line, written } = parsed.output;
	const room = v.safeParse(RoomSchema, { id: pageRoomId, title: cut(goal, 60), canDo: cut(goal, 140) });
	if (!room.success) return { ok: false, problems: room.issues.map(issueText) };
	return { ok: true, value: { goal, rooms: [room.output], doors: [], version: 1, targetLevel: 4, pageRooms: [{ roomId: room.output.id, question, line, ...(written ? { written } : {}) }] } };
}

const cut = (words: string, limit: number) => words.length <= limit ? words : `${words.slice(0, limit - 1).trim()}…`;

/** A map's page room, the first or the one named, with its title. Undefined on any other map, and when its room is not on the map. */
export function pageRoomOf(map: SkillMap | undefined, id?: string): (PageRoom & { title: string }) | undefined {
	const page = map?.pageRooms?.find((each) => id === undefined || each.roomId === id);
	const room = page && map?.rooms.find((each) => each.id === page.roomId);
	return page && room && { ...page, title: room.title };
}

/** Check the tutor's judgment against the map, then apply what code knows better than
 * the model: help on the room makes the answer aided, and a card or recent help is
 * never unprompted. */
export function recordCheck(input: unknown, context: {
	map: SkillMap; checks: readonly Check[]; reveals: readonly RoomReveal[];
	submissionId: string; callId: string; turn: number; at: string; by?: CheckSource; seenHelp?: boolean; helpRoomId?: string; later?: number;
}): Result<Check> {
	const parsed = v.safeParse(RecordCheckInputSchema, input);
	if (!parsed.success) return { ok: false, problems: parsed.issues.map(issueText) };
	const check = parsed.output;
	const problems: string[] = [];
	if (!context.map.rooms.some((room) => room.id === check.roomId)) problems.push(`"${check.roomId}" is not a room on the map.`);
	if (check.response === 'free' && check.reasoned !== undefined) problems.push('reasoned applies only to a card answer.');
	if (check.result === 'correct' && check.misconception !== undefined) problems.push('A correct answer has no misconception.');
	if (check.dontKnow && check.result !== 'wrong') problems.push('An "I don\'t know" answer is graded wrong.');
	if (context.helpRoomId !== undefined && !context.map.rooms.some((room) => room.id === context.helpRoomId)) {
		problems.push(`helpRoomId "${context.helpRoomId}" is not a room on the map.`);
	}
	if (problems.length) return { ok: false, problems };
	// A reveal with no room counts on the answer right after it, whatever room that answer is about.
	const helpedRooms = [check.roomId]; // a list, as check:structure allows this one read of the raw signal by its text
	const aided = check.aided || helpedRooms.some((id) => revealedWithin(context.reveals, id, context.turn, aidedTurns));
	const unprompted = check.unprompted && check.response === 'free'
		&& !revealedWithin(helpOnRooms(context.reveals, latestJudgments(context.checks), answerTimes(context.checks)), check.roomId, context.turn, recentRevealTurns)
		&& !revealedWithin(context.reveals, check.roomId, context.turn, aidedTurns);
	const early = !deriveMap(context.map, context.checks, context.reveals).rooms.find((room) => room.id === check.roomId)!.open;
	return { ok: true, value: { ...check, aided, unprompted,
		submissionId: context.submissionId, callId: context.callId, turn: context.turn, at: context.at, early,
		...(context.by ? { by: context.by } : {}), ...(context.seenHelp === undefined ? {} : { seenHelp: context.seenHelp }),
		...(context.helpRoomId === undefined ? {} : { helpRoomId: context.helpRoomId }),
		...(context.later === undefined ? {} : { later: context.later }) } };
}

type Level = 0 | 1 | 2 | 3 | 4 | 5;

/** One rule a room must meet before it clears, in the order a learner usually meets them. Each is a gate in
 * `supportedByCorrect`; `defend` and `teach` apply only on a map whose target is level 5. */
export type ClearStep = 'own' | 'recall' | 'laterDay' | 'defend' | 'teach';

/** What is left before a room clears, from the same rules that clear it, so the learner sees how far along
 * they are without a 0 to 5 score. `answersLeft`: with every step met, each right answer on their own raises
 * the room one step, so this many clear it. In a page room it comes with the first counted answer from memory: each later
 * check is a day after the last, so the later-day rule is met on the way. `waitsOnDoors`: the rooms before it must clear
 * too, whatever answers it has; every other room comes before the goal room. */
export type ToClear = { steps: { step: ClearStep; done: boolean }[]; answersLeft?: number; waitsOnDoors?: true };

type RoomState = {
	id: string; title: string; canDo: string; goal: boolean;
	level: Level; cleared: boolean; open: boolean; fogged: boolean; helped: boolean;
	/** Every help in the room was an assigned reading shown above a room's first question. */
	helpWasReading: boolean;
	lastChecked?: string; openMisconception?: string; confidentError: boolean;
	/** Absent once the room is cleared. */
	toClear?: ToClear;
};

export type MapState = {
	version: number; targetLevel: 4 | 5; rooms: RoomState[];
	here?: string;
	/** Rooms in the order first checked, detours included. An early visit opened nothing. */
	trail: { roomId: string; early: boolean }[];
	clearedCount: number;
};

type Progress = {
	level: Level;
	/** Counting correct checks since the last failed review. */
	counted: Check[];
	levelBeforeMiss?: Level;
	/** The failed review that set levelBeforeMiss: a restore past 3 needs a recall at least laterDayMs after it. */
	missedAt?: Check;
	/** Was cleared once, so a re-draw that adds a door, or a miss in another room, keeps it cleared.
	 * Its own miss ends that, and it waits on the rooms before it again. */
	earnedClear?: boolean;
	helped: boolean;
	/** Help that was not an assigned reading: a reveal, a hint, a lesson or a grader judgment. */
	otherHelp: boolean;
	lastChecked?: string;
	misconception?: string;
	confidentError: boolean;
};

/** Pure: the latest map version plus every stored check and reveal gives each room's
 * level and state. Checks on rooms no longer on the map stay stored and are skipped.
 * A later judgment of the same submission and room is a correction: it replaces the
 * earlier one, which stays stored. */
export function deriveMap(map: SkillMap, checks: readonly Check[], reveals: readonly RoomReveal[]): MapState {
	const progress = new Map(map.rooms.map((room) => {
		const revealed = reveals.some((reveal) => reveal.roomId === room.id) || checks.some((check) => check.helpRoomId === room.id);
		return [room.id, { level: 0, counted: [], confidentError: false, helped: revealed, otherHelp: revealed } as Progress];
	}));
	const goal = map.rooms.find((room) => room.goal)?.id;
	const cleared = (id: string): boolean => {
		const room = progress.get(id)!;
		return (open(id) || room.earnedClear === true) && isCleared(room, map);
	};
	const open = (id: string): boolean => id === goal
		? map.rooms.every((room) => room.id === goal || cleared(room.id))
		: map.doors.every((door) => door.to !== id || door.kind === 'soft' || cleared(door.from));
	const trail: MapState['trail'] = [];
	let here: string | undefined;
	const effective = standingChecks(checks)
		.filter((check) => progress.has(check.roomId));
	const given = answerTimes(checks);
	const help = helpOnRooms(reveals, effective, given);
	for (const check of effective) {
		if (!trail.some((visit) => visit.roomId === check.roomId)) trail.push({ roomId: check.roomId, early: check.early });
		here = check.roomId;
	}
	// Credit follows the clock: a chat opened earlier keeps its lower turns, so by turn a miss there today would come before
	// last week's answers in a newer chat. Which help reached an answer still goes by turn. A correction keeps its answer's time.
	for (const check of [...effective].sort((a, b) => Date.parse(given(a)) - Date.parse(given(b)))) {
		const room = progress.get(check.roomId)!;
		const helped = helpedFor('roomCredit', check);
		if (helped) {
			room.helped = true;
			if (check.helpFrom !== 'reading') room.otherHelp = true;
		}
		noteMisconception(room, check);
		const unhelped = check.kind !== 'placement' && !reachedByHelp(help, effective, check, given);
		const counts = unhelped && ownWords(check);
		if (counts) room.lastChecked = check.at;
		step(room, { ...check, at: given(check) }, counts, unhelped);
		if (!isCleared(room, map)) room.earnedClear = false;
		else if (!check.early) room.earnedClear = true;
		// A room answered early clears when the rooms before it do. From then on a miss elsewhere does not take that back.
		for (const { id } of map.rooms) if (cleared(id)) progress.get(id)!.earnedClear = true;
	}
	const rooms = map.rooms.map((room) => roomState(room, progress.get(room.id)!, cleared(room.id), open(room.id), map));
	for (const state of rooms) {
		state.fogged = !state.open && !map.doors.some((door) => door.to === state.id && open(door.from));
	}
	return { version: map.version, targetLevel: map.targetLevel, rooms, here, trail,
		clearedCount: rooms.filter((room) => room.cleared).length };
}

const placementLevel = { wrong: 1, partial: 2, correct: 3 } as const;
const recognitionOnly = 2;

/** Level evidence (#290). Levels move one step toward what the evidence supports;
 * placement sets a starting level of at most 3 and a failed review lowers one step. */
function step(room: Progress, check: Check, counts: boolean, unhelped: boolean): void {
	if (check.kind === 'placement') {
		// A diagnostic answer given right after the tutor explained the idea shows recognition, not a start at 3.
		const placed = helpedFor('roomCredit', check) ? Math.min(placementLevel[check.result], recognitionOnly) : placementLevel[check.result];
		room.level = Math.max(room.level, placed) as Level;
		return;
	}
	if (check.dontKnow) {
		// Saying "I don't know" is honest, not a failed review: it never lowers a level or resets earned checks.
		if (room.level < 1) room.level = 1;
		return;
	}
	if (check.result === 'wrong' && unhelped && room.level >= 2) {
		room.levelBeforeMiss = room.level;
		room.missedAt = check;
		room.level = room.level - 1 as Level;
		room.counted = [];
		return;
	}
	if (check.result === 'correct' && counts) room.counted.push(check);
	const freshRecall = check.result === 'correct' && counts && check.unprompted && check.response === 'free';
	if (freshRecall && room.levelBeforeMiss !== undefined && room.levelBeforeMiss > room.level) {
		// A recall right after a miss restores up to 3 at once; 4 and up come back only on a later answer, as they were earned.
		const restored = spaced([room.missedAt!, ...room.counted]) ? room.levelBeforeMiss : Math.min(room.levelBeforeMiss, 3) as Level;
		if (restored > room.level) {
			room.level = restored;
			if (restored === room.levelBeforeMiss) room.levelBeforeMiss = undefined;
			return;
		}
	}
	const supported = check.result === 'wrong' ? 1 : check.result === 'partial' ? 2
		: counts ? supportedByCorrect(room) : check.response === 'card' && check.reasoned !== true ? recognitionOnly : 3;
	if (supported > room.level) room.level = room.level + 1 as Level;
}

/** Answers at least this far apart are in different sittings: the same gap the north star counts as later. */
export const spacedClearMs = 12 * 60 * 60 * 1000;

/** Right answers in one sitting show performance, not learning (Soderstrom & Bjork 2015), and mastery
 * criteria hold up when met across sessions (Rawson & Dunlosky 2011). PEDAGOGY.md rule 6 counts only a
 * check on a later day, so a room reaches level 4, and clears, only on counting right answers at least
 * this far apart. Twelve hours let an evening answer and the next morning's clear a room; twenty hours
 * need a later day, with slack for a learner who comes back a few hours earlier than the day before. */
const laterDayMs = 20 * 60 * 60 * 1000;

function supportedByCorrect(room: Progress): Level {
	const independent = room.counted.length >= 2
		&& room.counted.some((check) => check.unprompted && check.response === 'free');
	if (!independent || !spaced(room.counted)) return 3;
	const teaches = room.counted.some((check) => check.kind === 'defend')
		&& room.counted.some((check) => check.kind === 'teach_back');
	return teaches && room.level >= 4 ? 5 : 4;
}

function spaced(checks: readonly Check[]): boolean {
	const times = checks.map((check) => Date.parse(check.at));
	return Math.max(...times) - Math.min(...times) >= laterDayMs;
}

/** The goal room clears by this rule too (Jon, 2026-12-27), once every other room is cleared. */
const isCleared = (room: Progress, map: SkillMap): boolean => room.level >= map.targetLevel;

function noteMisconception(room: Progress, check: Check): void {
	if (check.result !== 'correct') {
		if (check.misconception) room.misconception = check.misconception;
		if (check.result === 'wrong' && check.confidence === 'sure') room.confidentError = true;
	} else if (!helpedFor('roomCredit', check)) {
		room.misconception = undefined;
		room.confidentError = false;
	}
}

function roomState(room: Room, progress: Progress, cleared: boolean, open: boolean, map: SkillMap): RoomState {
	return { id: room.id, title: room.title, canDo: room.canDo, goal: room.goal === true,
		level: progress.level, cleared, open, fogged: false, helped: progress.helped,
		helpWasReading: progress.helped && !progress.otherHelp,
		...(progress.lastChecked ? { lastChecked: progress.lastChecked } : {}),
		...(progress.misconception ? { openMisconception: progress.misconception } : {}),
		confidentError: progress.confidentError,
		...(cleared ? {} : { toClear: toClearOf(room, progress, map, open) }) };
}

/** The gates of `supportedByCorrect`, one step each, on the answers that count since the last miss. */
function toClearOf({ id }: Room, room: Progress, map: SkillMap, open: boolean): ToClear {
	const has = (kind: Check['kind']) => room.counted.some((check) => check.kind === kind);
	const steps: { step: ClearStep; done: boolean }[] = [
		{ step: 'own', done: room.counted.length > 0 },
		{ step: 'recall', done: room.counted.some((check) => check.unprompted && check.response === 'free') },
		{ step: 'laterDay', done: room.counted.length >= 2 && spaced(room.counted) },
		...(map.targetLevel === 5 ? [{ step: 'defend' as const, done: has('defend') }, { step: 'teach' as const, done: has('teach_back') }] : []),
	];
	const waits = open ? {} : { waitsOnDoors: true as const };
	if (!steps.every((each) => each.done)) {
		const counts = pageRoomOf(map, id) && steps[0]!.done && steps[1]!.done;
		return { steps, ...(counts && { answersLeft: Math.max(map.targetLevel - room.level, 2 - room.counted.length) }), ...waits };
	}
	return { steps, ...(room.level < map.targetLevel && { answersLeft: map.targetLevel - room.level }), ...waits };
}

const answerKey = (check: Pick<Check, 'submissionId' | 'roomId'>): string => JSON.stringify([check.submissionId, check.roomId]);

/** When each answer was given: at its first judgment. A correction is stored later, and must not move the answer or the help before it.
 * A placement question answered again is stored under the same name, but it is a new answer. */
export function answerTimes(checks: readonly Check[]): (check: Check) => string {
	const given = new Map<string, string>();
	for (const check of checks) if (!given.has(answerKey(check))) given.set(answerKey(check), check.at);
	return (check) => check.kind === 'placement' ? check.at : given.get(answerKey(check)) ?? check.at;
}

/** The same checks, each dated by when its answer was given. */
export function atAnswerTime(checks: readonly Check[]): Check[] {
	const given = answerTimes(checks);
	return checks.map((check) => given(check) === check.at ? check : { ...check, at: given(check) });
}

/** The checks that stand: a later judgment of the same submission and room replaces the earlier one. */
export function latestJudgments(checks: readonly Check[]): Check[] {
	const latest = new Map<string, Check>();
	for (const check of checks) {
		const key = answerKey(check);
		latest.delete(key);
		latest.set(key, check);
	}
	const kept = new Set(latest.values());
	return checks.filter((check) => kept.has(check));
}

/** `latestJudgments` over the checks in turn order: the answers that stand, as the map, its view and the journal read them. */
export function standingChecks(checks: readonly Check[]): Check[] {
	return latestJudgments([...checks].sort((a, b) => a.turn - b.turn));
}

/** An answer that can count as the learner's own words: not a placement question (the drafter's guess from an
 * opener) and not a bare card pick. Whether help reached it is a separate verdict. */
export const ownWords = (check: Pick<Check, 'kind' | 'response' | 'reasoned'>): boolean =>
	check.kind !== 'placement' && (check.response === 'free' || check.reasoned === true);

/** Help tied to a room: each reveal that names one, each reveal a check tied to a room (`helpRoomId`),
 * and each aided answer as help on its room, all in the turn before the answer, which is where the help
 * was given. Stored checks carry the reveal rooms, so a caller that passes no reveals, such as the map
 * page, still sees them. */
function helpOnRooms(reveals: readonly RoomReveal[], checks: readonly Check[], given: (check: Check) => string): RoomReveal[] {
	return [...reveals.filter((reveal) => reveal.roomId !== undefined),
		...checks.flatMap((check) => check.helpRoomId === undefined ? [] : [{ roomId: check.helpRoomId, turn: check.turn - 1, at: given(check) }]),
		...checks.filter((check) => helpedFor('roomCredit', check)).map((check) => ({ roomId: check.roomId, turn: check.turn - 1, at: given(check) }))];
}

/** One verdict for each standing answer: did help reach it. Its own help (the grader's judgment, the tutor's mark,
 * teaching code saw), or help on its room that still holds (`stillHelped`). Room credit reads it in `deriveMap`;
 * marks, the schedule and Your words read it here, so a learner never sees "on your own" on an answer that did
 * not count (audit, 2026-12-15). `onMap` leaves out checks on rooms the map no longer has, as `deriveMap` does. */
export function helpInForce(checks: readonly Check[], onMap: (roomId: string) => boolean = () => true): (check: Check) => boolean {
	const effective = standingChecks(checks).filter((check) => onMap(check.roomId));
	const given = answerTimes(checks);
	const help = helpOnRooms([], effective, given);
	const reached = new Set(effective.filter((check) => reachedByHelp(help, effective, check, given)));
	return (check) => reached.has(check) || helpedFor('roomCredit', check);
}

function reachedByHelp(help: readonly RoomReveal[], effective: readonly Check[], check: Check, given: (check: Check) => string): boolean {
	return helpedFor('roomCredit', check) || stillHelped(help, effective, check, Date.parse(given(check)));
}

/** Help on a room holds for the next few turns. Past those it holds until a question on another room comes
 * between, or until a later sitting: an answer from memory on a later day is the learner's own (PEDAGOGY.md
 * rule 6), also when they studied no other room in between, as on a due check of the only room they began. */
function stillHelped(reveals: readonly RoomReveal[], checks: readonly Check[], check: Check, answered: number): boolean {
	const anotherRoomBetween = (reveal: RoomReveal) => checks.some((other) => other.roomId !== check.roomId
		&& other.turn > reveal.turn && other.turn < check.turn);
	const laterSitting = (reveal: RoomReveal) => reveal.at !== undefined && answered - Date.parse(reveal.at) >= spacedClearMs;
	// Turns order one chat. Across chats a lower turn can be the later one, and help that came after an answer never reached it.
	const cameLater = (reveal: RoomReveal) => reveal.at !== undefined && Date.parse(reveal.at) > answered;
	// A reveal at turn t is in the reply to answer t, so it can only help later answers.
	return reveals.some((reveal) => reveal.roomId === check.roomId && reveal.turn < check.turn && !cameLater(reveal)
		&& (reveal.turn >= check.turn - recentRevealTurns || !(anotherRoomBetween(reveal) || laterSitting(reveal))));
}

function revealedWithin(reveals: readonly RoomReveal[], roomId: string, turn: number, span: number): boolean {
	return reveals.some((reveal) => (reveal.roomId === undefined || reveal.roomId === roomId) && reveal.turn <= turn && reveal.turn >= turn - span);
}

function hasCycle(rooms: readonly Room[], doors: DrawMapInput['doors']): boolean {
	const state = new Map<string, 'visiting' | 'done'>();
	const visit = (id: string): boolean => {
		if (state.get(id) === 'done') return false;
		if (state.get(id) === 'visiting') return true;
		state.set(id, 'visiting');
		const cyclic = doors.some((door) => door.from === id && visit(door.to));
		state.set(id, 'done');
		return cyclic;
	};
	return rooms.some((room) => visit(room.id));
}

function leadsTo(from: string, goal: string, doors: DrawMapInput['doors'], seen = new Set<string>()): boolean {
	if (from === goal) return true;
	if (seen.has(from)) return false;
	seen.add(from);
	return doors.some((door) => door.from === from && leadsTo(door.to, goal, doors, seen));
}

export function issueText(issue: v.BaseIssue<unknown>): string {
	const path = issue.path?.map((item) => String(item.key)).join('.');
	return path ? `${path}: ${issue.message}` : issue.message;
}
