import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { homeScreenEvent } from './discovery.tsx';

/** Home's composer as a desk drawer under the library's cards: shut, only its grab bar and "Or name
 * your own" show at the foot of the page, as the menu's bar shows at the top. A tap or a swipe up
 * opens it with the caret in the box; Escape on an empty box, a swipe down, a tap on the handle or a
 * tap anywhere off the drawer shuts it. Focus
 * reaching the box by any other way (Tab, a script) opens it too, so it is never typed into unseen.
 * Only Home with the library uses it (discovery.css); a begun conversation keeps the plain composer. */
export function HomeDrawer() {
	const [open, setOpen] = useState(false);
	const handle = useRef<HTMLButtonElement>(null);
	const drag = useRef<{ id: number; y: number; from: number; lastY: number; lastT: number; speed: number; moved: boolean }>(undefined);
	const swiped = useRef(false);
	/** Every open or shut goes through here: the first one also lets the tray slide (discovery-cards.css),
	 * so Home never loads with the drawer sliding shut. */
	const set = (next: boolean) => { document.body.classList.add('home-drawer-moved'); setOpen(next); };

	useEffect(() => {
		document.body.classList.toggle('home-drawer-open', open);
		if (!open) return () => document.body.classList.remove('home-drawer-open');
		// A tap off the drawer puts it away, as a tap on the page does for any sheet; the words stay in the box.
		const away = (event: globalThis.PointerEvent) => {
			const dock = handle.current?.closest('.dock');
			if (!(event.target instanceof Node) || dock?.contains(event.target)) return;
			// A shut drawer holds no caret, or the next focus event inside it would open it again.
			if (document.activeElement instanceof HTMLElement && dock?.contains(document.activeElement)) document.activeElement.blur();
			set(false);
		};
		document.addEventListener('pointerdown', away);
		return () => { document.removeEventListener('pointerdown', away); document.body.classList.remove('home-drawer-open'); };
	}, [open]);

	useEffect(() => {
		const dock = handle.current?.closest<HTMLElement>('.dock');
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!dock || !input) return;
		// On Begin the composer, its shelf and "See all" stand in the page: focus there opens no drawer.
		const focused = (event: FocusEvent) => { if (event.target !== handle.current && !document.body.classList.contains('discovery-begin')) set(true); };
		const key = (event: KeyboardEvent) => {
			// On Begin the composer stands open in the page, with no drawer to shut (begin.css).
			if (event.key !== 'Escape' || input.value.trim() || document.body.classList.contains('discovery-begin')) return;
			set(false);
			handle.current?.focus();
		};
		const shut = () => setOpen(false);
		window.addEventListener(homeScreenEvent, shut);
		dock.addEventListener('focusin', focused);
		input.addEventListener('keydown', key);
		return () => { window.removeEventListener(homeScreenEvent, shut); dock.removeEventListener('focusin', focused); input.removeEventListener('keydown', key); document.body.classList.remove('home-drawer-moved'); };
	}, []);

	const toggle = (next: boolean) => {
		set(next);
		if (next) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#message')?.focus({ preventScroll: true }));
	};
	/** The handle carries the tray: while the finger is down the tray is the finger (no easing, a
	 * little give past fully open); on release a long pull or a quick flick decides open or shut, and
	 * the CSS slide finishes from where the finger left it. */
	const release = (event: PointerEvent<HTMLButtonElement>, decide: boolean) => {
		const now = drag.current;
		const dock = handle.current?.closest<HTMLElement>('.dock');
		if (!now || now.id !== event.pointerId) return;
		drag.current = undefined;
		if (!now.moved || !dock) return;
		swiped.current = true;
		delete dock.dataset.dragging;
		dock.style.transform = '';
		if (!decide) return;
		const dy = event.clientY - now.y;
		// A finger that rested before lifting carries no flick.
		const speed = event.timeStamp - now.lastT > 80 ? 0 : now.speed;
		const flick = Math.abs(speed) > 0.4 && Math.sign(speed) === Math.sign(dy);
		if (Math.abs(dy) > 48 || flick) toggle(dy < 0);
	};
	const swipe = {
		onPointerDown(event: PointerEvent<HTMLButtonElement>) {
			const dock = handle.current?.closest<HTMLElement>('.dock');
			swiped.current = false;
			if (!dock || event.button !== 0) return;
			const from = new DOMMatrixReadOnly(getComputedStyle(dock).transform).m42;
			drag.current = { id: event.pointerId, y: event.clientY, from, lastY: event.clientY, lastT: event.timeStamp, speed: 0, moved: false };
			// Hold the pointer from the start: the handle is 44px tall, so a quick pull leaves it before the first move.
			event.currentTarget.setPointerCapture(event.pointerId);
		},
		onPointerMove(event: PointerEvent<HTMLButtonElement>) {
			const now = drag.current;
			const dock = handle.current?.closest<HTMLElement>('.dock');
			if (!now || now.id !== event.pointerId || !dock) return;
			const dy = event.clientY - now.y;
			if (!now.moved) {
				if (Math.abs(dy) < 8) return;
				now.moved = true;
				dock.dataset.dragging = '';
				document.body.classList.add('home-drawer-moved');
			}
			const dt = event.timeStamp - now.lastT;
			if (dt > 0) now.speed = (event.clientY - now.lastY) / dt;
			now.lastY = event.clientY;
			now.lastT = event.timeStamp;
			const y = Math.min(now.from + dy, dock.offsetHeight);
			dock.style.transform = `translateY(${y < 0 ? y * 0.2 : y}px)`;
		},
		onPointerUp(event: PointerEvent<HTMLButtonElement>) { release(event, true); },
		onPointerCancel(event: PointerEvent<HTMLButtonElement>) { release(event, false); },
	};

	return (
		<button ref={handle} type="button" className="home-drawer" aria-expanded={open} aria-controls="chat" {...swipe}
			onClick={() => { if (!swiped.current) toggle(!open); swiped.current = false; }}>
			Or name your own
		</button>
	);
}
