import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, laterQuestion, missedQuestions, placementRooms, sittingChecks, type Reading } from '../learning/curated-maps.ts';
import { endsOnExplain, explainQuestion } from '../learning/learner-text.ts';
import { asksExplain, goalMessage } from '../learning/page-room.ts';
import { practiceQueue } from '../learning/practice-queue.ts';
import { drawPageRoom, pageRoomOf } from '../learning/skill-map.ts';
import { asksOwnQuestion, isNonAnswer, offQuestion } from '../learning/skill-map-grader.ts';
import { givesUp } from '../learning/give-up.ts';
import { asksHelp, keptRoomStep, noAttempt, openDueCheck, openFixedQuestion, repairFor, roomOver, typedRoom, writtenDue, type FixedQuestion, type Step, type StepInput, type StepState } from '../learning/step.ts';
import { againId } from '../learning/ask-again.ts';
import { dueCheckStep } from './due-check.ts';
import type { Engine, EngineOptions } from './durable/contract.ts';
import { libraryAt, mapOwners, type SkillMapStore, type VisitMode } from './skill-map-store.ts';

/** What a room begun from a curated map shows before the learner says anything (room-opening.tsx).
 * Code writes all of it, so it shows at once and puts no words in the learner's mouth. A room the
 * learner missed or did not know opens on its written lesson; a room half there opens on the same
 * lesson as the missing part; a room they had, or one placement never asked, opens on its question.
 * A room with an assigned reading opens on it instead of the lesson, the first time the learner studies
 * the room, unless placement showed they had it. Later visits, such as a due check, never show it. */
export type RoomOpening = { roomTitle: string; canDo: string; move: 'teach' | 'finish' | 'ask'; lesson?: string; reading?: Reading; question: string;
	/** A room from the learner's own page: its question already holds the whole goal, so the screen does not print the goal too. */
	page?: true };

type Found = RoomOpening & { roomId: string; keyIdeas: string[]; placementQuestion?: string; misconception?: string; placed: { title: string; mark: string }[]; next?: FixedQuestion; practice?: true; firstAnswer?: true };

/** Whether the learner answered a question on this room in another conversation of the map before this one opened.
 * Answers stored after it opened do not count: the screen already showed this visit's opening, reading included, and the
 * learner may have read it. Counted at read time, an answer another visit stored between display and send took the
 * reading off the stored step, and the answer written under it was graded as the learner's own work (Astra's audit of PR 633). */
async function studiedBefore(store: SkillMapStore, home: string, owners: readonly string[], conversationId: string, roomId: string) {
	const opened = (await store.mapLinks(home, owners)).find((link) => link.conversationId === conversationId)?.at;
	for (const id of await store.mapConversations(home, owners)) {
		if (id !== conversationId && (await store.checks(id, owners)).some((check) => check.roomId === roomId && check.kind !== 'placement'
			&& (opened === undefined || Date.parse(check.at) <= Date.parse(opened)))) return true;
	}
	return false;
}

