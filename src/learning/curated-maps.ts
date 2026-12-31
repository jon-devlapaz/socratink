import aiAgents from './curated-maps/ai-agents.json' with { type: 'json' };
import baseRates from './curated-maps/base-rates.json' with { type: 'json' };
import languageModels from './curated-maps/language-models.json' with { type: 'json' };
import recursion from './curated-maps/recursion.json' with { type: 'json' };
import utilitarianism from './curated-maps/utilitarianism.json' with { type: 'json' };
import { curatedHomeTopic } from './placement-view.ts';
import { atAnswerTime, drawMap, helpInForce, latestJudgments, type Check, type SkillMap } from './skill-map.ts';

/** Hand-made maps aligned to open courses (src/learning/curated-maps/*.json). Home lists
 * them, the learner picks one, and code asks its fixed placement questions (placement.ts). Typed words open none. */
export type CuratedCheck = { prompt: string; keyIdeas: string[] };
/** A real text by a person in the field, assigned to a room: read once, alone, before answering from
 * memory. Socratink never writes one; a person checked the link and the section against the room. */
export type Reading = { title: string; author: string; section: string; minutes: number; url: string };
export type Curated = { id: string; topic: string; hook: string; course: string; source: string;
	/** The broad field Home names over the question, such as "Computer science". */
	field: string;
	map: SkillMap; checks: Map<string, CuratedCheck[]>;
	/** A short written lesson for each room placement asks about: a room the learner missed opens on it. */
	lessons: Map<string, string>;
	/** The room's assigned reading, for rooms that have one. */
	readings: Map<string, Reading> };

/** The written questions a sitting in the room asks: all but the last, which is held back for a later day
 * (laterQuestion), so a check then can ask something the learner has not seen. A room with one question asks it. */
export function sittingChecks(checks: readonly CuratedCheck[]): readonly CuratedCheck[] {
	return checks.length > 1 ? checks.slice(0, -1) : checks;
}

/** Each standing answer to the room's written questions, in the order given, with its question's place in the room's list.
 * Placement asks the first question and stores no place. An answer stored before questions were named says nothing. */
function writtenAnswers(roomId: string, checks: readonly Check[]) {
	const given = atAnswerTime(checks);
	const helped = helpInForce(given);
	return latestJudgments(given).filter((check) => check.roomId === roomId).sort((a, b) => Date.parse(a.at) - Date.parse(b.at)).flatMap((check) => {
		const place = check.item ?? (check.kind === 'placement' ? 0 : undefined);
		return place === undefined ? [] : [{ place, missed: check.result !== 'correct', shown: check.result === 'correct' && check.later !== undefined && !helped(check) }];
	});
}

/** The room's written questions the learner missed and has not yet answered right alone on a later day, by their place in
 * the room's list, the longest waiting first. A right answer the same day, or with help, leaves the question waiting. */
export function missedQuestions(roomId: string, checks: readonly Check[]): number[] {
	// A Map keeps its keys in the order set, so an answer to a waiting question moves that question to the end.
	const waiting = new Map<number, true>();
	for (const { place, missed, shown } of writtenAnswers(roomId, checks)) {
		const waits = !shown && (missed || waiting.has(place));
		waiting.delete(place);
		if (waits) waiting.set(place, true);
	}
	return [...waiting.keys()];
}

/** The written question a room's check on a later day asks, with its key. A question the learner missed comes back first
 * (missedQuestions; Jon, 2026-12-28). With none waiting, the check asks the held-back last question until it is answered,
 * then the room's first question and the last in turn. `later` counts the room's later checks already answered (stored on
 * each one), so it says which check this is, not which question. */
export function laterQuestion(curated: Curated | undefined, roomId: string, checks: readonly Check[]): (CuratedCheck & { later: number }) | undefined {
	const written = curated?.checks.get(roomId);
	if (!written?.length) return undefined;
	const later = checks.reduce((next, check) => check.roomId === roomId && check.later !== undefined ? Math.max(next, check.later + 1) : next, 0);
	const last = written.length - 1;
	const answered = writtenAnswers(roomId, checks).map(({ place }) => place);
	const inTurn = answered.includes(last) && answered.lastIndexOf(0) < answered.lastIndexOf(last) ? 0 : last;
	return { ...written[missedQuestions(roomId, checks)[0] ?? inTurn]!, later };
}

/** Placement asks the first fixed check of this many rooms, from the start of the map. */
export const placementRooms = 3;

/** "humanities (moral philosophy)" reads "Humanities": the broad field only, in sentence case. */
const fieldName = (field: string) => field.replace(/\s*\(.*$/u, '').replace(/^\p{Ll}/u, (first) => first.toUpperCase());

const curated: Curated[] = Object.entries({ recursion, 'base-rates': baseRates, utilitarianism, 'ai-agents': aiAgents, 'language-models': languageModels }).map(([id, entry]) => {
	const drawn = drawMap(entry.map);
	if (!drawn.ok) throw new Error(`Curated map ${entry.topic} does not draw.`);
	return { id, topic: entry.topic, hook: entry.hook, course: entry.source.short, source: entry.source.course, field: fieldName(entry.field),
		map: drawn.value, checks: new Map(entry.rooms.map((room) => [room.room, room.checks])),
		lessons: new Map(entry.rooms.flatMap((room) => 'lesson' in room && room.lesson ? [[room.room, room.lesson] as const] : [])),
		readings: new Map(entry.rooms.flatMap((room) => 'reading' in room && room.reading ? [[room.room, room.reading as Reading] as const] : [])) };
});

/** What Home shows of one curated map: its question, its rooms in order and the placement questions.
 * Key ideas stay on the server: they are the answers. */
export type LibraryEntry = { id: string; topic: string; hook: string; course: string; source: string; field: string; goal: string;
	rooms: { id: string; title: string; canDo: string; goal: boolean }[];
	questions: { roomId: string; prompt: string }[] };

export function curatedLibrary(): LibraryEntry[] {
	return curated.map(({ id, topic, hook, course, source, field, map, checks }) => ({ id, topic, hook, course, source, field, goal: map.goal,
		rooms: map.rooms.map((room) => ({ id: room.id, title: room.title, canDo: room.canDo, goal: room.goal === true })),
		questions: map.rooms.slice(0, placementRooms).map((room) => ({ roomId: room.id, prompt: checks.get(room.id)![0]!.prompt })) }));
}

/** One curated map by its id, such as `utilitarianism`. */
export const curatedById = (id: string): Curated | undefined => curated.find((entry) => entry.id === id);

/** The curated map a home conversation id names (placement-view.ts), if it is one. */
export function curatedAtHome(conversationId: string): Curated | undefined {
	const topic = curatedHomeTopic(conversationId);
	return curated.find((entry) => entry.id === topic);
}

/** A stored map that came from a curated map: the tutor's own text maps never re-draw it. */
export function curatedForMap(map: SkillMap): Curated | undefined {
	return curated.find((entry) => entry.map.goal === map.goal && entry.map.rooms.every((room) => map.rooms.some((own) => own.id === room.id)));
}

export function isCurated(map: SkillMap): boolean {
	return curatedForMap(map) !== undefined;
}
