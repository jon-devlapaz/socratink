import { useEffect, useRef } from 'react';

/**
 * Browser and phone Back step back inside Socratink (phone audit PR 1, 2026-12-12). The app never changed
 * history, so Back with a sheet open, or on a discovery screen past the cards, left Socratink at once.
 * Each open step now adds one history entry. Back on an entry closes the step it stands for, and closing a
 * step in the app takes its entry away again, so the history holds exactly the open steps.
 */
type Owner = { back: () => void; count: number };

const levelKey = 'socratinkBackLevel';
/** One owner for each history entry above the base entry, oldest first. */
const stack: Owner[] = [];
/** Popstate events that come from history moves of this module, not from the learner. */
let ignore = 0;
/** Runs once the history is back on the base entry (unwindBackSteps). */
let afterUnwind: (() => void) | undefined;
let listening = false;

const levelOf = (state: unknown) => {
	const level = (state as Record<string, unknown> | null)?.[levelKey];
	return typeof level === 'number' ? level : 0;
};

function listen() {
	if (listening) return;
	listening = true;
	// After a reload the entries of steps that were open are stale. The entry the page loaded on is the base,
	// and Back from it skips the stale entries below.
	if (levelOf(window.history.state)) window.history.replaceState({ ...window.history.state, [levelKey]: 0 }, '');
	window.addEventListener('popstate', (event) => {
		if (ignore > 0) { ignore -= 1; return; }
		if (afterUnwind) {
			const run = afterUnwind;
			afterUnwind = undefined;
			run();
			return;
		}
		const level = levelOf(event.state);
		if (level > stack.length) { window.history.go(stack.length - level); return; }
		while (stack.length > level) {
			const owner = stack.pop()!;
			owner.count -= 1;
			owner.back();
		}
	});
}

function sync(owner: Owner, depth: number) {
	listen();
	while (owner.count < depth) {
		stack.push(owner);
		owner.count += 1;
		window.history.pushState({ ...window.history.state, [levelKey]: stack.length }, '');
	}
	if (owner.count <= depth) return;
	const extra = owner.count - depth;
	owner.count = depth;
	if (stack.slice(-extra).every((each) => each === owner)) {
		stack.splice(-extra);
		ignore += 1;
		window.history.go(-extra);
		return;
	}
	// Another step opened on top: the entries stay, and Back on one of them moves straight on.
	for (let index = stack.length - 1, left = extra; index >= 0 && left > 0; index -= 1) {
		if (stack[index] !== owner) continue;
		stack[index] = { back: () => window.history.back(), count: 0 };
		left -= 1;
	}
}

/** Keeps `depth` history entries while a part of the page has that many steps open. Back on one calls `back`,
 * which closes one step. */
export function useBackSteps(depth: number, back: () => void) {
	const owner = useRef<Owner>({ back, count: 0 });
	useEffect(() => { owner.current.back = back; });
	useEffect(() => { sync(owner.current, depth); }, [depth]);
	useEffect(() => () => sync(owner.current, 0), []);
}

/** Takes the history back to the base entry, then runs `next`. A reload with step entries left on top would
 * leave Back with nothing to close. */
export function unwindBackSteps(next: () => void) {
	if (!stack.length) { next(); return; }
	for (const owner of stack) owner.count = 0;
	const steps = stack.splice(0).length;
	afterUnwind = next;
	window.history.go(-steps);
}
