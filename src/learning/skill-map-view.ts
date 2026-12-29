import { helpedFor } from './help.ts';
import { firstCheckAt, nextCheckAt } from './check-schedule.ts';
import { answerTimes, atAnswerTime, deriveMap, helpInForce, ownWords, pageRoomOf, spacedClearMs, standingChecks, type Check, type ClearStep, type SkillMap, type ToClear } from './skill-map.ts';

/** What the learner's map page shows (#290 slice 2): each room's derived state and the evidence
 * behind it. Levels stay out of the page until the grader passes its gold bar: a learner sees what
 * they did in a room, never a 0 to 5 score we cannot yet stand behind. What is left to clear a room
 * shows as the rules that clear it, met or not (2026-12-11, founder: "the mastery level needs to be
 * able to be seen by the user"). A fogged room is past the frontier, so its name and evidence stay hidden. */

/** One mark per standing answer, oldest first: on their own, partly right, with help, or not yet. */
/** Placement answers set where a room starts and never count toward clearing (skill-map.ts). */
export const placementMarks: ReadonlySet<Mark> = new Set(['placed', 'placedPartly', 'placedNew']);

export type Mark = 'own' | 'picked' | 'placed' | 'placedPartly' | 'placedNew' | 'partly' | 'partlyHelped' | 'helped' | 'notYet' | 'notYetHelped' | 'unknown' | 'first';

type RoomView = {
	/** The door verdict. Only individual answers can move the steps to clear. */
	door?: 'untried' | 'trying' | 'missed' | 'again' | 'through' | 'elsewhere';
	id: string;
	goal: boolean;
	/** `later`: its doors are not open yet and the learner has not answered in it. */
	state: 'cleared' | 'open' | 'later' | 'fogged';
	here: boolean;
	/** On the learner's trail: a room they answered a question in. */
	visited: boolean;
	/** The learner had help here, and has not answered on their own since. */
	helped: boolean;
	/** Every help in the room was its assigned reading, so the map says "After the reading". */
	helpWasReading?: boolean;
	title?: string;
	canDo?: string;
	marks?: Mark[];
	/** When the learner last answered here, as an ISO time. */
	lastTried?: string;
	/** When to try this room again without help, as an ISO time (check-schedule.ts). */
	nextCheckAt?: string;
	/** What is left before the room clears; absent once it is cleared, and on a fogged room. */
	toClear?: ToClear;
	/** The room comes from the learner's own page. Its line, the grading key, is never sent. */
	fromPage?: true;
};

export type MapView = {
	/** The library id for this map's room doors, not the conversation that owns the map. */
	library?: string;
	/** The map's own conversation, which "Your maps" lists and renames (set by the map route). */
	id?: string;
	goal: string;
	/** The learner's own name for the map, or its library topic (set by the map route). */
	title?: string;
	/** The course a library map follows (set by the map route). */
	course?: string;
	/** A library map's broad field and question, as its Home card prints them (set by the map route). */
	field?: string;
	hook?: string;
	targetLevel: 4 | 5;
	clearedCount: number;
	rooms: RoomView[];
	/** `from` is required by `to`. */
	doors: { from: string; to: string }[];
	otherBranches: string[];
	/** When the learner kept this chat's goal on their map, while they can still take it back (set by the map route, keep-route.ts). */
	kept?: string;
	/** The last answer of the conversation that read the map, while it is still its room's latest. The map route sends it
	 * beside the map, which every conversation of the map shares, and the page puts it here (fetchSkillMap). */
	lastAnswer?: LastAnswer;
};

type LastAnswer = { roomId: string; submissionId: string };

/** The standing answers in the order they were given. `standingChecks` keeps a map's chats in the order they were opened,
 * so a late answer in a chat opened earlier sits before older ones there. Whatever shows "the latest answer" reads this,
 * and room credit follows the same clock (deriveMap); the schedule keeps the standing order. */
function answersByTime(checks: readonly Check[]): Check[] {
	const given = answerTimes(checks);
	return standingChecks(checks).sort((a, b) => Date.parse(given(a)) - Date.parse(given(b)));
}

/** The last graded answer given in `conversationId`, by the id that chat holds, while no later answer in the room replaced
 * it. `checks` are the whole map's: a linked chat's answers go by their joined ids (skill-map-store.ts). */
export function lastAnswerOf(checks: readonly Check[], conversationId: string, home: string): LastAnswer | undefined {
	const standing = answersByTime(checks);
	const prefix = `${conversationId}/`;
	const own = (id: string) => conversationId === home ? !id.includes('/') && !id.startsWith('door:') : id.startsWith(prefix);
	const last = standing.findLast((check) => check.kind !== 'placement' && own(check.submissionId));
	return last && standing.findLast((check) => check.roomId === last.roomId) === last
		? { roomId: last.roomId, submissionId: conversationId === home ? last.submissionId : last.submissionId.slice(prefix.length) } : undefined;
}

