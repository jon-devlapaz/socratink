import { openTrayDraft } from './chat-draft.ts';

/** What lies in Home's tray: one thing the learner brought. Nothing is sent. Words stay in this tab, as an unsent
 * draft does. A file lives in this page's memory, so the reload that leaves a conversation takes it out. */
export type TrayThing = { kind: 'file'; file: File; preview?: string } | { kind: 'words'; text: string };

/** `unkept`: the browser refused to store these words, so a reload would lose them. */
type TrayState = { thing?: TrayThing; draft: string; unkept?: boolean };

let state: TrayState = { draft: '' };
const listeners = new Set<() => void>();

let save: ((text: string) => boolean) | undefined;

function change(next: TrayState) {
	const words = next.thing?.kind === 'words' ? next.thing.text : undefined;
	const kept = save?.(words || next.draft ? JSON.stringify({ words, draft: next.draft }) : '') ?? true;
	// An older copy must not come back in place of the words that did not fit.
	if (!kept) save?.('');
	state = { ...next, unkept: !kept };
	for (const listener of listeners) listener();
}

const together = (...texts: string[]) => texts.filter(Boolean).join('\n\n');

/** The tray as it was kept. It holds one thing, so words from a second copy wait in the writing field. */
function trayFrom(copies: string[]): TrayState {
	return copies.reduce<TrayState>((kept, copy) => {
		try {
			const { words = '', draft = '' } = JSON.parse(copy) as { words?: string; draft?: string };
			if (kept.thing || !words) return { ...kept, draft: together(kept.draft, words, draft) };
			return { thing: { kind: 'words', text: words }, draft: together(kept.draft, draft) };
		} catch {
			return kept;
		}
	}, { draft: '' });
}

export const tray = {
	read: () => state,
	/** The tray belongs to one learner. What they put in before the session answered stays. */
	openFor(userId: string, aliases: readonly string[]) {
		const kept = openTrayDraft(userId, aliases);
		save = kept.save;
		const before = trayFrom(kept.restored);
		if (!state.thing) change({ ...before, draft: together(state.draft, before.draft) });
		else change({ ...state, draft: together(state.draft, before.thing?.kind === 'words' ? before.thing.text : '', before.draft) });
		if (!state.unkept) kept.forgetGuest();
	},
	/** Someone else is here now: nothing stays on the page. What was kept stays under the last learner's id. */
	leave() {
		save = undefined;
		change({ draft: '' });
	},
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
		// Kept exactly as pasted: in code and verse the spaces mean something.
		if (state.draft.trim()) change({ thing: { kind: 'words', text: state.draft }, draft: '' });
	},
	/** Words taken out go back to the field they were written in: the learner's own words are never thrown away. */
	takeOut() {
		const { thing, draft } = state;
		if (thing?.kind === 'file' && thing.preview) URL.revokeObjectURL(thing.preview);
		change({ draft: thing?.kind === 'words' ? together(thing.text, draft) : draft });
	},
};

/** "PDF, 2.4 MB": the name's ending in capitals, then the size. */
export function describeFile({ name, size }: Pick<File, 'name' | 'size'>) {
	const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
	const amount = size < 1_000_000 ? `${Math.max(1, Math.round(size / 1_000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`;
	return ending ? `${ending}, ${amount}` : amount;
}
