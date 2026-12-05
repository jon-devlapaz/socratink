import baseRates from './curated-maps/base-rates.json' with { type: 'json' };
import recursion from './curated-maps/recursion.json' with { type: 'json' };
import utilitarianism from './curated-maps/utilitarianism.json' with { type: 'json' };
import { drawMap, type SkillMap } from './skill-map.ts';

/** Hand-made maps aligned to open courses (src/learning/curated-maps/*.json). A conversation whose first
 * message names one starts on it, so placement uses fixed questions instead of a model-drafted map. */
type Check = { prompt: string; keyIdeas: string[] };
type Curated = { topic: string; aliases: string[]; map: SkillMap; checks: Map<string, Check[]> };

const curated: Curated[] = [recursion, baseRates, utilitarianism].map((entry) => {
	const drawn = drawMap(entry.map);
	if (!drawn.ok) throw new Error(`Curated map ${entry.topic} does not draw.`);
	return { topic: entry.topic, aliases: entry.aliases, map: drawn.value,
		checks: new Map(entry.rooms.map((room) => [room.room, room.checks])) };
});

/** The curated map a learner's first message asks for, by a whole-word alias. */
export function curatedFor(text: string): Curated | undefined {
	const words = ` ${text.toLowerCase().replace(/[^\p{L}\p{N}-]+/gu, ' ')} `;
	return curated.find((entry) => entry.aliases.some((alias) => words.includes(` ${alias} `) || words.includes(` ${alias}s `)));
}

/** A stored map that came from a curated map: the tutor's own text maps never re-draw it. */
export function isCurated(map: SkillMap): boolean {
	return curated.some((entry) => entry.map.goal === map.goal && entry.map.rooms.every((room) => map.rooms.some((own) => own.id === room.id)));
}