/** One row of the learner's "Your maps" list (saved maps, slice A). The id is the map's own conversation.
 * `title` is the learner's own name for the map when they gave one. `due` holds the rooms ready to check now,
 * the longest waiting first. `shape` is enough to draw the map's cover. `library` names the library map this
 * is the learner's copy of. `start` is the room to begin in, set only while the learner has answered nothing on the map.
 * `next` is the room to work in now on any map: the open room the learner is in, else the first open one. `nextCheckAt`
 * is the soonest check still to come, for a map with no room open. */
export type MapListing = { id: string; title: string; cleared: number; rooms: number; due: DueRoom[]; lastActiveAt: string;
	shape: MapShape; start?: StartRoom; next?: StartRoom; nextCheckAt?: string; archived?: true; library?: string };

/** A chat on a goal from the learner's page whose written question has not come yet, so no map stands for it. `goal` is
 * the learner's own words and `at` when they last sent a message there. The page line, the grading key, is never here. */
export type OpenGoal = { id: string; goal: string; at: string };

type StartRoom = { id: string; title: string; canDo: string;
	/** The learner is in this room (`next` only), so the shelf's card can say "You are here". */
	here?: true;
	/** This room's own check, still to come (`next` only): Home says when it opens, so practice before it is not
	 * mistaken for it (onboarding, 2026-12-18). */
	checkAt?: string;
	/** The one written question of a room from the learner's own page (`next` only), set by the server once the learner
	 * has a stored check there; Home shows it, as practice and the later check ask it. */
	question?: string;
	/** What an unaided pass in a page room earned (`next` only), while its next check is still to come (earnedLine). */
	earned?: string };

/** `canDo` is what the room's check asks the learner to do, so Home can put it to them as a question.
 * `question` is the written question a curated room's check will open on (due-check.ts), set by the server; Home shows it instead. */
export type DueRoom = { id: string; title: string; at: string; canDo?: string; question?: string;
	/** Help on record makes this room's check count as with help until then, as an ISO time: set by the server, on Home's first room only. */
	helpedUntil?: string };

/** A map's rooms and doors, without names or evidence: what a cover draws. */
export type MapShape = { rooms: { id: string; state: RoomView['state']; goal: boolean; due: boolean }[]; doors: MapView['doors'] };

/** The listing's parts that come from the map's view at `now`. */
export function listingOf(view: MapView, now: number): Pick<MapListing, 'cleared' | 'rooms' | 'due' | 'shape' | 'start' | 'next' | 'nextCheckAt'> {
	const due = dueRooms(view, now).map((room) => ({ id: room.id, title: room.title!, at: room.nextCheckAt!, ...(room.canDo && { canDo: room.canDo }) }))
		.sort((a, b) => a.at.localeCompare(b.at));
	const dueIds = new Set(due.map((room) => room.id));
	// A map with no answers yet (a library map just added) names its first open room, so the learner can begin there.
	const first = view.rooms.some((room) => room.visited || room.nextCheckAt) ? undefined : view.rooms.find((room) => room.state === 'open' && room.title && room.canDo);
	// The next room to work in: the open room the learner is in, else the first open room. A room just answered stays
	// workable while its later check waits, as the tutor keeps teaching in it (seen on the preview, 2026-12-13).
	// A room the learner chose, or placement sent them to, can be one whose doors are not open yet: it is still theirs.
	const workable = view.rooms.filter((room) => room.state === 'open' && room.title && room.canDo);
	const next = view.rooms.find((room) => room.here && room.state !== 'cleared' && room.title && room.canDo) ?? workable[0];
	const checkAt = next?.nextCheckAt && Date.parse(next.nextCheckAt) > now ? next.nextCheckAt : undefined;
	const earned = next && checkAt && earnedLine(next);
	const toCome = view.rooms.map((room) => room.nextCheckAt).filter((at): at is string => !!at && Date.parse(at) > now).sort()[0];
	return { cleared: view.clearedCount, rooms: view.rooms.length, due,
		shape: { rooms: view.rooms.map((room) => ({ id: room.id, state: room.state, goal: room.goal, due: dueIds.has(room.id) })), doors: view.doors },
		...(first && { start: { id: first.id, title: first.title!, canDo: first.canDo! } }),
		...(next && { next: { id: next.id, title: next.title!, canDo: next.canDo!, ...(next.here && { here: true as const }),
			...(checkAt && { checkAt }), ...(earned && { earned }) } }), ...(toCome && { nextCheckAt: toCome }) };
}

