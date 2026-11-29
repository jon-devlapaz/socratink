import * as v from 'valibot';

/** Typed skill map (#290, slice 1): schemas, validation and the pure derivation.
 * Code, not the model, sets every level from stored checks. */

/** Learner turns after a reveal on a room during which its checks do not count toward 4 or 5.
 * chat-policy.ts says "the last few turns"; 3 is an agent choice for the owner to review. */
export const revealWindowTurns = 3;

const text = (maxLength: number) => v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(maxLength));
const roomId = v.pipe(v.string(), v.regex(/^[a-z0-9-]{2,40}$/u));

const RoomSchema = v.strictObject({
	id: roomId,
	title: text(60),
	canDo: text(140),
	goal: v.optional(v.boolean()),
	replaces: v.optional(v.array(roomId)),
});

const DoorSchema = v.strictObject({ from: roomId, to: roomId });

/** draw_map input. The server sets mapId and version. */
const DrawMapInputSchema = v.strictObject({
	goal: text(280),
	targetLevel: v.optional(v.picklist([4, 5]), 4),
	rooms: v.pipe(v.array(RoomSchema), v.minLength(4), v.maxLength(10)),
	doors: v.array(DoorSchema),
	otherBranches: v.optional(v.array(text(60))),
	reason: v.optional(text(140)),
});

/** record_check input. Strict: a tool input that sends turn or at is rejected. */
const RecordCheckInputSchema = v.strictObject({
	roomId,
	kind: v.picklist(['placement', 'recall', 'explain', 'apply', 'predict', 'defend', 'teach_back', 'final']),
	unprompted: v.boolean(),
	aided: v.boolean(),
	result: v.picklist(['correct', 'partial', 'wrong']),
	response: v.picklist(['free', 'card']),
	reasoned: v.optional(v.boolean()),
	confidence: v.optional(v.picklist(['sure', 'unsure'])),
	misconception: v.optional(text(140)),
});

type DrawMapInput = v.InferOutput<typeof DrawMapInputSchema>;
type Door = v.InferOutput<typeof DoorSchema>;
export type RecordCheckInput = v.InferOutput<typeof RecordCheckInputSchema>;

export type SkillMap = Omit<DrawMapInput, 'targetLevel'> & { mapId: string; version: number; targetLevel: 4 | 5 };

/** A stored check: the judged fields plus what the server sets. */
export type StoredCheck = RecordCheckInput & { submissionId: string; turn: number; at: string };

/** Help that landed on a room at a turn (a reveal or card help). */
export type RoomHelp = { roomId: string; turn: number };

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

function issues(list: readonly v.BaseIssue<unknown>[]): string {
	return list.map((issue) => {
		const path = issue.path?.map((item) => String(item.key)).join('.');
		return path ? `${path}: ${issue.message}` : issue.message;
	}).join('; ');
}

/** Validate a draw or re-draw. previous is the latest stored version, if any. */
export function drawMap(args: unknown, mapId: string, previous?: SkillMap): Result<SkillMap> {
	const parsed = v.safeParse(DrawMapInputSchema, args);
	if (!parsed.success) return { ok: false, error: issues(parsed.issues) };
	const input = parsed.output;
	const ids = new Set<string>();
	for (const room of input.rooms) {
		if (ids.has(room.id)) return { ok: false, error: `Duplicate room id "${room.id}".` };
		ids.add(room.id);
	}
	const goals = input.rooms.filter((room) => room.goal);
	if (goals.length !== 1) return { ok: false, error: `A map needs exactly one goal room; this one has ${goals.length}.` };
	for (const door of input.doors) {
		for (const end of [door.from, door.to]) {
			if (!ids.has(end)) return { ok: false, error: `Door ${door.from} -> ${door.to} names unknown room "${end}".` };
		}
		if (door.from === door.to) return { ok: false, error: `Door ${door.from} -> ${door.to} points at its own room.` };
	}
	const cycle = findCycle([...ids], input.doors);
	if (cycle) return { ok: false, error: `Doors form a cycle: ${cycle.join(' -> ')}.` };
	const goal = goals[0]!.id;
	const unreachable = [...ids].filter((id) => id !== goal && !reaches(id, goal, input.doors));
	if (unreachable.length) {
		return { ok: false, error: `The goal room "${goal}" cannot be reached from: ${unreachable.join(', ')}.` };
	}
	const known = new Set(previous?.rooms.map((room) => room.id) ?? []);
	for (const room of input.rooms) {
		for (const id of room.replaces ?? []) {
			if (!known.has(id)) return { ok: false, error: `Room "${room.id}" replaces "${id}", which the previous map does not have.` };
		}
	}
	return { ok: true, value: { ...input, mapId: previous?.mapId ?? mapId, version: (previous?.version ?? 0) + 1 } };
}