/** Server only: the judge needs the selected check, not just the public opening. */
export async function findOpening(store: SkillMapStore, conversationId: string, knownHome?: string, shownReading?: string): Promise<Found | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return undefined;
	const roomId = await store.linkedRoom(conversationId, [owner]);
	if (!roomId) return undefined;
	const home = knownHome ?? await store.mapHome(conversationId, [owner]);
	const owners = mapOwners(owner, home);
	const curated = await libraryAt(store, home, owners);
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	// The room's last written question is held back for its check on a later day (curated-maps.ts).
	const checks = sittingChecks(curated?.checks.get(roomId) ?? []);
	if (!curated || !room) return pageOpening(store, conversationId, home, roomId);
	if (!checks[0]) return undefined;
	const placed = (await store.checks(home, owners)).filter((check) => check.kind === 'placement');
	const at = (id: string) => placed.filter((check) => check.roomId === id).at(-1);
	// A typed topic's chat asked its first room's first written question: that answer is spent the
	// way a placement answer is, so the room does not ask the same words again.
	const typedStart = curatedAtHome(home) ? undefined
		: (await store.checks(home, owners)).find((check) => check.roomId === roomId && check.kind !== 'placement' && check.item === 0);
	const asked = (curated.map.rooms.slice(0, placementRooms).findIndex((entry) => entry.id === roomId) >= 0 ? at(roomId) : undefined) ?? typedStart;
	// A practice visit before the room's check asks first, with no lesson: the question the learner missed, then one
	// more, then it ends (practice rule 1). Nothing of placement shows: that answer is old.
	if (await store.linkMode(conversationId, [owner]) === 'practice') {
		const all = curated.checks.get(roomId)!;
		const history = await store.mapChecks(home, owners);
		// Practice leaves the check's question alone, unless the learner missed it: practice opens on a miss, and the check brings it back on a later day.
		const due = missedQuestions(roomId, history).length ? undefined : laterQuestion(curated, roomId, history);
		const visits = (await store.mapLinks(home, owners)).filter((link) => link.roomId === roomId && link.mode === 'practice');
		const rounds = Math.max(0, visits.findIndex((link) => link.conversationId === conversationId));
		const [first, then] = practiceQueue(all, history, { roomId, placed: asked !== undefined, rounds, next: due ? all.findIndex((check) => check.prompt === due.prompt) : undefined })
			.map((place) => all[place]!);
		return { roomId, roomTitle: room.title, canDo: room.canDo, move: 'ask', practice: true, question: first!.prompt, keyIdeas: first!.keyIdeas, placed: [],
			...(then ? { next: { question: then.prompt, keyIdeas: then.keyIdeas } } : {}) };
	}
	const lesson = curated.lessons.get(roomId);
	const move = !asked || asked.result === 'correct' || !lesson ? 'ask' : asked.result === 'partial' ? 'finish' : 'teach';
	const assigned = curated.readings.get(roomId);
	// A screen that showed the reading above the question keeps it on the answer sent under it, however other visits landed
	// since (Astra's audit of PR 634: a grade still in flight when this visit opened stores its check later).
	const reading = assigned && (shownReading === assigned.title || (asked?.result !== 'correct' && !await studiedBefore(store, home, owners, conversationId, roomId))) ? assigned : undefined;
	// The placement question is spent once asked; the room's next check opens instead.
	const check = (asked ? checks[1] : undefined) ?? checks[0];
	const after = checks[checks.indexOf(check) + 1];
	return { roomId, roomTitle: room.title, canDo: room.canDo, move, ...(after ? { next: { question: after.prompt, keyIdeas: after.keyIdeas } } : {}), ...(reading ? { reading } : move !== 'ask' ? { lesson } : {}), question: check.prompt, keyIdeas: check.keyIdeas,
		...(asked ? { placementQuestion: checks[0].prompt } : {}),
		...(asked?.misconception ? { misconception: asked.misconception } : {}),
		placed: curated.map.rooms.slice(0, placementRooms).map((entry) => {
			const check = at(entry.id);
			return { title: entry.title, mark: !check ? 'not checked' : check.result === 'correct' ? 'had it' : check.result === 'partial' ? 'half there' : 'new to them' };
		}) };
}

/** A visit to a room from the learner's own page asks its one written question, with the page line as the tutor's key, then ends.
 * Practice stores no check. A study visit was opened while the room had no stored answer, however its question was spent, so its
 * answer is the room's first (`firstAnswer`) and the learner can always finish. A due visit opens on its later check (due-check.ts). */
async function pageOpening(store: SkillMapStore, conversationId: string, home: string, roomId: string): Promise<Found | undefined> {
	const owner = userIdFromConversationId(conversationId)!;
	const map = await store.latestMap(home, mapOwners(owner, home));
	const page = pageRoomOf(map, roomId);
	const room = map?.rooms.find((entry) => entry.id === roomId);
	const mode = await store.linkMode(conversationId, [owner]);
	if (!page || !room || mode === 'due') return undefined;
	return { roomId, roomTitle: page.title, canDo: room.canDo, move: 'ask', ...(mode === 'practice' ? { practice: true } : { firstAnswer: true }), question: page.question, keyIdeas: [page.line], placed: [] };
}

/** `mode`: what the visit was stored as when it opened (visit-mode.ts), so the page can say that practice changes nothing.
 * Absent for a visit stored before modes existed. */
export type ConversationOpening = (RoomOpening | { move: 'due'; roomTitle: string; question?: string;
	/** Help on record makes this check count as with help until then, as an ISO time (checkHint). */
	helpedUntil?: string }
	/** A question of the learner's own came back (ask-again.ts). It is in no room. */
	| { move: 'again'; roomTitle: ''; question: string }) & { mode?: VisitMode };

/** Before the first request, use the same decision as the engine. Afterwards the stored step,
 * not today's schedule, says what opened the conversation. Never send the tutor's answer key. */
