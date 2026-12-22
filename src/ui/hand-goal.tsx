import { useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { TegakiEngine as Engine } from 'tegaki/core';
import { pageGoals } from './client/page-goals.ts';
import { tray } from './client/tray.ts';
import { allWritten } from './hand-note.tsx';

type Pen = { TegakiEngine: typeof Engine; font: (typeof import('tegaki/fonts/caveat'))['default'] };
let pen: Pen | undefined;
let coming: Promise<void> | undefined;

/** Tegaki and its letters, fetched as a page goes in the tray: well before its goals are
 * read, and never with the first page load. */
const fetchPen = () => coming ??= Promise.all([import('tegaki/core'), import('tegaki/fonts/caveat')]).then(async ([{ TegakiEngine }, { default: font }]) => {
	await TegakiEngine.preload(font);
	pen = { TegakiEngine, font };
}).catch(() => { coming = undefined; });

/** How long a goal is in the writing, in seconds: the first one lands, the rest keep up with a learner turning through them. */
const firstTime = 2;
const turnedTime = 1;

/** The pen knows plain quote marks and dashes only. The field keeps the goal's own. */
const penned = (goal: string) => goal.replace(/[‘’]/g, '\'').replace(/[“”]/g, '"').replace(/[–—]/g, '-').replace(/…/g, '...');

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The goal showing in the empty writing field, written by hand over it as it comes up (tray.css). The field keeps the same
 * words as its unseen placeholder, so its size, Send and screen readers don't depend on the pen. A goal with a letter the pen
 * has not learned, or one that is ready before the pen is, soaks in as type: Send can take a goal at once, so it is never
 * out of sight. */
export function HandGoal() {
	const place = useRef<HTMLDivElement>(null);
	const goal = useSyncExternalStore(pageGoals.subscribe, pageGoals.current);
	const hasPage = useSyncExternalStore(tray.subscribe, () => Boolean(tray.read().thing || tray.read().reading));
	useEffect(() => { if (hasPage) void fetchPen(); }, [hasPage]);
	// Before the paint, so the goal never shows in type first.
	useLayoutEffect(() => {
		const box = place.current;
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!box || !input || !goal) return;
		const turned = pageGoals.read()?.turned;
		const words = penned(goal);
		if (pen && [...words].every((letter) => letter === ' ' || /[À-ž]/.test(letter) || letter in pen!.font.glyphData)) {
			// The pen sets its own type on the element it is given, so it gets one of its own.
			const line = box.appendChild(document.createElement('span'));
			const time = { mode: 'uncontrolled', playing: false } as const;
			let engine: Engine | undefined;
			engine = new pen.TegakiEngine(line, {
				text: words, font: pen.font, pressure: 0.6, seed: 7, reducedMotion: 'user', time,
				// One shape for each letter, in its place and in its width: hand.css says the same for the field.
				shaper: false,
				// With Reduce Motion it is done before it is made.
				onComplete: () => engine?.update({ time: allWritten }),
			});
			engine.update({ time: { ...time, playing: true, speed: engine.duration / (turned ? turnedTime : firstTime) } });
			box.dataset.pen = '';
			return () => {
				engine?.destroy();
				box.replaceChildren();
				delete box.dataset.pen;
			};
		}
		if (input.value) return;
		const ink = input.animate(reducedMotion() ? { opacity: [0, 1] } : { opacity: [0, 1], filter: ['blur(3px)', 'blur(0)'] },
			{ duration: turned ? 160 : 300, easing: 'cubic-bezier(0.23, 1, 0.32, 1)' });
		const dry = () => ink.cancel();
		input.addEventListener('input', dry, { once: true });
		return () => { dry(); input.removeEventListener('input', dry); };
	}, [goal]);
	return <div className="hand-goal" ref={place} aria-hidden="true" />;
}