/** A learner's name for a map: long enough for a course name, short enough for one line on a phone. */
export const mapNameLimit = 80;

/** A room the learner started in a new conversation on a map (Start with, Practice, Home's keys), and when. */
export type RoomStart = { roomId: string; at: string };

/** Where the learner is on the map as a whole (Your maps, Home, the map opened from them): the room they started last,
 * when nothing on the map was answered after it, else undefined, so `mapView` reads the latest answer. Placement asks
 * about several rooms before the learner picks one, so its last question is not where they are (final dogfood of the
 * map cards, 2026-12-15: Your maps said "You are here: Call stack" while the room they had started said Recursive step).
 * `starts` come in the order started. */
export function startedRoom(checks: readonly Check[], starts: readonly RoomStart[]): string | undefined {
	const start = starts.at(-1);
	return start && checks.every((check) => Date.parse(check.at) < Date.parse(start.at)) ? start.roomId : undefined;
}

/** `here` names the room a conversation started from this map is in (skill-map-route.ts). Without it,
 * "here" is the room of the map's latest answer. */
export function mapView(map: SkillMap, stored: readonly Check[], here?: string): MapView {
	const checks = atAnswerTime(stored);
	const derived = deriveMap(map, checks, []);
	const hereId = here && map.rooms.some((room) => room.id === here) ? here : derived.here;
	const standing = standingChecks(checks);
	const byTime = answersByTime(checks);
	const helped = helpInForce(checks, (roomId) => map.rooms.some((room) => room.id === roomId));
	const visited = new Set(derived.trail.map((visit) => visit.roomId));
	const rooms = derived.rooms.map((room): RoomView => {
		// A room the learner already answered in, or chose to begin in, is no longer fog to them, even if it opened nothing.
		const fogged = room.fogged && !visited.has(room.id) && room.id !== hereId;
		// "Suggested later" is only for rooms with no answers yet: a room the learner already answered in is open to them (#392).
		const state = room.cleared ? 'cleared' : room.open || visited.has(room.id) ? 'open' : fogged ? 'fogged' : 'later';
		// "You had help here" stands until the learner answers on their own, and only help given after that brings it back.
		const lastOwn = byTime.findLastIndex((check) => check.roomId === room.id && markOf(check, helped(check)) === 'own');
		const answers = byTime.filter((check) => check.roomId === room.id);
		const fromPage = pageRoomOf(map, room.id) !== undefined;
		const first = fromPage ? firstAnswerOf(answers) : undefined;
		// A page room's first answer is stored as helped whether or not anyone helped, so it alone never says so.
		const helpStands = room.helped && ((lastOwn < 0 && !first) || byTime.slice(lastOwn + 1)
			.some((check) => check !== first && (check.helpRoomId === room.id || (check.roomId === room.id && helped(check)))));
		const shared = { id: room.id, goal: room.goal, state, here: hereId === room.id,
			visited: visited.has(room.id), helped: helpStands, ...(room.helpWasReading ? { helpWasReading: true } : {}) } as const;
		// The goal stays named: the learner should always see where the way leads.
		if (state === 'fogged' && !room.goal) return shared;
		return { ...shared, title: room.title, canDo: room.canDo, marks: answers.map((check) => check === first ? 'first' : markOf(check, helped(check))),
			...(answers.length ? { lastTried: answers.at(-1)!.at } : {}),
			...(answers.length || map.kept ? { nextCheckAt: [nextCheckAt(standing.filter((check) => check.roomId === room.id), helped), map.kept ? firstCheckAt(map.kept) : undefined]
				.filter((at) => at !== undefined).sort().at(-1) } : {}),
			...(room.toClear && state !== 'cleared' ? { toClear: room.toClear } : {}),
			...(fromPage ? { fromPage: true } : {}) };
	});
	return { goal: map.goal, targetLevel: map.targetLevel, clearedCount: derived.clearedCount, rooms,
		doors: map.doors.map(({ from, to }) => ({ from, to })), otherBranches: map.otherBranches ?? [] };
}

/** A page room's first answer, among its standing answers in the order given. It is always stored as helped, so that it
 * earns nothing (PEDAGOGY.md rule 5), so the stored help does not say that anyone helped. Every later check there has a
 * number (`later`), which tells the two apart. What the learner sees names it "first answer"; credit never reads this. */
export function firstAnswerOf(answers: readonly Check[]): Check | undefined {
	const first = answers.find((check) => check.kind !== 'placement');
	return first && first.later === undefined && helpedFor('mark', first) ? first : undefined;
}