function findCycle(ids: string[], doors: readonly Door[]): string[] | undefined {
	const state = new Map<string, 'open' | 'done'>();
	const path: string[] = [];
	const visit = (id: string): string[] | undefined => {
		if (state.get(id) === 'done') return undefined;
		if (state.get(id) === 'open') return [...path.slice(path.indexOf(id)), id];
		state.set(id, 'open');
		path.push(id);
		for (const door of doors.filter((candidate) => candidate.from === id)) {
			const found = visit(door.to);
			if (found) return found;
		}
		path.pop();
		state.set(id, 'done');
		return undefined;
	};
	for (const id of ids) {
		const found = visit(id);
		if (found) return found;
	}
	return undefined;
}

function reaches(from: string, to: string, doors: readonly Door[]): boolean {
	const seen = new Set([from]);
	const queue = [from];
	while (queue.length) {
		const id = queue.shift()!;
		if (id === to) return true;
		for (const door of doors) {
			if (door.from === id && !seen.has(door.to)) {
				seen.add(door.to);
				queue.push(door.to);
			}
		}
	}
	return false;
}

const withinWindow = (help: readonly RoomHelp[], room: string, turn: number) =>
	help.some((item) => item.roomId === room && turn >= item.turn && turn - item.turn <= revealWindowTurns);

/** Validate a record_check input against the map and force what code knows:
 * aided after recent help on that room, and unprompted false on a card or after recent help. */
export function judgeCheck(args: unknown, map: SkillMap, help: readonly RoomHelp[], turn: number): Result<RecordCheckInput> {
	const parsed = v.safeParse(RecordCheckInputSchema, args);
	if (!parsed.success) return { ok: false, error: issues(parsed.issues) };
	const input = parsed.output;
	if (!map.rooms.some((room) => room.id === input.roomId)) return { ok: false, error: `Unknown roomId "${input.roomId}".` };
	if (input.response === 'free' && input.reasoned !== undefined) {
		return { ok: false, error: 'reasoned applies only to a card check.' };
	}
	if (input.result === 'correct' && input.misconception !== undefined) {
		return { ok: false, error: 'A correct check has no misconception.' };
	}
	const recent = withinWindow(help, input.roomId, turn);
	return { ok: true, value: {
		...input,
		aided: input.aided || recent,
		unprompted: input.unprompted && input.response === 'free' && !recent,
	} };
}

/** One effective check per (submission, room): a replay of the same judgment is one check, and a
 * later different judgment of the same answer is a correction that replaces it in place. */
export function effectiveChecks(checks: readonly StoredCheck[]): StoredCheck[] {
	const order: string[] = [];
	const latest = new Map<string, StoredCheck>();
	for (const check of checks) {
		const key = JSON.stringify([check.submissionId, check.roomId]);
		if (!latest.has(key)) order.push(key);
		latest.set(key, check);
	}
	return order.map((key) => latest.get(key)!);
}

type DerivedRoom = {
	id: string;
	title: string;
	goal: boolean;
	level: number;
	cleared: boolean;
	open: boolean;
	early: boolean;
	fogged: boolean;
	helped: boolean;
	lastCheckedAt?: string;
	openMisconceptions: string[];
	confidentErrors: number;
};

export type DerivedMap = {
	mapId: string;
	version: number;
	rooms: DerivedRoom[];
	here?: string;
	trail: { roomId: string; early: boolean }[];
	cleared: number;
	total: number;
};

type RoomState = {
	level: number;
	fresh: Set<string>;
	freeRecall: boolean;
	defend: boolean;
	teachBack: boolean;
	finals: Set<string>;
	goalCleared: boolean;
	early: boolean;
	lastCheckedAt?: string;
};

/** Does this check count toward level 4 or 5? */
function counts(check: StoredCheck, help: readonly RoomHelp[]): boolean {
	if (check.kind === 'placement' || check.kind === 'final' || check.aided) return false;
	if (check.response === 'card' && check.reasoned !== true) return false;
	return !withinWindow(help, check.roomId, check.turn);
}

