/** A room's back as a sheet of paper lifted off its stone (paper map card, Jon 2026-12-18: "its amazing. its what i
 * wanted."). The sheet grows from the stone the learner tapped, follows a finger dragged down, and settles back onto
 * the stone when let go far or fast enough, or onto the card when not. A spring keeps place and speed, so a tap or drag
 * mid-flight carries on from where the sheet is and never jumps. With Reduce Motion the sheet is shown and put away at
 * once. Values from the Taste prototype (Freehand run-2b). */
import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';

type Spring = { readonly x: number; to: (target: number, speed?: number) => void; set: (x: number) => void; stop: () => void };

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** A damped spring on 0..1 (stiffness 325, damping 31), drawn each frame; done runs once it rests. */
function spring(draw: (x: number) => void, done: (x: number) => void): Spring {
	let x = 0;
	let v = 0;
	let target = 0;
	let frame = 0;
	let time = 0;
	const tick = (now: number) => {
		let dt = Math.min(0.04, (now - time) / 1000);
		time = now;
		while (dt > 0) {
			const h = Math.min(dt, 0.006);
			v += ((target - x) * 325 - v * 31) * h;
			x += v * h;
			dt -= h;
		}
		if (reduced() || (Math.abs(target - x) < 0.0006 && Math.abs(v) < 0.018)) {
			x = target;
			v = 0;
			frame = 0;
			draw(x);
			done(x);
		} else {
			draw(x);
			frame = requestAnimationFrame(tick);
		}
	};
	return {
		get x() { return x; },
		stop() { cancelAnimationFrame(frame); frame = 0; },
		set(next) { x = Math.min(1, Math.max(0, next)); v = 0; draw(x); },
		to(next, speed = v) {
			cancelAnimationFrame(frame);
			target = next;
			v = speed;
			time = performance.now();
			frame = requestAnimationFrame(tick);
		},
	};
}

/** Lifts `sheet` off `stone` when it mounts, and returns `put`, which settles it back onto the stone and then calls
 * `away`. A drag down on the sheet does the same past a third of the way or on a quick flick. */
export function usePaperSheet(sheet: RefObject<HTMLElement | null>, stone: () => Element | null | undefined, away: () => void) {
	const motion = useRef<{ lift: Spring; pull: Spring }>(undefined);
	const leaving = useRef(false);
	const awayRef = useRef(away);
	awayRef.current = away;
	useLayoutEffect(() => {
		const element = sheet.current;
		if (!element) return;
		const from = stone()?.getBoundingClientRect();
		const box = element.getBoundingClientRect();
		// Where the stone sits from the sheet's middle, and how far a full drag reaches.
		const dx = from ? from.left + from.width / 2 - (box.left + box.width / 2) : 0;
		const dy = from ? from.top + from.height / 2 - (box.top + box.height / 2) : 0;
		const reach = Math.min(300, box.height * 0.86);
		let pulled = 0;
		const draw = (p: number) => {
			const q = 1 - p;
			element.style.opacity = String(Math.min(1, Math.max(0, p * 4)));
			// At rest on the card the sheet carries no transform, so it lies flat and crisp.
			if (p >= 1 && pulled <= 0) { element.style.transform = ''; return; }
			element.style.transform = `perspective(850px) translate3d(${dx * q}px, ${dy * q + pulled * reach}px, 0) rotateX(${q * (dy > 0 ? 42 : -42) - pulled * 12}deg) rotateZ(${dx * q * 0.045 + pulled * 3}deg) scale(${0.09 + 0.91 * p - 0.08 * pulled}, ${0.1 + 0.9 * p * p - 0.1 * pulled})`;
		};
		const lift = spring(draw, (p) => { if (p === 0 && leaving.current) awayRef.current(); });
		const pull = spring((p) => { pulled = p; draw(lift.x); }, () => undefined);
		motion.current = { lift, pull };
		if (reduced()) lift.set(1);
		else { lift.set(0); lift.to(1); }
		// A drag waits for a clear downward intent before it takes the pointer, so taps and scrolls inside stay theirs.
		let hold: { id: number; y: number; x: number; prev: number; when: number; v: number; active: boolean; base: number } | undefined;
		const down = (event: PointerEvent) => {
			if (!event.isPrimary || event.button !== 0 || leaving.current) return;
			hold = { id: event.pointerId, x: event.clientX, y: event.clientY, prev: 0, when: event.timeStamp, v: 0, active: false, base: pull.x };
		};
		const move = (event: PointerEvent) => {
			if (!hold || hold.id !== event.pointerId) return;
			const y = event.clientY - hold.y;
			if (!hold.active) {
				// Only downward, and more down than across.
				if (y < 6 || Math.abs(y) < Math.abs(event.clientX - hold.x)) return;
				hold.active = true;
				element.setPointerCapture(event.pointerId);
				pull.stop();
			}
			const dt = event.timeStamp - hold.when;
			if (dt > 0) { hold.v = hold.v * 0.4 + (0.6 * (y - hold.prev) / reach) * (1000 / dt); hold.prev = y; hold.when = event.timeStamp; }
			pull.set(hold.base + y / reach);
		};
		const up = (event: PointerEvent) => {
			if (!hold || hold.id !== event.pointerId) return;
			const { active, v, when } = hold;
			hold = undefined;
			if (!active) return;
			const speed = event.timeStamp - when > 80 ? 0 : Math.max(-3, Math.min(v, 3));
			if (pull.x + 0.09 * speed > 0.4) { leaving.current = true; element.dataset.leaving = ''; pull.to(0, 0); lift.to(0, 0); }
			else pull.to(0, 0);
		};
		element.addEventListener('pointerdown', down);
		element.addEventListener('pointermove', move);
		element.addEventListener('pointerup', up);
		element.addEventListener('pointercancel', up);
		return () => {
			lift.stop();
			pull.stop();
			element.removeEventListener('pointerdown', down);
			element.removeEventListener('pointermove', move);
			element.removeEventListener('pointerup', up);
			element.removeEventListener('pointercancel', up);
		};
		// Lifts once per sheet: the stone is read as the sheet mounts.
	}, [sheet]);
	return useCallback(() => {
		const current = motion.current;
		if (!current || reduced()) { awayRef.current(); return; }
		if (leaving.current) return;
		leaving.current = true;
		// A second Escape while the sheet settles closes the page (skill-map.tsx).
		if (sheet.current) sheet.current.dataset.leaving = '';
		current.pull.to(0, 0);
		current.lift.to(0);
	}, [sheet]);
}
