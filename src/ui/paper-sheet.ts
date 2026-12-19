/** A room's back as a sheet of paper lifted off its stone (paper map card, Jon 2026-12-18: "its amazing. its what i
 * wanted."). The sheet grows from the stone the learner tapped, follows a finger dragged down, and settles back onto
 * the stone when let go far or fast enough, or onto the card when not. A spring keeps place and speed, so a tap or drag
 * mid-flight carries on from where the sheet is and never jumps. With Reduce Motion the sheet is shown and put away at
 * once. Values from the Taste prototype (Freehand run-2b). */
import { useCallback, useLayoutEffect, useRef, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';

type Spring = { readonly x: number; to: (target: number, speed?: number) => void; set: (x: number) => void; stop: () => void };

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const turnVars = ['--turn-lift', '--turn-cos', '--turn-edge-left', '--turn-edge-right'];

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
		const scroller = element.closest('#skill-map-dialog, .conversation-layout') ?? document.scrollingElement;
		let hold: { y: number; x: number; prev: number; when: number; v: number; active: boolean; base: number; id?: number } | undefined;
		const begin = (x: number, y: number, when: number, id?: number) => {
			hold = leaving.current ? undefined : { id, x, y, prev: 0, when, v: 0, active: false, base: pull.x };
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
			}
			const dt = when - hold.when;
			if (dt > 0) { hold.v = hold.v * 0.4 + (0.6 * (down - hold.prev) / reach) * (1000 / dt); hold.prev = down; hold.when = when; }
			pull.set(hold.base + down / reach);
			return true;
		};
		const finish = (when: number) => {
			const current = hold;
			hold = undefined;
			if (!current?.active) return;
			const speed = when - current.when > 80 ? 0 : Math.max(-3, Math.min(current.v, 3));
			if (pull.x + 0.09 * speed > 0.4) { leaving.current = true; element.dataset.leaving = ''; pull.to(0, 0); lift.to(0, 0); }
			else pull.to(0, 0);
		};
		const down = (event: PointerEvent) => {
			if (event.pointerType !== 'touch' && event.isPrimary && event.button === 0) begin(event.clientX, event.clientY, event.timeStamp, event.pointerId);
		};
		const move = (event: PointerEvent) => {
			if (event.pointerType === 'touch' || hold?.id !== event.pointerId) return;
			const was = hold.active;
			if (track(event.clientX, event.clientY, event.timeStamp) && !was) element.setPointerCapture(event.pointerId);
		};
		const up = (event: PointerEvent) => { if (event.pointerType !== 'touch' && hold?.id === event.pointerId) finish(event.timeStamp); };
		const touchDown = (event: TouchEvent) => {
			const touch = event.touches.length === 1 ? event.touches[0] : undefined;
			if (touch) begin(touch.clientX, touch.clientY, event.timeStamp);
			else hold = undefined;
		};
		const touchMove = (event: TouchEvent) => {
			const touch = event.touches[0];
			if (touch && track(touch.clientX, touch.clientY, event.timeStamp) && event.cancelable) event.preventDefault();
		};
		const touchUp = (event: TouchEvent) => finish(event.timeStamp);
		const listeners: [string, EventListener, AddEventListenerOptions?][] = [['pointerdown', down as EventListener], ['pointermove', move as EventListener],
			['pointerup', up as EventListener], ['pointercancel', up as EventListener], ['touchstart', touchDown as EventListener, { passive: true }],
			['touchmove', touchMove as EventListener, { passive: false }], ['touchend', touchUp as EventListener], ['touchcancel', touchUp as EventListener]];
		for (const [type, listener, options] of listeners) element.addEventListener(type, listener, options);
		return () => {
			lift.stop();
			pull.stop();
			for (const [type, listener] of listeners) element.removeEventListener(type, listener);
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
 * calls `reapply` after each render so the new face keeps the turn's angle. `turn` is the same turn from a key: it
 * starts the spring from rest, a second press mid-turn sends the card back from where it is, and a finger can catch it.
 * While the card is off the table its deck carries how far (`--turn-lift`, 0 to 1), how narrow the card looks
 * (`--turn-cos`) and how much of its near edge shows (`--turn-edge-left`, `--turn-edge-right`, in px of the card's own
 * plane), so a stylesheet can draw the shadow it leaves and the edge it shows (question-card.css). `dip` is how far the
 * card shrinks at the half turn: 0.13 keeps its near edge inside its own outline, where the page has no room above it. */
export function useCardTurn(card: RefObject<HTMLElement | null>, live: { current: { can: boolean; flip: () => void; swipe: () => void } }, dip = 0.07) {
	const state = useRef<{ style: string; swiped: boolean }>({ style: '', swiped: false });
	const handlers = useRef<{ down: (e: ReactPointerEvent) => void; move: (e: ReactPointerEvent) => void; up: (e: ReactPointerEvent) => void }>(undefined);
	const keyTurn = useRef<(way: 1 | -1) => void>(() => undefined);
	if (!handlers.current) {
		let hold: { id: number; x: number; y: number; dir: number; width: number; prev: number; when: number; v: number; active: boolean; base: number } | undefined;
		let side = 0;
		let dir = 1;
		/** Where the spring is headed: 1 is the other face. */
		let goal = 0;
		const draw = (p: number) => {
			if (p > 0.5 !== (side === 1)) { side = p > 0.5 ? 1 : 0; live.current.flip(); }
			const lift = Math.sin(Math.PI * Math.min(1, Math.max(0, p)));
			const angle = dir * (p <= 0.5 ? 180 * p : 180 * p - 180);
			const flat = p <= 0 || p >= 1;
			state.current.style = flat ? '' : `perspective(1350px) translateY(${-9 * lift}px) scale(${1 - dip * lift}) rotateY(${angle}deg)`;
			if (!card.current) return;
			card.current.style.transform = state.current.style;
			const deck = card.current.parentElement?.style;
			if (!deck) return;
			if (flat) { for (const name of turnVars) deck.removeProperty(name); return; }
			// A card of 3px stock: its near edge shows as it turns, drawn in the card's own plane, so it widens by the tangent.
			const turned = (Math.abs(angle) * Math.PI) / 180;
			const edge = `${Math.min(40, 3 * Math.tan(turned)).toFixed(2)}px`;
			deck.setProperty('--turn-lift', lift.toFixed(3));
			deck.setProperty('--turn-cos', Math.max(0.02, Math.cos(turned)).toFixed(3));
			// Turned to a positive angle the card's left edge comes toward the reader.
			deck.setProperty('--turn-edge-left', angle > 0 ? edge : '0px');
			deck.setProperty('--turn-edge-right', angle < 0 ? edge : '0px');
		};
		const turn = spring(draw, (p) => { side = 0; goal = 0; turn.set(0); if (p >= 1) state.current.style = ''; });
		keyTurn.current = (way) => {
			if (reduced()) { live.current.swipe(); return; }
			if (turn.x > 0 && turn.x < 1) goal = goal === 1 ? 0 : 1;
			else { dir = way; side = 0; goal = 1; turn.set(0); }
			turn.to(goal);
		};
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
				goal = turn.x + 0.12 * speed > 0.5 ? 1 : 0;
				turn.to(goal, speed);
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
		/** Turns the card from a key, toward `way` (1 brings its left edge forward). With Reduce Motion it calls `swipe`. */
		turn: (way: 1 | -1) => keyTurn.current(way),
	};
}
