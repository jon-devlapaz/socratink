/** What lies in Home's tray: one thing the learner brought. It stays in this page's memory, so nothing is sent or
 * stored, and a reload empties it. Kept outside React because a new conversation draws Home again. */
export type TrayThing = { kind: 'file'; file: File; preview?: string } | { kind: 'words'; text: string };

type TrayState = { thing?: TrayThing; draft: string };

let state: TrayState = { draft: '' };
const listeners = new Set<() => void>();

function change(next: TrayState) {
	state = next;
	for (const listener of listeners) listener();
}

export const tray = {
	read: () => state,
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => { listeners.delete(listener); };
	},
	putFile(file: File) {
		change({ ...state, thing: { kind: 'file', file, ...(file.type.startsWith('image/') ? { preview: URL.createObjectURL(file) } : {}) } });
	},
	/** Words being written in the tray, before they are laid in it. */
	write(draft: string) { change({ ...state, draft }); },
	putWords() {
		const text = state.draft.trim();
		if (text) change({ thing: { kind: 'words', text }, draft: '' });
	},
	/** Words taken out go back to the field they were written in: the learner's own words are never thrown away. */
	takeOut() {
		const { thing, draft } = state;
		if (thing?.kind === 'file' && thing.preview) URL.revokeObjectURL(thing.preview);
		change({ draft: thing?.kind === 'words' ? thing.text : draft });
	},
};

/** "PDF, 2.4 MB": the name's ending in capitals, then the size. */
export function describeFile({ name, size }: Pick<File, 'name' | 'size'>) {
	const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
	const amount = size < 1_000_000 ? `${Math.max(1, Math.round(size / 1_000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`;
	return ending ? `${ending}, ${amount}` : amount;
}
