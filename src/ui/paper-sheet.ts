/** A room's back as a sheet of paper lifted off its stone (paper map card, Jon 2026-12-18: "its amazing. its what i
 * wanted."). The sheet grows from the stone the learner tapped, follows a finger dragged down, and settles back onto
 * the stone when let go far or fast enough, or onto the card when not. A spring keeps place and speed, so a tap or drag
 * mid-flight carries on from where the sheet is and never jumps. A second finger or a cancelled touch puts the sheet back
 * to rest, never away. With Reduce Motion the sheet never moves under the finger: it is shown and put away at once, and a
 * drag down past the same point puts it away at once. Values from the Taste prototype (Freehand run-2b). */
import { useCallback, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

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
		// A drag waits for a clear downward intent before it takes the sheet, so taps and scrolls inside stay theirs. As an
		// iOS sheet, it takes a drag from anywhere on the sheet while the page is scrolled to its top; further down, a
		// drag scrolls the page. Touch goes through touch events, so a pull can stop the page's own scroll.
		const scroller = element.closest('#skill-map-dialog') ?? document.scrollingElement;
		let hold: { y: number; x: number; prev: number; when: number; v: number; active: boolean; base: number; at: number; id?: number } | undefined;
		const begin = (x: number, y: number, when: number, id?: number) => {
			hold = leaving.current ? undefined : { id, x, y, prev: 0, when, v: 0, active: false, base: pull.x, at: pull.x };
		};
		/** True while the drag is the sheet's. */
		const track = (x: number, y: number, when: number): boolean => {
			if (!hold) return false;
			const down = y - hold.y;
			if (!hold.active) {
				if (Math.abs(down) < 6 && Math.abs(x - hold.x) < 6) return false;
				// Only downward, more down than across, and only with the page at its top.
				if (down < 6 || Math.abs(down) < Math.abs(x - hold.x) || (scroller?.scrollTop ?? 0) > 0) { hold = undefined; return false; }
				hold.active = true;
				pull.stop();
				// The drag is the sheet's, so it selects no text: a later drag from selected text would drag the text.
				element.style.userSelect = 'none';
				getSelection()?.removeAllRanges();
			}
			const dt = when - hold.when;
			if (dt > 0) { hold.v = hold.v * 0.4 + (0.6 * (down - hold.prev) / reach) * (1000 / dt); hold.prev = down; hold.when = when; }
			hold.at = Math.min(1, Math.max(0, hold.base + down / reach));
			// Reduce Motion: the drag is measured, and the sheet stays still.
			if (!reduced()) pull.set(hold.at);
			return true;
		};
		/** Ends the drag; `cancel` (a second finger, a cancelled touch) always puts the sheet back to rest. */
		const finish = (when: number, cancel = false) => {
			const current = hold;
			hold = undefined;
			if (!current?.active) return;
			element.style.userSelect = '';
			const speed = cancel || when - current.when > 80 ? 0 : Math.max(-3, Math.min(current.v, 3));
			if (cancel || current.at + 0.09 * speed <= 0.4) { pull.to(0, 0); return; }
			leaving.current = true;
			element.dataset.leaving = '';
			if (reduced()) { awayRef.current(); return; }
			pull.to(0, 0);
			lift.to(0, 0);
		};
		const down = (event: PointerEvent) => {
			if (event.pointerType !== 'touch' && event.isPrimary && event.button === 0) begin(event.clientX, event.clientY, event.timeStamp, event.pointerId);
		};
		const move = (event: PointerEvent) => {
			if (event.pointerType === 'touch' || hold?.id !== event.pointerId) return;
			const was = hold.active;
			if (track(event.clientX, event.clientY, event.timeStamp) && !was) element.setPointerCapture(event.pointerId);
		};
		const up = (event: PointerEvent) => { if (event.pointerType !== 'touch' && hold?.id === event.pointerId) finish(event.timeStamp, event.type === 'pointercancel'); };
		const touchDown = (event: TouchEvent) => {
			const touch = event.touches.length === 1 ? event.touches[0] : undefined;
			if (touch) begin(touch.clientX, touch.clientY, event.timeStamp);
			else finish(event.timeStamp, true);
		};
		const touchMove = (event: TouchEvent) => {
			const touch = event.touches[0];
			if (touch && track(touch.clientX, touch.clientY, event.timeStamp) && event.cancelable) event.preventDefault();
		};
		const touchUp = (event: TouchEvent) => finish(event.timeStamp, event.type === 'touchcancel');
		// A second finger anywhere on the page, not only on the sheet, ends the drag.
		const anyTouch = (event: TouchEvent) => { if (event.touches.length > 1) finish(event.timeStamp, true); };
		addEventListener('touchstart', anyTouch, { capture: true, passive: true });
		const listeners: [string, EventListener, AddEventListenerOptions?][] = [['pointerdown', down as EventListener], ['pointermove', move as EventListener],
			['pointerup', up as EventListener], ['pointercancel', up as EventListener], ['touchstart', touchDown as EventListener, { passive: true }],
			['touchmove', touchMove as EventListener, { passive: false }], ['touchend', touchUp as EventListener], ['touchcancel', touchUp as EventListener]];
		for (const [type, listener, options] of listeners) element.addEventListener(type, listener, options);
		return () => {
			lift.stop();
			pull.stop();
			for (const [type, listener] of listeners) element.removeEventListener(type, listener);
			removeEventListener('touchstart', anyTouch, { capture: true });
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

/** The map card turned by a finger (paper map card, 2026-12-18): a sideways drag turns it about its upright middle, the
 * face changes at the half turn, and on release the same spring carries it on or back from where it is, at the
 * finger's speed. A drag that catches a settling turn goes on from there. With Reduce Motion nothing follows the finger:
 * a swipe past 48px turns the card at once (`swipe`). `flip` changes the face without the button's swing; the caller
 * calls `reapply` after each render so the new face keeps the turn's angle. */
export function useCardTurn(card: RefObject<HTMLElement | null>, live: { current: { can: boolean; flip: () => void; swipe: () => void } }) {
	const state = useRef<{ style: string; swiped: boolean }>({ style: '', swiped: false });
	const handlers = useRef<{ down: (e: ReactPointerEvent) => void; move: (e: ReactPointerEvent) => void; up: (e: ReactPointerEvent) => void }>(undefined);
	if (!handlers.current) {
		let hold: { id: number; x: number; y: number; dir: number; width: number; prev: number; when: number; v: number; active: boolean; base: number } | undefined;
		let side = 0;
		let dir = 1;
		const draw = (p: number) => {
			if (p > 0.5 !== (side === 1)) { side = p > 0.5 ? 1 : 0; live.current.flip(); }
			const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
			const angle = dir * (p <= 0.5 ? 180 * p : 180 * p - 180);
			state.current.style = p <= 0 || p >= 1 ? '' : `perspective(1350px) translateY(${-9 * lift}px) scale(${1 - 0.07 * lift}) rotateY(${angle}deg)`;
			if (card.current) card.current.style.transform = state.current.style;
		};
		const turn = spring(draw, (p) => { side = 0; turn.set(0); if (p >= 1) state.current.style = ''; });
		handlers.current = {
			down(event) {
				if (!event.isPrimary || event.button !== 0 || !live.current.can) return;
				state.current.swiped = false;
				hold = { id: event.pointerId, x: event.clientX, y: event.clientY, dir: 0, width: event.currentTarget.getBoundingClientRect().width * 0.85, prev: 0, when: event.timeStamp, v: 0, active: false, base: 0 };
			},
			move(event) {
				if (!hold || hold.id !== event.pointerId) return;
				const dx = event.clientX - hold.x;
				if (!hold.active) {
					if (Math.abs(dx) < 6 || Math.abs(dx) < Math.abs(event.clientY - hold.y) * 1.5) return;
					if (reduced()) return;
					hold.active = true;
					state.current.swiped = true;
					event.currentTarget.setPointerCapture(event.pointerId);
					// The drag is the card's, so it selects no text: a later drag from selected text would drag the text.
					(event.currentTarget as HTMLElement).style.userSelect = 'none';
					getSelection()?.removeAllRanges();
					// A turn still settling is caught where it is, in the direction it was going.
					if (turn.x > 0 && turn.x < 1) hold.base = turn.x;
					else { dir = dx < 0 ? -1 : 1; side = 0; }
					hold.dir = dir;
					turn.stop();
				}
				const d = (dx * hold.dir) / hold.width;
				const dt = event.timeStamp - hold.when;
				if (dt > 0) { hold.v = hold.v * 0.4 + (0.6 * (d - hold.prev) * 1000) / dt; hold.prev = d; hold.when = event.timeStamp; }
				turn.set(Math.min(1, Math.max(0, hold.base + d)));
			},
			up(event) {
				if (!hold || hold.id !== event.pointerId) return;
				const current = hold;
				hold = undefined;
				(event.currentTarget as HTMLElement).style.userSelect = '';
				if (!current.active) {
					// Reduce Motion: a plain swipe turns the card at once.
					const dx = event.clientX - current.x;
					if (event.type === 'pointerup' && reduced() && Math.abs(dx) > 48 && Math.abs(dx) > 1.5 * Math.abs(event.clientY - current.y)) {
						state.current.swiped = true;
						live.current.swipe();
					}
					return;
				}
				const speed = event.timeStamp - current.when > 80 ? 0 : Math.max(-3, Math.min(current.v, 3));
				turn.to(turn.x + 0.12 * speed > 0.5 ? 1 : 0, speed);
			},
		};
	}
	return {
		handlers: handlers.current,
		/** True once for the click that ends a swipe, so a pointer that turned the card does not also pick a room. */
		swallow: (event: ReactMouseEvent) => {
			const swiped = state.current.swiped && event.detail > 0;
			state.current.swiped = false;
			return swiped;
		},
		reapply: () => { if (card.current) card.current.style.transform = state.current.style; },
	};
}
