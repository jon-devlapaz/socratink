import { userIdFromConversationId } from '../config/session.ts';
import { curatedAtHome, placementRooms, sittingChecks, type Reading } from '../learning/curated-maps.ts';
import { asksOwnQuestion, isNonAnswer } from '../learning/skill-map-grader.ts';
import { asksHelp, keptRoomStep, noAttempt, openFixedQuestion, roomTitleOf, type FixedQuestion, type Step, type StepInput, type StepState } from '../learning/step.ts';
import { dueCheckStep } from './due-check.ts';
import type { Engine } from './durable/contract.ts';
import { mapOwners, type SkillMapStore } from './skill-map-store.ts';

/** What a room begun from a curated map shows before the learner says anything (room-opening.tsx).
 * Code writes all of it, so it shows at once and puts no words in the learner's mouth. A room the
 * learner missed or did not know opens on its written lesson; a room half there opens on the same
 * lesson as the missing part; a room they had, or one placement never asked, opens on its question.
 * A room with an assigned reading opens on it instead of the lesson, the first time the learner studies
 * the room, unless placement showed they had it. Later visits, such as a due check, never show it. */
export type RoomOpening = { roomTitle: string; canDo: string; move: 'teach' | 'finish' | 'ask'; lesson?: string; reading?: Reading; question: string };

type Found = RoomOpening & { roomId: string; keyIdeas: string[]; placementQuestion?: string; misconception?: string; placed: { title: string; mark: string }[]; next?: FixedQuestion };

/** Whether the learner answered a question on this room in any other conversation of the map. */
async function studiedBefore(store: SkillMapStore, home: string, owners: readonly string[], conversationId: string, roomId: string) {
	for (const id of await store.mapConversations(home, owners)) {
		if (id !== conversationId && (await store.checks(id, owners)).some((check) => check.roomId === roomId && check.kind !== 'placement')) return true;
	}
	return false;
}

/** Server only: the judge needs the selected check, not just the public opening. */
export async function findOpening(store: SkillMapStore, conversationId: string, knownHome?: string): Promise<Found | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner) return undefined;
	const roomId = await store.linkedRoom(conversationId, [owner]);
	if (!roomId) return undefined;
	const home = knownHome ?? await store.mapHome(conversationId, [owner]);
	const curated = curatedAtHome(home);
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	// The room's last written question is held back for its check on a later day (curated-maps.ts).
	const checks = sittingChecks(curated?.checks.get(roomId) ?? []);
	if (!curated || !room || !checks[0]) return undefined;
	const owners = mapOwners(owner, home);
	const placed = (await store.checks(home, owners)).filter((check) => check.kind === 'placement');
	const at = (id: string) => placed.filter((check) => check.roomId === id).at(-1);
	const asked = curated.map.rooms.slice(0, placementRooms).findIndex((entry) => entry.id === roomId) >= 0 ? at(roomId) : undefined;
	const lesson = curated.lessons.get(roomId);
	const move = !asked || asked.result === 'correct' || !lesson ? 'ask' : asked.result === 'partial' ? 'finish' : 'teach';
	const assigned = curated.readings.get(roomId);
	const reading = assigned && asked?.result !== 'correct' && !await studiedBefore(store, home, owners, conversationId, roomId) ? assigned : undefined;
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

export type ConversationOpening = RoomOpening | { move: 'due'; roomTitle: string; question?: string };

/** Before the first request, use the same decision as the engine. Afterwards the stored step,
 * not today's schedule, says what opened the conversation. Never send the tutor's answer key. */