/** `helped` is the one verdict on help for this answer (`helpInForce`), so a right answer the room's credit does not
 * count never reads "on your own". A partial or wrong answer keeps its own word unless the help was its own; then it
 * says the miss first and keeps the help, so it never reads as right with help (prod walk, 2026-12-19, Jon's pick). */
export function markOf(check: Check, helped: boolean): Mark {
	// "I don't know" is no answer, so its mark says nothing of how close one was or of help. A starting question says "new at the start" below.
	if (check.dontKnow && check.kind !== 'placement') return 'unknown';
	if (helpedFor('mark', check)) return check.result === 'correct' ? 'helped' : check.result === 'partial' ? 'partlyHelped' : 'notYetHelped';
	// A right card pick with no sound reason earns no credit either (`ownWords`), so it reads as a pick (dogfood, 2026-12-22).
	// A right placement answer only sets where the room starts; it never counts toward clearing (skill-map.ts), so it
	// does not read "on your own" beside "Right on your own, not yet" (prod dogfood, 2026-12-18).
	if (check.result === 'correct') return helped ? 'helped' : check.kind === 'placement' ? 'placed' : ownWords(check) ? 'own' : 'picked';
	// A missed placement answer says where it was given too, so it is not read as an answer in the room (Fable audit, 2026-12-19).
	if (check.kind === 'placement') return check.result === 'partial' ? 'placedPartly' : 'placedNew';
	return check.result === 'partial' ? 'partly' : 'notYet';
}

export const markWords: Record<Mark, string> = { own: 'on your own', picked: 'picked right', placed: 'right at the start', placedPartly: 'partly there at the start',
	placedNew: 'new at the start', partly: 'partly there', partlyHelped: 'partly there, with help', helped: 'with help',
	notYet: 'not there yet', notYetHelped: 'not there yet, with help', unknown: 'didn’t know yet', first: 'first answer' };

/** A mark's words in one room: where the room's only help was its assigned reading, a helped answer reads
 * "after the reading", as the room's Help row does (#497), so the strip, the counts and the row agree. */
function markWord(mark: Mark, helpWasReading?: boolean): string {
	if (!helpWasReading) return markWords[mark];
	return mark === 'helped' ? 'after the reading' : markWords[mark].replace(/with help$/u, 'after the reading');
}

export const clearStepWords: Record<ClearStep, string> = { own: 'Right on your own', recall: 'Written from memory, no hint',
	laterDay: 'Right again on a later day', defend: 'Defended it', teach: 'Taught it back' };

/** A step's words. A page room's first answer never counts, so its step says when it can be met. */
export const stepWords = (step: ClearStep, fromPage?: true): string => fromPage && step === 'recall' ? 'From memory at a later check, no hint' : clearStepWords[step];

/** What an unaided pass in a page room earned and how many more clear the room (toClearOf), for its ending and Home.
 * Nothing unless the latest answer was the learner's own with no help standing, or while the number is not sure. */
function earnedLine(room: RoomView): string | undefined {
	if (!room.fromPage || room.helped || room.marks?.at(-1) !== 'own') return undefined;
	if (room.state === 'cleared') return 'Right on your own. This room is cleared.';
	const left = room.toClear?.answersLeft;
	if (!left) return undefined;
	return `Right on your own. ${left === 1 ? '1 more check like this clears' : `${left} more checks like this clear`} this room.`;
}

/** The line under a room's steps to clear: what is left once every step is met, and the rooms that must clear first.
 * A restore after a miss can take fewer answers, so more than one reads "up to". */
export function toClearLine(toClear: ToClear): string {
	if (toClear.waitsOnDoors) {
		if (toClear.answersLeft) return `Needs ${toClear.answersLeft === 1 ? '1 more right answer' : `up to ${toClear.answersLeft} more right answers`} on your own, and the rooms before it cleared.`;
		return toClear.steps.every((each) => each.done) ? 'Clears once the rooms before it are cleared.' : 'Needs the rooms before it cleared too.';
	}
	if (toClear.answersLeft === 1) return '1 more right answer on your own clears it.';
	if (toClear.answersLeft) return `Up to ${toClear.answersLeft} more right answers on your own clear it.`;
	return 'Answers with help do not count.';
}

/** One plain sentence for a room's answers, such as "3 answers: 2 on your own, 1 with help." */
export function evidenceSentence(marks: readonly Mark[] | undefined, helpWasReading?: boolean): string {
	if (!marks?.length) return 'No answers here yet.';
	return `${marks.length === 1 ? '1 answer' : `${marks.length} answers`}: ${evidenceCounts(marks, helpWasReading)}.`;
}

