import { appConfig } from '../../config/app.config.ts';
import { goalsConversation, maxGoalLineLength, type PageGoals } from '../../config/chat-wire.ts';
import { tutorField } from '../tutor-pick.ts';
import { tray } from './tray.ts';

/** The goals the page in the tray offers, one showing at a time in the empty writing field (DESIGN-SYSTEM.md, "The tray").
 * Each page is read once, when it is laid in. Words that come back after a reload bring their goals with them, and are not read again. */
type Goals = { pageId: string; state: 'reading' | 'read' | 'failed'; goals: readonly string[]; lines?: readonly string[]; at: number; turned?: boolean; still?: boolean };

let state: Goals | undefined;
let reading: AbortController | undefined;
const listeners = new Set<() => void>();

function change(next: Goals | undefined) {
	state = next;
	for (const listener of listeners) listener();
}

/** Nothing of a covered page shows, and its goals say what is in it. */
const read = () => !tray.read().covered && state?.pageId === tray.read().thing?.id ? state : undefined;

async function ask(userId: string) {
	const page = tray.page();
	if (!page) return;
	change({ pageId: page.id, state: 'reading', goals: [], at: 0 });
	reading?.abort();
	const mine = reading = new AbortController();
	// The server refuses a page sent under someone else's session, so a sign-in from another tab is caught there.
	const found = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(goalsConversation(userId))}/goals`, {
		method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page, ...tutorField() }), signal: mine.signal,
	}).then(async (response) => response.ok ? await response.json() as PageGoals : undefined).catch(() => undefined);
	if (state?.pageId !== page.id) return;
	const goals = found?.goals;
	const lines = Array.isArray(found?.lines) && found.lines.length === goals?.length ? found.lines : undefined;
	change({ pageId: page.id, state: goals ? 'read' : 'failed', goals: goals ?? [], lines, at: 0 });
	if (goals?.length) tray.keepGoals(page.id, goals);
}

export const pageGoals = {
	read,
	current: () => read()?.goals[read()!.at],
	/** The page line this exact goal rests on, for the message that sends it with that page. Kept for this page load only. */
	lineFor(pageId: string, goal: string) {
		const line: unknown = state?.pageId === pageId ? state.lines?.[state.goals.indexOf(goal)] : undefined;
		// A line the server would refuse must never cost the learner their Send.
		return typeof line === 'string' && line && line.length <= maxGoalLineLength ? line : undefined;
	},
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => { listeners.delete(listener); };
	},
	/** The next goal, or the one before; past either end it starts again. `still`: by a key, so it changes at once. */
	turn(by: 1 | -1, still = false) {
		const now = read();
		if (now && now.goals.length > 1) change({ ...now, at: (now.at + by + now.goals.length) % now.goals.length, turned: true, still });
	},
	/** The next goal, and false after the last one. */
	next() {
		const now = read();
		if (!now || now.at + 1 >= now.goals.length) return false;
		pageGoals.turn(1, true);
		return true;
	},
	/** Reads each page laid in from now on, once the page knows it is still the same learner's. */
	watch(userId: string) {
		const back = tray.read().thing;
		const restored = back?.id;
		if (back?.kind === 'words' && back.goals) change({ pageId: back.id, state: 'read', goals: back.goals, at: 0 });
		const look = () => {
			const { thing, covered, asking } = tray.read();
			if (!thing) { if (state) { reading?.abort(); change(undefined); } }
			else if (state?.pageId !== thing.id && thing.id !== restored && !covered && !asking) void ask(userId);
			else for (const listener of listeners) listener();
		};
		tray.subscribe(look);
	},
};

/** The goal becomes the learner's own words in the writing field, to change or to send. */
export function takeGoal(goal: string) {
	const input = document.querySelector<HTMLTextAreaElement>('#message');
	if (!input) return;
	input.value = goal;
	input.dispatchEvent(new Event('input', { bubbles: true }));
}