export async function conversationOpening(store: SkillMapStore, conversationId: string,
	options: { snapshot?: Engine['snapshot']; now?: () => Date } = {}): Promise<ConversationOpening | undefined> {
	const owner = userIdFromConversationId(conversationId);
	if (!owner || !await store.linkedRoom(conversationId, [owner])) return undefined;
	const first = (await options.snapshot?.(conversationId))?.submissions[0];
	const step = first ? first.step : await dueCheckStep(store, conversationId, options.now?.());
	const due = step?.kind === 'room-help' ? step.due : step;
	if (due?.kind === 'due-check') return { move: 'due', roomTitle: due.title, ...(due.question ? { question: due.question } : {}) };
	const start = step?.kind === 'room-help' ? step.start : step;
	return start?.kind === 'room-start' ? publicOpening(start) : roomOpening(store, conversationId);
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
export async function roomStartStep(store: SkillMapStore, conversationId: string): Promise<Step | undefined> {
	const found = await findOpening(store, conversationId);
	if (!found) return undefined;
	const { roomId: _roomId, ...step } = found;
	return { kind: 'room-start', ...step };
}

/** A message that leaves the written question open: a request for help, or one that code can tell is not an answer
 * (a bare "ok", a short request, a question of the learner's own). "I don't know" and "just tell me" give the question up instead. */
function leavesOpen(input: StepInput): boolean {
	return asksHelp(input) || (!noAttempt(input) && (isNonAnswer(input.text) || asksOwnQuestion(input.text)));
}

/** The step for the first message of a later check. A message that is no answer (a hint request, a question of the learner's own,
 * a bare "ok") leaves the written question open, as in a sitting: the next message answers it, and that answer is the one graded. */
export function dueOpeningStep(due: Step, input: StepInput): Step {
	if (due.kind !== 'due-check' || !due.question || !due.keyIdeas || !leavesOpen(input)) return due;
	return { kind: 'room-help', roomTitle: due.title, due,
		open: { question: due.question, keyIdeas: due.keyIdeas, ...(due.later !== undefined ? { later: due.later } : {}), ...(due.onMiss ? { onMiss: due.onMiss } : {}) } };
}

/** The step for the first message in a begun room: the answer to its opening question, or help that leaves that question open. */
export async function roomOpeningStep(store: SkillMapStore, conversationId: string, input: StepInput): Promise<Step | undefined> {
	const start = await roomStartStep(store, conversationId);
	if (start?.kind !== 'room-start' || !leavesOpen(input)) return start;
	return { kind: 'room-help', roomTitle: start.roomTitle, open: { question: start.question, keyIdeas: start.keyIdeas }, start };
}

/** After the first answer in a begun room: the learner answers the written question the last reply ended on.
 * The tutor judges it against that question's key ideas and ends on the room's next written question, if one
 * is left. A request for help leaves the question open (room-help). "I don't know" or "just tell me" spends it: the tutor explains, and the next question shows. */
export async function roomNextStep(store: SkillMapStore, conversationId: string, state: StepState, input: StepInput): Promise<Step | undefined> {
	// A press of See it answers no question: the reply it shows explains, then asks the written question the kept reply ended on.
	const kept = input.seeIt ? keptRoomStep(state) : undefined;
	if (kept) {
		// The grade of the answer whose reply was kept, when it was made before that reply: a miss gets one more check (step.ts askedAgain).
		const graded = state.submissions.findLast(({ step }) => step === kept)?.graded;
		return { kind: 'room-next', roomTitle: roomTitleOf(kept), open: openFixedQuestion(state)!, ...(kept.kind !== 'due-check' && kept.next ? { next: kept.next } : {}), seeIt: true,
			...(graded === 'wrong' || graded === 'partial' ? { missed: true as const } : {}) };
	}
	const open = openFixedQuestion(state);
	if (!open) return undefined;
	const owner = userIdFromConversationId(conversationId);
	const roomId = owner && await store.linkedRoom(conversationId, [owner]);
	if (!roomId) return undefined;
	const curated = curatedAtHome(await store.mapHome(conversationId, [owner]));
	const room = curated?.map.rooms.find((entry) => entry.id === roomId);
	if (!curated || !room) return undefined;
	const checks = sittingChecks(curated.checks.get(roomId) ?? []);
	const at = checks.findIndex((check) => check.prompt === open.question);
	// A later check and the one more check after a miss are one question each: nothing of the sitting follows them.
	const after = at < 0 || open.later !== undefined || open.retry ? undefined : checks[at + 1];
	// The sitting's last question is asked once more when its answer is a miss (step.ts askedAgain).
	const asks = after || open.onMiss || open.retry || open.later !== undefined ? open : { ...open, onMiss: { question: open.question, keyIdeas: open.keyIdeas } };
	// A hint or another choice of how to go on leaves the question open. Code showed it, so the note must name it for the tutor.
	// So does a message that code can tell is not an answer: a bare "ok", a short request, a question of the learner's own.
	if (leavesOpen(input)) return { kind: 'room-help', roomTitle: room.title, open };
	return { kind: 'room-next', roomTitle: room.title, open: asks, ...(after ? { next: { question: after.prompt, keyIdeas: after.keyIdeas } } : {}), ...(noAttempt(input) ? { noAttempt: true as const } : {}) };
}