/** The counts alone, such as "2 on your own, 1 with help", for the room details beside the marks. */
export function evidenceCounts(marks: readonly Mark[], helpWasReading?: boolean): string {
	const counts = (['own', 'picked', 'partly', 'partlyHelped', 'helped', 'notYet', 'notYetHelped', 'unknown', 'first', 'placed', 'placedPartly', 'placedNew'] as const).flatMap((mark) => {
		const count = marks.filter((each) => each === mark).length;
		return count ? [`${count} ${markWord(mark, helpWasReading)}`] : [];
	});
	// "not there yet, with help" has its own comma, so a list that holds one keeps each count apart with a semicolon.
	return counts.join(counts.some((each) => each.includes(',')) ? '; ' : ', ');
}

/** The page title: the map's name on the shelf when the route set one, else the goal room's short name, not the
 * drafted goal sentence, which can run to 200 characters and filled a phone screen in the first dogfood run. A one-room
 * map has no goal room, so its room names it. */
export function mapTitle(view: MapView): string {
	return view.title ?? view.rooms.find((room) => room.goal)?.title ?? loneRoom(view)?.title ?? view.goal;
}

/** Rooms whose next check has come, so the learner tries them before rereading anything. */
export function dueRooms(view: MapView, now: number): MapView['rooms'] {
	return view.rooms.filter((room) => room.title && room.nextCheckAt && Date.parse(room.nextCheckAt) <= now);
}

/** The room of a one-room map. Only `drawPageRoom` writes one (`drawMap` needs four rooms), so this is how the browser
 * knows a room from the learner's own page: `pageRooms` holds the grading key and is never sent. When such a map can
 * hold a second room, this has to be replaced. */
export function loneRoom(view: MapView): MapView['rooms'][number] | undefined {
	return view.rooms.length === 1 ? view.rooms[0] : undefined;
}

/** The room the learner is in and when its own check opens, for the line under a room's ending. `own`: the map is this
 * conversation's one-room map, so the line needs no room mark on the conversation. `graded`: the answer that ended this chat
 * has its grade (RailMap), so what this chat's latest answer earned can show, while it is the room's latest. `uncleared`: the
 * room is still to clear, as the map holds it. */
export function endingCheck(view: MapView | undefined, conversationId: string, graded = false): { title: string; at: string; uncleared?: true; lastTried?: string; own?: true; earned?: string } | undefined {
	const room = view?.rooms.find((each) => each.here && each.title && each.nextCheckAt);
	const earned = graded && room && view?.lastAnswer?.roomId === room.id ? earnedLine(room) : undefined;
	return view && room && { title: room.title!, at: room.nextCheckAt!, ...(room.state !== 'cleared' && { uncleared: true as const }), ...(room.lastTried && { lastTried: room.lastTried }), ...(earned && { earned }),
		...(view.id === conversationId && loneRoom(view) && { own: true as const }) };
}

/** A group on the map card's back face, in the order the back shows them. */
export type RoomGroupKey = 'here' | 'due' | 'open' | 'later' | 'fogged' | 'cleared';

/** The map card's back face, All rooms (map cards build, 2026-12-15): every room by what to do there. The room the
 * learner is in, rooms ready to check, open doors, rooms suggested later, unexplored rooms, then cleared ground. A fogged
 * room has no name (mapView), so the unexplored group counts those (`hidden`); the goal stays named. Empty groups are
 * left out. */
export function roomGroups(view: MapView, now: number): { key: RoomGroupKey; rooms: MapView['rooms']; hidden?: number }[] {
	const due = new Set(dueRooms(view, now));
	const keyOf = (room: MapView['rooms'][number]): RoomGroupKey => room.here ? 'here' : due.has(room) ? 'due' : room.state;
	const order: RoomGroupKey[] = ['here', 'due', 'open', 'later', 'fogged', 'cleared'];
	const hidden = view.rooms.filter((room) => room.title === undefined).length;
	return order.map((key) => ({ key, rooms: view.rooms.filter((room) => room.title !== undefined && keyOf(room) === key),
		...(key === 'fogged' && hidden > 0 && { hidden }) }))
		.filter((group) => group.rooms.length > 0 || group.hidden);
}

/** The room the map page opens on: a room due for a check before the room the learner is in, because
 * the spaced check is what the map is for when a learner comes back (critique 2026-12-06). */