export async function conversationOpening(store: SkillMapStore, conversationId: string,
	options: { snapshot?: Engine['snapshot']; now?: () => Date;
		askedAgain?: EngineOptions['askedAgain'];
		/** Reads when the help on record for a room of the map at `home` stops counting (roomHelpUntil). */
		helpUntil?: (home: string, roomId: string) => Promise<string | undefined> } = {}): Promise<ConversationOpening | undefined> {
	if (againId(conversationId)) {
		const stored = (await options.snapshot?.(conversationId))?.submissions[0]?.step;
		const question = stored?.kind === 'asked-again' ? stored.question : (await options.askedAgain?.(conversationId))?.question;
		return question ? { move: 'again', roomTitle: '', question } : undefined;
	}
	const owner = userIdFromConversationId(conversationId);
	const roomId = owner && await store.linkedRoom(conversationId, [owner]);
	if (!owner || !roomId) return undefined;
	const first = (await options.snapshot?.(conversationId))?.submissions[0];
	const step = first ? first.step : await dueCheckStep(store, conversationId, options.now?.());
	const stored = await store.linkMode(conversationId, [owner]);
	const mode = stored ? { mode: stored } : {};
	const due = step?.kind === 'room-help' && step.due ? step.due : step;
	if (due?.kind === 'due-check') {
		const helpedUntil = await options.helpUntil?.(await store.mapHome(conversationId, [owner]), roomId);
		return { move: 'due', roomTitle: due.title, ...(due.question ? { question: due.question } : {}), ...(helpedUntil ? { helpedUntil } : {}), ...mode };
	}
	const start = step?.kind === 'room-help' ? step.start : step;
	const opening = start?.kind === 'room-start' ? publicOpening(start) : await roomOpening(store, conversationId);
	if (!opening) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	const page = pageRoomOf(await store.latestMap(home, mapOwners(owner, home)), roomId) ? { page: true as const } : {};
	return { ...opening, ...page, ...mode };
}

/** The learner's latest conversation in this room that still waits on them: one they never answered in, or one whose
 * last reply ended on a written question. Home's Continue and Practice go back to it. A new conversation each time
 * showed the room's first question again, after the learner had answered it right in the one they had left open
 * (phone dogfood, 2026-12-17). A done sitting, a due check and a room with no written questions give none. */
export async function openRoomConversation(store: SkillMapStore, snapshot: Engine['snapshot'], owner: string, home: string, roomId: string,
	now?: () => Date): Promise<string | undefined> {
	const latest = (await store.mapLinks(home, mapOwners(owner, home)))
		.findLast((link) => link.roomId === roomId && userIdFromConversationId(link.conversationId) === owner)?.conversationId;
	if (!latest) return undefined;
	const state = await snapshot(latest);
	if (state.submissions.length) return openFixedQuestion(state) ? latest : undefined;
	const opening = await conversationOpening(store, latest, { now });
	return opening && opening.move !== 'due' ? latest : undefined;
}

/** The authored study question without the private grading key. */
export async function roomOpening(store: SkillMapStore, conversationId: string): Promise<RoomOpening | undefined> {
	const found = await findOpening(store, conversationId);
	return found && publicOpening(found);
}

function publicOpening(found: RoomOpening): RoomOpening {
	const { roomTitle, canDo, move, lesson, reading, question } = found;
	return { roomTitle, canDo, move, ...(lesson ? { lesson } : {}), ...(reading ? { reading } : {}), question };
}

/** The learner's first message in a begun room answers the question its opening showed. The step tells
 * the tutor what the screen showed, so its first reply is feedback on that answer, not a diagnostic. */
export async function roomStartStep(store: SkillMapStore, conversationId: string, shownReading?: string): Promise<Step | undefined> {
	const found = await findOpening(store, conversationId, undefined, shownReading);
	if (!found) return undefined;
	const { roomId: _roomId, ...step } = found;
	return { kind: 'room-start', ...step, ...(step.practice || step.firstAnswer ? {} : { repair: 'offer' as const }) };
}

/** A message that leaves the written question open: a request for help, or one that code can tell is not an answer
 * (a bare "ok", a short request, a question of the learner's own, an argument about the last grade, another topic).
 * "I don't know" and "just tell me" give the question up instead. On a goal from the learner's own page code does not guess which messages are questions of
 * their own: "What happens is the salt pulls water in. How would it get out?" is an answer. The marker reads them, and its skip leaves the question open too.
 * Only the short tutor waits for that. A visit the other tutor answers ends there, and opened again from Home it asks its question again (pageOpening). */
function leavesOpen(input: StepInput, question: string): boolean {
	return asksHelp(input) || (!noAttempt(input) && (isNonAnswer(input.text) || (!endsOnExplain(question) && asksOwnQuestion(input.text)) || offQuestion(input.text)));
}

