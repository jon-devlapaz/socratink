import { openTrayDraft } from './chat-draft.ts';

/** What lies in Home's tray: one thing the learner brought. Nothing is sent. Words stay in this tab, as an unsent
 * draft does. A file lives in this page's memory, so the reload that leaves a conversation takes it out. */
export type TrayThing = { kind: 'file'; file: File; preview?: string } | { kind: 'words'; text: string };

/** `ready`: the page knows whose tray this is. `covered`: it is asking again (tray-owner.ts), so nothing in it shows. `unkept`: the browser refused to store these words, so a reload would
 * lose them. */
type TrayState = { thing?: TrayThing; draft: string; ready?: boolean; covered?: 'checking' | 'failed'; unkept?: boolean };

/** One copy for the tab, with its owner's id on it: it is never shown to anyone else, and goes once someone else is here. */
type Kept = { owner: string; words?: string; draft: string };

let state: TrayState = { draft: '' };
const listeners = new Set<() => void>();

let keep: ((next: TrayState) => boolean) | undefined;

function change(next: TrayState) {
	state = { ...next, unkept: !(keep?.(next) ?? true) };
	for (const listener of listeners) listener();
}

function keptFor(ids: readonly string[], stored: string | undefined): TrayState {
	try {
		const { owner, words, draft } = JSON.parse(stored ?? '') as Kept;
		if (ids.includes(owner)) return { ...(words ? { thing: { kind: 'words', text: words } } : {}), draft };
	} catch {
	}
	return { draft: '' };
}

export const tray = {
	read: () => state,
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => { listeners.delete(listener); };
	},
	/** The tray opens once the page knows who is here. What they kept as a guest is theirs too. */
	openFor(owner: string, aliases: readonly string[]) {
		const { restored, save } = openTrayDraft();
		keep = ({ thing, draft }) => {
			const words = thing?.kind === 'words' ? thing.text : undefined;
			const kept = save(words || draft ? JSON.stringify({ owner, words, draft } satisfies Kept) : '');
			// An older copy must not come back in place of the words that did not fit.
			if (!kept) save('');
			return kept;
		};
		change({ ...keptFor([owner, ...aliases], restored), ready: true });
	},
	cover(covered: TrayState['covered']) {
		if (state.covered !== covered) change({ ...state, covered });
	},
	/** Someone else is here now: nothing stays, on the page or in the tab. */
	leave() {
		change({ draft: '' });
		keep = undefined;
	},
	putFile(file: File) {
		change({ ...state, thing: { kind: 'file', file, ...(file.type.startsWith('image/') ? { preview: URL.createObjectURL(file) } : {}) } });
	},
	/** Words being written in the tray, before they are laid in it. */
	write(draft: string) { change({ ...state, draft }); },
	putWords() {
		// Kept exactly as pasted: in code and verse the spaces mean something.
		if (state.draft.trim()) change({ ...state, thing: { kind: 'words', text: state.draft }, draft: '' });
	},
	/** Words taken out go back to the field they were written in: the learner's own words are never thrown away. */
	takeOut() {
		const { thing, draft } = state;
		if (thing?.kind === 'file' && thing.preview) URL.revokeObjectURL(thing.preview);
		change({ ...state, thing: undefined, draft: thing?.kind === 'words' ? thing.text : draft });
	},
};

/** "PDF, 2.4 MB": the name's ending in capitals, then the size. */
export function describeFile({ name, size }: Pick<File, 'name' | 'size'>) {
	const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
	const amount = size < 1_000_000 ? `${Math.max(1, Math.round(size / 1_000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`;
	return ending ? `${ending}, ${amount}` : amount;
}