export function startRoom(view: MapView, now: number, offeredRoomId?: string): string | undefined {
	// A map with no answers yet has no room in play: it opens on its first open room, where the learner can begin.
	const first = view.rooms.some((room) => room.visited) ? undefined : view.rooms.find((room) => room.state === 'open' && room.title);
	const due = dueRooms(view, now);
	return due.find((room) => room.id === offeredRoomId)?.id ?? due[0]?.id ?? view.rooms.find((room) => room.here)?.id ?? first?.id;
}

/** One line under the title. A room due for a check leads, because trying to recall beats rereading.
 * Otherwise the room the learner is working on, so a new map reads as a step, not "0 of 5 rooms
 * cleared" (skeptic sim, 2026-12-03). The count shows once a room is cleared. */
export function mapSummary(view: MapView, now: number): string {
	const due = dueRooms(view, now);
	const here = view.rooms.find((room) => room.here && room.title);
	const next = view.rooms.find((room) => room.state === 'open' && room.title);
	return [due.length ? `Ready to check: ${names(due.map((room) => room.title!))}. Try ${due.length === 1 ? 'it' : 'them'} without help.`
		: here ? `Working on ${here.title}.` : next ? `Start with ${next.title}.` : '',
		view.clearedCount === 0 ? '' : `${view.clearedCount} of ${view.rooms.length} rooms cleared.`].filter(Boolean).join(' ');
}

/** Whether the learner already knows this conversation's map, so nothing says "Your map is ready". A map is news in
 * the conversation that drew it, until the learner opens it (`seen`, kept by the map's id or, before, the conversation's).
 * A conversation started at a room of a map (Start with, Continue, Practice, a check) came from that map, so the map is
 * never news there: an open room's strip read "Your map is ready", then the room, then "Your map is ready" again on
 * reload (phone dogfood, 2026-12-17). */
export function mapKnown(mapId: string | undefined, conversationId: string, seen: (id: string | undefined) => boolean): boolean {
	return (mapId !== undefined && mapId !== conversationId) || seen(mapId) || seen(conversationId);
}

/** The learner's first message in a conversation started from a room: their own words, shown in the
 * composer to edit or send, so the tutor learns the room the way it learns any topic. */
export function practiceOpener(view: MapView, room: { title?: string; canDo?: string }): string {
	return practiceOpenerFor(mapTitle(view), room);
}

/** practiceOpener from the map's name alone, for Home, which has the map list and not the map. */
export function practiceOpenerFor(name: string, room: { title?: string; canDo?: string }): string {
	return `I want to practice "${room.title}" from my map for ${name}. By the end I want to ${lowerFirst(room.canDo ?? '')}.`;
}

function lowerFirst(text: string): string {
	return text.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '');
}

/** What just changed on the map between two reads, shown on that room beside the conversation so an
 * answer's mark and a cleared room land as they happen (2026-12-03 tester: "know immediately if your
 * answers are right"). It uses the map page's own words, never right or wrong: the grader is unproven,
 * so a wrong mark costs a label, not a false verdict. A cleared room wins over a new mark. `event`: the first answer in a
 * page room, so while its check is tomorrow the rail says `firstToday` for `text`. */
export type MapNews = { roomId: string; text: string; event?: true };

const firstSaved = 'First answer saved';

/** A page room's day-one news (Jon's words, 2026-12-26): what happened and what comes next, not a mark. */
export const firstToday = `${firstSaved}. Comes back tomorrow.`;

/** Why a page room's first answer is not in what clears it: the rule, not a claim that anyone helped. */
export const firstRule = 'Your first answer does not count. Checks from memory do.';

/** Whether the room's next check is tomorrow in the learner's own calendar. Read at render, so a tab left open past
 * midnight stops saying "tomorrow". */
export function checkIsTomorrow(room: { nextCheckAt?: string }, now: number): boolean {
	return room.nextCheckAt !== undefined && checkTimeWords(room.nextCheckAt, now).startsWith('tomorrow');
}

export function mapNews(before: MapView, after: MapView): MapNews | undefined {
	const was = new Map(before.rooms.map((room) => [room.id, room]));
	const cleared = after.rooms.find((room) => room.state === 'cleared' && was.get(room.id)?.state !== 'cleared');
	if (cleared) return { roomId: cleared.id, text: 'Cleared' };
	const answered = after.rooms.filter((room) => (room.marks?.length ?? 0) > (was.get(room.id)?.marks?.length ?? 0));
	return answerNews(answered.find((room) => room.here) ?? answered[0]);
}

function answerNews(latest: RoomView | undefined): MapNews | undefined {
	const mark = latest?.marks?.at(-1);
	if (!latest?.title || !mark) return undefined;
	if (mark === 'first') return { roomId: latest.id, text: firstSaved, event: true };
	return { roomId: latest.id, text: `Last answer: ${markWord(mark, latest.helpWasReading)}` };
}

