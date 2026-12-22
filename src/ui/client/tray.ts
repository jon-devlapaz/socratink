import { maxPageNameLength } from '../../config/chat-message.ts';
import type { LearnerPage } from '../../config/chat-wire.ts';
import { openTrayDraft } from './chat-draft.ts';
import { firstPart, readFileText, UnreadableFile, type PageText } from './read-page.ts';

/** What lies in Home's tray: one thing the learner brought. It goes to the tutor with their first message, and not before.
 * Until then words stay in this tab, as an unsent draft does. A file lives in this page's memory, so a reload takes it out. */
export type TrayThing = { kind: 'file'; file: File } & PageText | { kind: 'words'; text: string };

/** `ready`: the page knows whose tray this is. `covered`: it is asking again (tray-owner.ts), so nothing in it shows. `unkept`: the browser refused to store these words, so a reload would
 * lose them. `reading`: the name of the file being read. */
type TrayState = { thing?: TrayThing; draft: string; reading?: string; ready?: boolean; covered?: 'checking' | 'failed'; unkept?: boolean };

/** One copy for the tab, with its owner's id on it: it is never shown to anyone else, and goes once someone else is here. */
type Kept = { owner: string; words?: string; draft: string };

let state: TrayState = { draft: '' };
const listeners = new Set<() => void>();

/** Counts the files read, so a file taken out while it was being read never lands. */
let reads = 0;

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
	/** Reads the file and lays it in the tray, from page `from` when a PDF is too long for the tutor. Resolves to what went
	 * wrong, in words for the learner; what lay there before then stays. */
	async putFile(file: File, from?: number): Promise<string | undefined> {
		const mine = ++reads;
		change({ ...state, reading: file.name });
		try {
			const read = await readFileText(file, from);
			if (mine === reads) change({ ...state, reading: undefined, thing: { kind: 'file', file, ...read } });
		} catch (error) {
			if (mine !== reads) return;
			change({ ...state, reading: undefined });
			return error instanceof UnreadableFile ? error.message : 'That file wouldn’t open. Paste the words instead.';
		}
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
		reads += 1;
		change({ ...state, thing: undefined, reading: undefined, draft: thing?.kind === 'words' ? thing.text : draft });
	},
	/** What goes with the first message. */
	page(): LearnerPage | undefined {
		const { thing } = state;
		return thing && { name: nameOf(thing).slice(0, maxPageNameLength), text: partOf(thing).text };
	},
	/** A message sent now would leave without the page: a file is still being read, or the page is asking whose tray this is. */
	holds: () => Boolean(state.reading || (state.thing && state.covered)),
	/** The server has it, in the learner's conversation. */
	sent() { if (state.thing) change({ ...state, thing: undefined }); },
};

export const nameOf = (thing: TrayThing) => thing.kind === 'file' ? thing.file.name : 'Your words';

/** The part of it the tutor gets. */
export const partOf = (thing: TrayThing): PageText => thing.kind === 'file' ? thing : firstPart(thing.text);

/** Home, not a map's own screens (discovery.tsx sets these). Only there does the tray go with a message. */
export const onHome = () => document.body.matches('.conversation-empty.discovery-on:not(.discovery-deep)');

/** "PDF, 2.4 MB": the name's ending in capitals, then the size. */
export function describeFile({ name, size }: Pick<File, 'name' | 'size'>) {
	const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
	const amount = size < 1_000_000 ? `${Math.max(1, Math.round(size / 1_000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`;
	return ending ? `${ending}, ${amount}` : amount;
}
