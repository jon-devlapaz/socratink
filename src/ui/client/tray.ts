import { maxPageNameLength } from '../../config/chat-message.ts';
import { maxGoalLength, maxGoals, type LearnerPage } from '../../config/chat-wire.ts';
import { appConfig } from '../../config/app.config.ts';
import { readBrowserStorage } from './browser-storage.ts';
import { openTrayDraft } from './chat-draft.ts';
import { randomId } from './random-id.ts';
import { firstPart, readFileText, UnreadableFile, type PageText } from './read-page.ts';

/** What lies in Home's tray: one thing the learner brought, with a new `id` each time one is laid in it. It goes to the tutor with their first message, and not before.
 * Until then words stay in this tab, as an unsent draft does, with the goals they were read for. A file lives in this page's memory, so a reload takes it out. */
export type TrayThing = { id: string } & ({ kind: 'file'; file: File } & PageText | { kind: 'words'; text: string; goals?: readonly string[] });

/** `ready`: the page knows whose tray this is. `covered`: it is asking again (tray-owner.ts), so nothing in it shows. `unkept`: the browser refused to store these words, so a reload would
 * lose them. `reading`: the name of the file being read. `asking`: a check
 * of whose tray this is has begun, so nothing in it is sent. `sendingTo`: the conversation it was sent to, until the server is known to have it. */
type TrayState = { thing?: TrayThing; draft: string; reading?: string; asking?: boolean; sendingTo?: string; ready?: boolean; covered?: 'checking' | 'failed'; unkept?: boolean };

/** One copy for the tab, with its owner's id on it: it is never shown to anyone else, and goes once someone else is here. */
type Kept = { owner: string; id?: string; words?: string; goals?: readonly string[]; draft: string; sendingTo?: string };

let state: TrayState = { draft: '' };
const listeners = new Set<() => void>();

/** Counts the files read, so a file taken out while it was being read never lands. */
let reads = 0;

let keep: ((next: TrayState) => boolean) | undefined;

function change(next: TrayState) {
	state = { ...next, unkept: !(keep?.(next) ?? true) };
	for (const listener of listeners) listener();
}

/** A kept goal can be sent as the learner's message, so one that is not a goal takes them all away; the words stay. */
const goalsIn = (kept: unknown) => Array.isArray(kept) && kept.length <= maxGoals && kept.every((goal) => typeof goal === 'string' && goal.trim() && goal.length <= maxGoalLength) ? kept as string[] : undefined;

function keptFor(ids: readonly string[], stored: string | undefined): TrayState {
	try {
		const { owner, id = randomId(), words, goals, draft, sendingTo } = JSON.parse(stored ?? '') as Kept;
		if (!ids.includes(owner)) return { draft: '' };
		// Sent to another conversation, and never known to have arrived: they go back to their field, not beside a new message.
		if (words && sendingTo && sendingTo !== readBrowserStorage(appConfig.chatConversationStorageKey).value) return { draft: words };
		return { sendingTo, ...(words ? { thing: { id, kind: 'words', text: words, goals: goalsIn(goals) } } : {}), draft };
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
		keep = ({ thing, draft, sendingTo }) => {
			const words = thing?.kind === 'words' ? thing.text : undefined;
			const goals = thing?.kind === 'words' ? thing.goals : undefined;
			const copy = (goals?: readonly string[]) => save(words || draft ? JSON.stringify({ owner, id: thing?.id, words, goals, draft, sendingTo } satisfies Kept) : '');
			// Where there is no room for both, the goals go and the learner's words stay.
			const kept = copy(goals) || (goals !== undefined && copy());
			// An older copy must not come back in place of the words that did not fit.
			if (!kept) save('');
			return kept;
		};
		change({ ...keptFor([owner, ...aliases], restored), ready: true });
	},
	cover(covered: TrayState['covered']) {
		const asking = covered === 'checking';
		if (state.covered !== covered || state.asking !== asking) change({ ...state, covered, asking });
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
			if (mine === reads) change({ ...state, reading: undefined, thing: { id: randomId(), kind: 'file', file, ...read } });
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
		if (state.draft.trim()) change({ ...state, thing: { id: randomId(), kind: 'words', text: state.draft }, draft: '' });
	},
	/** The goals pasted words were read for stay with them, so a reload brings both back. */
	keepGoals(id: string, goals: readonly string[]) {
		const { thing } = state;
		if (thing?.kind === 'words' && thing.id === id) change({ ...state, thing: { ...thing, goals } });
	},
	/** Words taken out go back to the field they were written in: the learner's own words are never thrown away. */
	takeOut() {
		const { thing, draft } = state;
		reads += 1;
		change({ ...state, thing: undefined, reading: undefined, sendingTo: undefined, draft: thing?.kind === 'words' ? thing.text : draft });
	},
	/** What goes with the first message. */
	page(): LearnerPage | undefined {
		const { thing } = state;
		return thing && { id: thing.id, name: nameOf(thing).slice(0, maxPageNameLength), text: partOf(thing).text };
	},
	/** Send waits: a file is still being read, or the tray is covered while the page asks whose it is. */
	waits: () => Boolean(state.reading || (state.thing && state.covered)),
	/** What is in it must not be sent yet. A check that has only just begun shows nothing, but it holds the page back. */
	holds: () => tray.waits() || Boolean(state.thing && state.asking),
	ask() { change({ ...state, asking: true }); },
	/** It is on its way with a message. Until the server is known to have it, the next try in that conversation carries it too. */
	sending(conversationId: string) { change({ ...state, sendingTo: conversationId }); },
	sendingTo: (conversationId: string) => Boolean(state.thing) && state.sendingTo === conversationId,
	/** What a chat's history says of a page sent there: ours is in it, or the chat began without it, so it can't go there now. */
	settle(conversationId: string, pageIds: readonly (string | undefined)[], begun: boolean) {
		if (!tray.sendingTo(conversationId)) return;
		if (pageIds.includes(state.thing?.id)) tray.sent();
		else if (begun) tray.takeOut();
	},
	/** The server has it, in the learner's conversation. Pasted words it had no room for stay in their field. */
	sent() {
		const { thing, draft } = state;
		if (thing) change({ ...state, thing: undefined, sendingTo: undefined, draft: thing.kind === 'words' ? thing.text.slice(partOf(thing).text.length) : draft });
	},
};

export const nameOf = (thing: TrayThing) => thing.kind === 'file' ? thing.file.name : 'Pasted words';

/** A name without its ending, as a folder's tab says it. */
export const titled = (name: string) => name.replace(/(?<=.)\.(pdf|txt|md)$/i, '');

/** The part of it the tutor gets. */
export const partOf = (thing: TrayThing): PageText => thing.kind === 'file' ? thing : firstPart(thing.text);

/** The tutor gets less of it than the learner may think: the tray says so. */
export const isPartial = (thing: TrayThing) => partOf(thing).cut || Boolean(partOf(thing).pages?.blank);

/** Home, not a map's own screens (discovery.tsx sets these). Only there does the tray go with a message. */
export const onHome = () => document.body.matches('.conversation-empty.discovery-on:not(.discovery-deep)');

/** "PDF, 2.4 MB": the name's ending in capitals, then the size. */
export function describeFile({ name, size }: Pick<File, 'name' | 'size'>) {
	const ending = /\.([a-z0-9]{1,5})$/i.exec(name)?.[1]?.toUpperCase();
	const amount = size < 1_000_000 ? `${Math.max(1, Math.round(size / 1_000))} KB` : `${(size / 1_000_000).toFixed(1)} MB`;
	return ending ? `${ending}, ${amount}` : amount;
}