/** The line at the foot of one answer: its own stored mark, not the room's latest, and when the room's next check opens.
 * An answer with no stored check has no line, and neither has a placement answer. `submissionId` is the answer's id as
 * `checks` hold it: over a whole map, a linked visit's answer goes by its joined id (skill-map-store.ts). */
export function footLine(map: SkillMap, checks: readonly Check[], submissionId: string, now: number): string | undefined {
	const standing = answersByTime(checks);
	const check = standing.find((each) => each.submissionId === submissionId && each.kind !== 'placement');
	const room = check && mapView(map, checks).rooms.find((each) => each.id === check.roomId);
	// `mapView` gives a room one mark per standing answer in this same order, so the answer's place finds its own mark.
	const mark = check && room?.marks?.[standing.filter((each) => each.roomId === check.roomId).indexOf(check)];
	return mark && room?.nextCheckAt ? `${mark === 'first' ? firstSaved : `Last answer: ${markWords[mark]}`}. Check from memory ${checkTimeWords(room.nextCheckAt, now)}, on Home.` : undefined;
}

/** The rail beside the conversation: the latest read of its map, and its news. `graded` is the answer that ended this chat's
 * room, once a read has shown its grade: from then on, this chat's last answer is that one or a newer one. */
export type RailMap = { view: MapView; news?: MapNews; graded?: string };

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

/** The rail after a read of the map: news of what changed since the read before, or, when no new mark
 * landed, the news it had. `endedBy` is the answer that ended this chat's room, once one did. The news then stands beside
 * that ending, so it is only that answer's own mark, or a newer one from this chat (`lastAnswer`), on a reload and in a
 * reopened chat too. An answer given in another conversation of the map is never its label (outside review, 2026-12-25). */
export function railAfterRead(before: RailMap | undefined, found: MapView, endedBy?: string): RailMap {
	const changed = before && mapNews(before.view, found);
	if (endedBy === undefined) return before && same(before.view, found) ? before : { view: found, news: changed ?? before?.news };
	const last = found.lastAnswer;
	const graded = last?.submissionId === endedBy || before?.graded === endedBy;
	const room = graded ? found.rooms.find((each) => each.id === last?.roomId) : undefined;
	const cleared = room && [changed, before?.news].find((news) => news?.roomId === room.id && news.text === 'Cleared');
	const label = cleared ?? answerNews(room);
	// The same answer keeps the same news object (map-rail.tsx).
	const news = same(before?.news, label) && before?.view.lastAnswer?.submissionId === last?.submissionId ? before?.news : label;
	if (before && news === before.news && same(before.view, found) && (before.graded === endedBy) === graded) return before;
	return { view: found, news, ...(graded && { graded: endedBy }) };
}

/** The rail once the learner sends another answer. News belongs to one answer, so the last answer's news comes
 * down. The judge grades the new answer only after its reply settles, and can take a minute: until then, the old
 * news stood beside the new answer (states audit 2026-12-14: "on your own" beside a helped answer for 8 s).
 * A message after the room ended (`endedBy`) is never graded, so the ending's news stays. */
export function railAfterSend(before: RailMap | undefined, endedBy?: string): RailMap | undefined {
	return before?.news && endedBy === undefined ? { view: before.view } : before;
}

export function names(titles: string[]): string {
	return titles.length < 2 ? titles.join('') : `${titles.slice(0, -1).join(', ')} and ${titles.at(-1)}`;
}

/** The quiet line under a map's cover in "Your maps". No "0 of 5 rooms cleared" after a first session:
 * rooms clear only across days, so it leads with the size. Rooms ready to check show on the cover and
 * lead the page, so this line stays short enough for a cover's width. */
export function mapProgress(map: Pick<MapListing, 'cleared' | 'rooms'>): string {
	return map.cleared === 0 ? roomCount(map.rooms) : `${map.cleared} of ${map.rooms} cleared`;
}


/** What a due room checks, put to the learner as a question before the check starts, on Home and in the room alike.
 * The room opens on these same words (due-check.ts), and the learner's first message answers them. */
export function checkQuestion(canDo: string): string {
	return `Can you ${canDo.replace(/^\p{Lu}(?!\p{Lu})/u, (first) => first.toLowerCase()).replace(/[.\s]+$/u, '')}?`;
}

/** When a map with nothing to do opens its next check, in the learner's own calendar days. */
export function nextCheckWords(at: string, now: number): string {
	const then = new Date(at);
	const days = calendarDay(then) - calendarDay(new Date(now));
	if (days <= 0) return 'Your next check opens later today.';
	if (days === 1) return 'Your next check opens tomorrow.';
	if (days < 7) return `Your next check opens on ${then.toLocaleDateString('en-US', { weekday: 'long' })}.`;
	return `Your next check opens on ${then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.`;
}