/** A message on a later check that shows a written question: the answer to it, or help that leaves it open. A due
 * step with no written key (a room of a drafted map, or one stored before the screen showed a question) goes as it is. */
export function dueAnswerOrHelp(step: Step, input: StepInput): Step {
	const due = writtenDue(step);
	return due && leavesOpen(input, due.question) ? { kind: 'room-help', roomTitle: due.title, open: { question: due.question, keyIdeas: due.keyIdeas }, due } : step;
}

/** The learner gave the question up. With the short tutor a guess beside "I don't know" is a try, and the grade says what it is worth. */
const gaveItUp = (input: StepInput) => noAttempt(input) && (!input.short || givesUp(input.text));

/** The question the screen must have shown for this first step, if code showed one. */
export function shownQuestion(step: Step | undefined): string | undefined {
	return step?.kind === 'due-check' || step?.kind === 'room-start' || step?.kind === 'asked-again' ? step.question : step?.kind === 'room-help' ? step.open.question : undefined;
}

/** Whether this visit opened on a written question, of a library map or of a room from the learner's own page. */
export async function opensWrittenRoom(store: SkillMapStore, conversationId: string, step: Step | undefined): Promise<boolean> {
	const owner = userIdFromConversationId(conversationId);
	const asks = step?.kind === 'room-start' || writtenDue(step) !== undefined || step?.kind === 'room-help';
	const roomId = owner && asks ? await store.linkedRoom(conversationId, [owner]) : undefined;
	if (!owner || !roomId) return false;
	const home = await store.mapHome(conversationId, [owner]);
	const owners = mapOwners(owner, home);
	return (await libraryAt(store, home, owners))?.checks.has(roomId) === true || pageRoomOf(await store.latestMap(home, owners), roomId) !== undefined;
}

/** The step for the first message in a begun room: the answer to its opening question, or help that leaves that question open. */
export async function roomOpeningStep(store: SkillMapStore, conversationId: string, input: StepInput, shownReading?: string): Promise<Step | undefined> {
	const start = await roomStartStep(store, conversationId, shownReading);
	if (start?.kind !== 'room-start') return start;
	if (!leavesOpen(input, start.question)) return start;
	return { kind: 'room-help', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas }, start };
}

/** The reply that ends on the explain question of the learner's own page goal (page-room.ts). Its one-room map is written
 * now, from the goal message, so the answer has a key to be graded on. It stays off every list, with no check to come, until the
 * learner keeps it (keep-route.ts). A chat that is a visit to another room, or that already has another map, keeps to that. */
async function pageAskStep(store: SkillMapStore, conversationId: string, state: StepState, input: StepInput): Promise<Step | undefined> {
	const goal = asksExplain(state, input) ? goalMessage(state) : undefined;
	return goal && pageAsk(store, conversationId, goal);
}

/** The explain question of a page goal, asked under the reply to the goal message itself (engine.ts) or, in a chat begun before that, under
 * the next reply (pageAskStep). */
export async function pageAsk(store: SkillMapStore, conversationId: string, goal: { goal: string; line: string }): Promise<Step | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner || await store.linkedRoom(conversationId, [owner])) return undefined;
	let map = await store.latestMap(conversationId, [owner]);
	// The room of a goal whose reply was stopped or failed, never kept or answered, gives way to the goal sent after it.
	const lost = map && map.goal !== goal.goal && map.kept === null && pageRoomOf(map) && !(await store.mapChecks(conversationId, [owner])).length;
	if (!map || lost) {
		const drawn = drawPageRoom({ ...goal, question: explainQuestion(goal.goal) });
		if (!drawn.ok) return undefined;
		await store.saveMap(conversationId, { ...drawn.value, version: (map?.version ?? 0) + 1, kept: null });
		// Another send may have saved a map first: the stored one is the chat's map.
		map = await store.latestMap(conversationId, [owner]);
	}
	const page = pageRoomOf(map);
	// The map is there already when the reply that asked the question failed or was stopped, or when another send saved one first.
	if (!page || map?.goal !== goal.goal) return undefined;
	// The reply that asked the question here failed or was stopped, and the learner answered it in a visit from Home since.
	if ((await store.mapChecks(conversationId, [owner])).length) return { kind: 'room-over', roomTitle: page.title, ownPage: true };
	return { kind: 'room-ask', roomId: page.roomId, roomTitle: page.title, ask: { question: page.question, keyIdeas: [page.line] } };
}

