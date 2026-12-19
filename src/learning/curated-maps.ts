import aiAgents from './curated-maps/ai-agents.json' with { type: 'json' };
import baseRates from './curated-maps/base-rates.json' with { type: 'json' };
import languageModels from './curated-maps/language-models.json' with { type: 'json' };
import recursion from './curated-maps/recursion.json' with { type: 'json' };
import utilitarianism from './curated-maps/utilitarianism.json' with { type: 'json' };
import { curatedHomeTopic } from './placement-view.ts';
import { drawMap, type Check, type SkillMap } from './skill-map.ts';

/** Hand-made maps aligned to open courses (src/learning/curated-maps/*.json). A conversation whose first
 * message names one starts on it, so placement uses fixed questions instead of a model-drafted map.
 * With the library on, Home lists them and code asks the placement questions (placement.ts). */
export type CuratedCheck = { prompt: string; keyIdeas: string[] };
/** A real text by a person in the field, assigned to a room: read once, alone, before answering from
 * memory. Socratink never writes one; a person checked the link and the section against the room. */
export type Reading = { title: string; author: string; section: string; minutes: number; url: string };
export type Curated = { id: string; topic: string; hook: string; course: string; source: string; aliases: string[];
	/** The broad field Home names over the question, such as "Computer science". */
	field: string;
	map: SkillMap; checks: Map<string, CuratedCheck[]>;
	/** A short written lesson for each room placement asks about: a room the learner missed opens on it. */
	lessons: Map<string, string>;
	/** The room's assigned reading, for rooms that have one. */
	readings: Map<string, Reading> };

/** The written questions a sitting in the room asks: all but the last, which is held back for a later day
 * (laterQuestion), so that day's check asks something the learner has not seen. A room with one question asks it. */
export function sittingChecks(checks: readonly CuratedCheck[]): readonly CuratedCheck[] {
	return checks.length > 1 ? checks.slice(0, -1) : checks;
}

/** The written question a room's check on a later day asks, with its key. The first such check of a room asks the
 * held-back last question, the second asks the room's first question again, and so on in turn. `later` counts the
 * room's later checks already answered (stored on each one), so it says which this is: 0 is the unseen question. */
export function laterQuestion(curated: Curated | undefined, roomId: string, checks: readonly Pick<Check, 'roomId' | 'later'>[]): (CuratedCheck & { later: number }) | undefined {
	const written = curated?.checks.get(roomId);
	if (!written?.length) return undefined;
	const later = checks.reduce((next, check) => check.roomId === roomId && check.later !== undefined ? Math.max(next, check.later + 1) : next, 0);
	return { ...(later % 2 === 0 ? written.at(-1)! : written[0]!), later };
}

/** Placement asks the first fixed check of this many rooms, from the start of the map. */
export const placementRooms = 3;

/** "humanities (moral philosophy)" reads "Humanities": the broad field only, in sentence case. */
const fieldName = (field: string) => field.replace(/\s*\(.*$/u, '').replace(/^\p{Ll}/u, (first) => first.toUpperCase());

const curated: Curated[] = Object.entries({ recursion, 'base-rates': baseRates, utilitarianism, 'ai-agents': aiAgents, 'language-models': languageModels }).map(([id, entry]) => {
	const drawn = drawMap(entry.map);
	if (!drawn.ok) throw new Error(`Curated map ${entry.topic} does not draw.`);
	return { id, topic: entry.topic, hook: entry.hook, course: entry.source.short, source: entry.source.course, field: fieldName(entry.field),
		aliases: entry.aliases, map: drawn.value, checks: new Map(entry.rooms.map((room) => [room.room, room.checks])),
		lessons: new Map(entry.rooms.flatMap((room) => 'lesson' in room && room.lesson ? [[room.room, room.lesson] as const] : [])),
		readings: new Map(entry.rooms.flatMap((room) => 'reading' in room && room.reading ? [[room.room, room.reading as Reading] as const] : [])) };
});

/** What Home shows of one curated map: its question, its rooms in order and the placement questions.
 * Key ideas stay on the server: they are the answers. */
export type LibraryEntry = { id: string; topic: string; hook: string; course: string; source: string; field: string; goal: string;
	rooms: { id: string; title: string; canDo: string; goal: boolean }[];
	/** Which room each room builds on, so the question's card draws the map as the map page does. `from` is required by `to`. */
	doors: { from: string; to: string }[];
	questions: { roomId: string; prompt: string }[] };

export function curatedLibrary(): LibraryEntry[] {
	return curated.map(({ id, topic, hook, course, source, field, map, checks }) => ({ id, topic, hook, course, source, field, goal: map.goal,
		rooms: map.rooms.map((room) => ({ id: room.id, title: room.title, canDo: room.canDo, goal: room.goal === true })),
		doors: map.doors.map(({ from, to }) => ({ from, to })),
		questions: map.rooms.slice(0, placementRooms).map((room) => ({ roomId: room.id, prompt: checks.get(room.id)![0]!.prompt })) }));
}

/** One curated map by its id, such as `utilitarianism`. */
export const curatedById = (id: string): Curated | undefined => curated.find((entry) => entry.id === id);

/** The curated map a home conversation id names (placement-view.ts), if it is one. */
export function curatedAtHome(conversationId: string): Curated | undefined {
	const topic = curatedHomeTopic(conversationId);
	return curated.find((entry) => entry.id === topic);
}

/** The curated map a learner's first message asks for, by a whole-word alias. */
export function curatedFor(text: string): Curated | undefined {
	const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ')} `;
	return curated.find((entry) => entry.aliases.some((alias) => words.includes(` ${alias} `) || words.includes(` ${alias}s `)));
}

/** A stored map that came from a curated map: the tutor's own text maps never re-draw it. */
export function curatedForMap(map: SkillMap): Curated | undefined {
	return curated.find((entry) => entry.map.goal === map.goal && entry.map.rooms.every((room) => map.rooms.some((own) => own.id === room.id)));
}

export function isCurated(map: SkillMap): boolean {
	return curatedForMap(map) !== undefined;
}
