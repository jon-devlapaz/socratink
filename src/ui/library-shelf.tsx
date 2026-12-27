import type { CSSProperties, ReactNode } from 'react';
import type { LibraryEntry } from '../learning/curated-maps.ts';

/** One cloth for each subject: the map pins' cobalt, moss and oxblood, and two quieter bindings. */
const cloths = [1, 2, 3, 4, 5].map((n) => `var(--cloth-${n})`);
/** A small line engraving on each cover, by subject: a figure that holds itself, two overlapping groups,
 * a balance, a network, and lines of type. */
const engravings: Record<string, ReactNode> = {
	'Computer science': <><rect x="14" y="10" width="72" height="60" /><rect x="26" y="20" width="48" height="40" /><rect x="38" y="30" width="24" height="20" /><rect x="46" y="37" width="8" height="6" /></>,
	Psychology: <><circle cx="40" cy="40" r="24" /><circle cx="60" cy="40" r="24" /><circle cx="50" cy="40" r="3" /></>,
	Humanities: <><path d="M50 12v54M30 66h40M18 26h64" /><path d="M18 26 8 48h20zM82 26 72 48h20z" /></>,
	'Artificial intelligence': <><circle cx="20" cy="22" r="4" /><circle cx="20" cy="58" r="4" /><circle cx="50" cy="40" r="5" /><circle cx="80" cy="22" r="4" /><circle cx="80" cy="58" r="4" /><path d="M24 24 46 37M24 56 46 43M54 37 76 24M54 43 76 56" /></>,
};
const typeLines = <><path d="M16 22h68M16 34h68M16 46h52M16 58h60" /></>;

export const bookId = (id: string) => `begin-book-${id}`;

/** The library as a shelf of covers (begin.css), each opening its map: on Home, and on Your maps. The covers print on
 * any page they stand on, so a library map looks the same wherever it is offered. */
export function LibraryShelf({ library, owned, id, onOpen }: { library: LibraryEntry[]; owned?: ReadonlySet<string>; id?: string; onOpen: (topic: LibraryEntry) => void }) {
	return (
		<ul id={id} className="begin-books">
			{/* A book keeps its number and cloth whichever others are on the shelf. */}
			{library.map((topic, index) => !owned?.has(topic.id) && (
				<li key={topic.id} data-library={topic.id}>
					<button type="button" className="begin-book" id={id ? undefined : bookId(topic.id)} aria-describedby={`${id ?? 'begin'}-hook-${topic.id}`}
						style={{ '--cloth': cloths[index % cloths.length] } as CSSProperties} onClick={() => onOpen(topic)}>
						{/* The cover's name is its title alone; the series line, art and subject are decoration. */}
						<span className="begin-binding">
							<span className="begin-series" aria-hidden="true">Socratink · {String(index + 1).padStart(2, '0')}</span>
							<b>{topic.topic}</b>
							<svg className="begin-engraving" viewBox="0 0 100 80" fill="none" aria-hidden="true">{engravings[topic.field] ?? typeLines}</svg>
							<span className="begin-subject" aria-hidden="true">{topic.field}</span>
						</span>
					</button>
					<span className="sr-only" id={`${id ?? 'begin'}-hook-${topic.id}`}>{topic.hook}</span>
				</li>
			))}
		</ul>
	);
}
