import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { TegakiEngine as Engine } from 'tegaki/core';
import { pageGoals } from './client/page-goals.ts';
import { tray } from './client/tray.ts';

type Pen = { TegakiEngine: typeof Engine; font: (typeof import('tegaki/fonts/caveat'))['default'] };
let pen: Promise<Pen | undefined> | undefined;

/** Tegaki and its letters, fetched once a page is in the tray, so they stay out of the first page load. */
const loadPen = () => pen ??= Promise.all([import('tegaki/core'), import('tegaki/fonts/caveat')]).then(async ([{ TegakiEngine }, { default: font }]) => {
	await TegakiEngine.preload(font);
	return { TegakiEngine, font };
}).catch(() => pen = undefined);

/** How long a goal is in the writing, in seconds: the first one lands, the rest keep up with a learner turning through them. */
const firstTime = 2;
const turnedTime = 1;
/** A goal that is ready waits this long for the pen, then comes in type. */
const patience = 600;

/** The pen knows plain quote marks and dashes only. The field keeps the goal's own. */
const penned = (goal: string) => goal.replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The goal showing in the empty writing field, written by hand over it as it comes up (tray.css). The field keeps the same
 * words as its unseen placeholder, so its size, Send and screen readers don't depend on the pen. A goal with a letter the pen
 * has not learned, or one the pen comes too late for, soaks in as type. */
export function HandGoal() {
	const place = useRef<HTMLDivElement>(null);
	const goal = useSyncExternalStore(pageGoals.subscribe, pageGoals.current);
	const hasPage = useSyncExternalStore(tray.subscribe, () => Boolean(tray.read().thing));
	useEffect(() => { if (hasPage) void loadPen(); }, [hasPage]);
	// Before the paint, so the goal never shows in type first.
	useLayoutEffect(() => {
		const box = place.current;
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!box || !input || !goal) return;
		const turned = pageGoals.read()?.turned;
		let engine: Engine | undefined;
		let ink: Animation | undefined;
		let settled = false;
		const dry = () => ink?.cancel();
		const type = () => {
			settled = true;
			delete box.dataset.pen;
			if (input.value) return;
			ink = input.animate(reducedMotion() ? { opacity: [0, 1] } : { opacity: [0, 1], filter: ['blur(3px)', 'blur(0)'] },
				{ duration: turned ? 160 : 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
		};
		box.dataset.pen = '';
		const late = setTimeout(type, patience);
		void loadPen().then((ready) => {
			if (settled) return;
			clearTimeout(late);
			if (!ready || [...penned(goal)].some((letter) => letter !== ' ' && !/[À-ž]/.test(letter) && !(letter in ready.font.glyphData))) return type();
			settled = true;
			// The pen sets its own type on the element it is given, so it gets one of its own.
			const line = box.appendChild(document.createElement('span'));
			const time = { mode: 'uncontrolled', playing: false } as const;
			engine = new ready.TegakiEngine(line, { text: penned(goal), font: ready.font, pressure: 0.6, seed: 7, reducedMotion: 'user', time });
			engine.update({ time: { ...time, playing: true, speed: engine.duration / (turned ? turnedTime : firstTime) } });
		});
		input.addEventListener('input', dry);
		return () => {
			settled = true;
			clearTimeout(late);
			dry();
			input.removeEventListener('input', dry);
			engine?.destroy();
			box.replaceChildren();
			delete box.dataset.pen;
		};
	}, [goal]);
	return <div className="hand-goal" ref={place} aria-hidden="true" />;
}