/** When a room's check opens, in the learner's own calendar and clock: "tomorrow at 8 PM", "Saturday at 9 AM". */
export function checkTimeWords(at: string, now: number): string {
	const then = new Date(at);
	const days = calendarDay(then) - calendarDay(new Date(now));
	const time = then.toLocaleTimeString('en-US', then.getMinutes() ? { hour: 'numeric', minute: '2-digit' } : { hour: 'numeric' });
	const day = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : days < 7
		? then.toLocaleDateString('en-US', { weekday: 'long' }) : then.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
	// A no-break space keeps "3:23 PM" on one line (prod dogfood, 2026-12-18).
	return `${day} at ${time.replace(/\s(?=[AP]M$)/u, '\u00a0')}`;
}

function calendarDay(date: Date): number {
	return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
}

/** "1 room", "4 rooms". */
export function roomCount(count: number): string {
	return `${count} ${count === 1 ? 'room' : 'rooms'}`;
}

/** A library map's preview rooms, top to bottom as on Home's trail and the map page: the goal on top, the rooms
 * past the first few as one fogged count under it, then the first few with the first room at the foot, so the
 * learner climbs the same way before they add the map as after (map consolidation, 2026-12-11). */
export function previewRooms<Room extends { goal?: boolean }>(rooms: readonly Room[], shown = 3): { goal?: Room; hidden: number; first: Room[] } {
	const rest = rooms.filter((room) => !room.goal);
	return { goal: rooms.find((room) => room.goal), hidden: Math.max(0, rest.length - shown), first: rest.slice(0, shown).reverse() };
}

/** Every room ready to check across the learner's maps in use, the longest waiting first. */
export function readyToCheck(maps: readonly MapListing[]): (DueRoom & { mapId: string; mapTitle: string })[] {
	return maps.filter((map) => !map.archived).flatMap((map) => map.due.map((room) => ({ ...room, mapId: map.id, mapTitle: map.title })))
		.sort((a, b) => a.at.localeCompare(b.at));
}

/** The maps the map title's switcher offers: the learner's maps in use, without the one already open (map
 * consolidation, 2026-12-11). Archived maps and the library stay on Your maps, one tap further. */
export function otherMaps(maps: readonly MapListing[], openId: string | undefined): MapListing[] {
	return maps.filter((map) => !map.archived && map.id !== openId);
}

/** "Your maps" in its three parts: maps in use, archived maps, and library maps the learner has no copy
 * of yet. An archived copy of a library map is not offered again: Restore brings it back with its answers. */
export function myMapsParts<Entry extends { id: string }>(maps: readonly MapListing[], library: readonly Entry[]) {
	const copied = new Set(maps.flatMap((map) => map.library ? [map.library] : []));
	return { copied, active: maps.filter((map) => !map.archived), archived: maps.filter((map) => map.archived),
		addable: library.filter((entry) => !copied.has(entry.id)) };
}

/** What practice before a room's check does (PR 587): it stores no check, so the check and progress stay. The tutor's
 * help still makes a check within one sitting (`spacedClearMs`) count as with help, so a close check says so (practice rules, 2026-12-18). */
export const practiceSoon = (at: string, now: number) => Date.parse(at) - now < spacedClearMs;
export const practiceWarning = 'Practicing now can make that check count as with help.';
/** What a check says before it is answered, on Home, on Your maps and on the check itself. The help was given `spacedClearMs` before
 * `helpedUntil`. A part of a minute counts as the next one, so the time is never too early. */
export function checkHint(helpedUntil: string | undefined, now: number): string {
	const until = Math.ceil(Date.parse(helpedUntil ?? '') / 60_000) * 60_000;
	if (!helpedUntil || !(Date.parse(helpedUntil) > now)) return 'Answer from memory, without help.';
	const [day, time] = checkTimeWords(new Date(until).toISOString(), now).split(' at ');
	const helped = calendarDay(new Date(Date.parse(helpedUntil) - spacedClearMs)) === calendarDay(new Date(now)) ? 'today' : 'yesterday';
	return `You worked on this room with the tutor ${helped}, so this check will count as with help. It counts on your own after ${time}${day === 'today' ? '' : ` ${day}`}.`;
}
export function practiceLine(at: string, now: number): string {
	return `Practice won't move your check or change your progress.${practiceSoon(at, now) ? ` ${practiceWarning}` : ''}`;
}