/** The step the chat alone decides while no written question is open. No map is read for it, so it holds when the map cannot
 * be read (engine.ts submit). The room ended and the learner wrote again: the tutor is still told where it is, and the message
 * is not graded. */
export function stepWithoutMap(state: StepState, input: StepInput): Step | undefined {
	const over = roomOver(state);
	// A press on the See it card under a later check's reply chooses how that reply shows: it starts no room talk.
	const press = (input.seeIt || input.tryOnceMore) && state.submissions.some(({ step }) => writtenDue(step));
	if (over && !press) return { kind: 'room-over', roomTitle: over, ...(state.submissions.some(({ step }) => step?.kind === 'room-ask') ? { ownPage: true as const } : {}) };
	return undefined;
}

/** After the first answer in a begun room: the learner answers the written question the last reply ended on.
 * The tutor judges it against that question's key ideas and ends on the room's next written question, if one
 * is left. A request for help leaves the question open (room-help). "I don't know" or "just tell me" spends it: the tutor explains, and the next question shows. */
export async function roomNextStep(store: SkillMapStore, conversationId: string, state: StepState, input: StepInput): Promise<Step | undefined> {
	// A press of See it answers no question: the reply it shows explains, then asks the written question the kept reply ended on.
	const kept = input.seeIt ? keptRoomStep(state) : undefined;
	if (kept) return { kind: 'room-next', roomTitle: kept.roomTitle, open: openFixedQuestion(state)!, ...(kept.next ? { next: kept.next } : {}), seeIt: true };
	// A later check stays the open question until one answer to it completes.
	const due = openDueCheck(state);
	if (due) return dueAnswerOrHelp(due, input);
	const open = openFixedQuestion(state);
	if (!open) return stepWithoutMap(state, input) ?? pageAskStep(store, conversationId, state, input);
	// The explain question of the learner's own page goal: its step holds the question and its key, so a slow map read can
	// never leave the answer without a step. It is the only written question of the day.
	const asked = state.submissions.findLast(({ step }) => step?.kind === 'room-ask')?.step;
	if (asked?.kind === 'room-ask') {
		return leavesOpen(input, open.question) ? { kind: 'room-help', roomTitle: asked.roomTitle, open }
			: { kind: 'room-next', roomTitle: asked.roomTitle, open, ...(gaveItUp(input) ? { noAttempt: true as const } : {}) };
	}
	const owner = userIdFromConversationId(conversationId);
	// A typed topic's chat walks its first room as a room visit does.
	const roomId = owner && (await store.linkedRoom(conversationId, [owner]) ?? typedRoom(state));
	if (!roomId) return undefined;
	const home = await store.mapHome(conversationId, [owner]);
	// Practice is its opening question and at most one more, named when it opened: it does not walk on through the room.
	const practice = state.submissions.map(({ step }) => step?.kind === 'room-help' ? step.start : step).find((step) => step?.kind === 'room-start' && (step.practice || step.firstAnswer));
	const curated = await libraryAt(store, home, mapOwners(owner, home));
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	if (!curated || !room) {
		// A visit to a room from the learner's own page has one written question: a hint or a failed reply leaves it open.
		const page = practice?.kind === 'room-start' && open.question === practice.question
			? pageRoomOf(await store.latestMap(home, mapOwners(owner, home)), roomId) : undefined;
		if (!page) return undefined;
		return leavesOpen(input, open.question) ? { kind: 'room-help', roomTitle: page.title, open }
			: { kind: 'room-next', roomTitle: page.title, open, ...(gaveItUp(input) ? { noAttempt: true as const } : {}) };
	}
	const checks = sittingChecks(curated.checks.get(roomId) ?? []);
	const at = checks.findIndex((check) => check.prompt === open.question);
	const after = practice?.kind === 'room-start' ? (open.question === practice.question ? practice.next : undefined)
		: at < 0 ? undefined : { question: checks[at + 1]?.prompt, keyIdeas: checks[at + 1]?.keyIdeas };
	// A hint or another choice of how to go on leaves the question open. Code showed it, so the note must name it for the tutor.
	// So does a message that code can tell is not an answer: a bare "ok", a short request, a question of the learner's own.
	if (leavesOpen(input, open.question)) return { kind: 'room-help', roomTitle: room.title, open };
	return { kind: 'room-next', roomTitle: room.title, open, ...(after?.question && after.keyIdeas ? { next: { question: after.question, keyIdeas: after.keyIdeas } } : {}),
		...(gaveItUp(input) ? { noAttempt: true as const } : practice ? {} : repairFor(state, open)) };
}
