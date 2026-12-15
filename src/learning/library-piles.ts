import type { LibraryEntry } from './curated-maps.ts';

/** Home lays the library out as one pile of cards for each subject (a map's field), so a subject with several
 * maps takes one place on the page and the page still fits one row. Subjects keep the order they first appear
 * in the library, and maps keep their library order inside a pile: the first one is the pile's top card. */
export type Pile = { field: string; maps: LibraryEntry[] };

export function libraryPiles(library: LibraryEntry[]): Pile[] {
	const piles = new Map<string, LibraryEntry[]>();
	for (const map of library) piles.set(map.field, [...(piles.get(map.field) ?? []), map]);
	return [...piles].map(([field, maps]) => ({ field, maps }));
}

export const pileCount = (maps: number) => `${maps} ${maps === 1 ? 'map' : 'maps'}`;