function step(state: RoomState, check: StoredCheck, help: readonly RoomHelp[]): void {
	const floor = check.result === 'wrong' ? (check.misconception ? 1 : 0) : check.result === 'partial' ? 2 : 3;
	if (check.kind === 'placement') {
		state.level = Math.max(state.level, floor);
		return;
	}
	const counting = counts(check, help);
	if (check.result === 'wrong') {
		if (!check.aided && state.level > 1) {
			state.level -= 1;
			state.fresh.clear();
			state.freeRecall = state.defend = state.teachBack = false;
		} else {
			state.level = Math.max(state.level, floor);
		}
		return;
	}
	if (check.result === 'partial' || !counting) {
		state.level = Math.max(state.level, check.result === 'correct' && check.aided ? 3 : 2);
		return;
	}
	state.lastCheckedAt = check.at;
	state.level = Math.max(state.level, 3);
	state.fresh.add(check.submissionId);
	if (check.response === 'free' && check.unprompted) state.freeRecall = true;
	if (check.kind === 'defend') state.defend = true;
	if (check.kind === 'teach_back') state.teachBack = true;
	if (state.level === 3 && state.fresh.size >= 2 && state.freeRecall) {
		state.level = 4;
		state.defend = state.teachBack = false;
	} else if (state.level === 4 && state.defend && state.teachBack) {
		state.level = 5;
	}
}

/** Derive levels, open, early, fogged, here, trail and helped from the map and its stored checks. */
export function deriveMap(map: SkillMap, stored: readonly StoredCheck[], help: readonly RoomHelp[] = []): DerivedMap {
	const goal = map.rooms.find((room) => room.goal)!.id;
	const states = new Map<string, RoomState>(map.rooms.map((room) => [room.id, {
		level: 0, fresh: new Set(), freeRecall: false, defend: false, teachBack: false,
		finals: new Set(), goalCleared: false, early: false,
	}]));
	const cleared = (id: string): boolean => id === goal
		? states.get(id)!.goalCleared
		: states.get(id)!.level >= map.targetLevel;
	const open = (id: string): boolean => id === goal
		? map.rooms.every((room) => room.id === goal || cleared(room.id))
		: map.doors.filter((door) => door.to === id).every((door) => cleared(door.from));
	const checks = effectiveChecks(stored).filter((check) => states.has(check.roomId));
	const trail: DerivedMap['trail'] = [];
	for (const check of checks) {
		const state = states.get(check.roomId)!;
		const isOpen = check.kind === 'placement' || open(check.roomId);
		if (!trail.some((entry) => entry.roomId === check.roomId) && check.kind !== 'placement') {
			trail.push({ roomId: check.roomId, early: !isOpen });
		}
		if (!isOpen) {
			state.early = true;
			continue;
		}
		if (check.roomId === goal && check.kind === 'final') {
			if (check.result === 'correct' && !check.aided) state.finals.add(check.submissionId);
			else state.finals.clear();
			if (state.finals.size >= map.rooms.length) state.goalCleared = true;
			continue;
		}
		step(state, check, help);
	}
	const isOpen = new Map(map.rooms.map((room) => [room.id, open(room.id)]));
	const rooms = map.rooms.map((room): DerivedRoom => {
		const state = states.get(room.id)!;
		const mine = checks.filter((check) => check.roomId === room.id);
		const neighbours = map.doors.filter((door) => door.from === room.id || door.to === room.id)
			.map((door) => door.from === room.id ? door.to : door.from);
		return {
			id: room.id,
			title: room.title,
			goal: room.id === goal,
			level: state.level,
			cleared: cleared(room.id),
			open: isOpen.get(room.id)!,
			early: state.early,
			fogged: !isOpen.get(room.id) && !neighbours.some((id) => isOpen.get(id)),
			helped: help.some((item) => item.roomId === room.id) || mine.some((check) => check.aided),
			...(state.lastCheckedAt ? { lastCheckedAt: state.lastCheckedAt } : {}),
			openMisconceptions: mine.flatMap((check, index) => check.result !== 'correct' && check.misconception
				&& !mine.slice(index + 1).some((later) => later.result === 'correct' && !later.aided)
				? [check.misconception] : []),
			confidentErrors: mine.filter((check) => check.result === 'wrong' && check.confidence === 'sure').length,
		};
	});
	const latest = checks.at(-1);
	return {
		mapId: map.mapId,
		version: map.version,
		rooms,
		...(latest ? { here: latest.roomId } : {}),
		trail,
		cleared: rooms.filter((room) => room.cleared).length,
		total: rooms.length,
	};
}
