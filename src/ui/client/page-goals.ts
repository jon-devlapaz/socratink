import { appConfig } from '../../config/app.config.ts';
import { goalsConversation, type PageGoals } from '../../config/chat-wire.ts';
import { tutorField } from '../tutor-pick.ts';
import { tray } from './tray.ts';

/** The goals the page in the tray offers, one showing at a time in the empty writing field (DESIGN-SYSTEM.md, "The tray").
 * Each page is read once, when it is laid in. */
type Goals = { pageId: string; reading: boolean; goals: readonly string[]; at: number };

let state: Goals | undefined;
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
	change({ pageId: page.id, reading: true, goals: [], at: 0 });
	// The server refuses a page sent under someone else's session, so a sign-in from another tab is caught there.
	const goals = await fetch(`${appConfig.chatAgentPath}/${encodeURIComponent(goalsConversation(userId))}/goals`, {
		method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ page, ...tutorField() }),
	}).then(async (response) => response.ok ? (await response.json() as PageGoals).goals : []).catch(() => []);
	if (state?.pageId === page.id) change({ pageId: page.id, reading: false, goals, at: 0 });
}

export const pageGoals = {
	read,
	current: () => read()?.goals[read()!.at],
	subscribe(listener: () => void) {
		listeners.add(listener);
		return () => { listeners.delete(listener); };
	},
	/** The next goal, or the one before; past either end it starts again. */
	turn(by: 1 | -1) {
		const now = read();
		if (now && now.goals.length > 1) change({ ...now, at: (now.at + by + now.goals.length) % now.goals.length });
	},
	/** The next goal, and false after the last one. */
	next() {
		const now = read();
		if (!now || now.at + 1 >= now.goals.length) return false;
		pageGoals.turn(1);
		return true;
	},
	/** A page already on its way with a message needs no goal. */
	watch(userId: string) {
		const look = () => {
			const { thing, sendingTo, covered } = tray.read();
			if (!thing) { if (state) change(undefined); }
			else if (state?.pageId !== thing.id && !sendingTo && !covered) void ask(userId);
			else for (const listener of listeners) listener();
		};
		tray.subscribe(look);
		look();
	},
};

/** The goal becomes the learner's own words in the writing field, to change or to send. */
export function takeGoal(goal: string) {
	const input = document.querySelector<HTMLTextAreaElement>('#message');
	if (!input) return;
	input.value = goal;
	input.dispatchEvent(new Event('input', { bubbles: true }));
}
