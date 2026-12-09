import { useEffect, useRef, useState, type PointerEvent } from 'react';

/** Home's composer as a desk drawer under the library's cards: shut, only its grab bar and "Or name
 * your own" show at the foot of the page, as the menu's bar shows at the top. A tap or a swipe up
 * opens it with the caret in the box; Escape on an empty box, a swipe down, a tap on the handle or a
 * tap anywhere off the drawer shuts it. Focus
 * reaching the box by any other way (Tab, a script) opens it too, so it is never typed into unseen.
 * Only Home with the library uses it (discovery.css); a begun conversation keeps the plain composer. */
export function HomeDrawer() {
	const [open, setOpen] = useState(false);
	const handle = useRef<HTMLButtonElement>(null);
	const startY = useRef<number>(undefined);
	const swiped = useRef(false);

	useEffect(() => {
		document.body.classList.toggle('home-drawer-open', open);
		if (!open) return () => document.body.classList.remove('home-drawer-open');
		// A tap off the drawer puts it away, as a tap on the page does for any sheet; the words stay in the box.
		const away = (event: globalThis.PointerEvent) => {
			const dock = handle.current?.closest('.dock');
			if (!(event.target instanceof Node) || dock?.contains(event.target)) return;
			// A shut drawer holds no caret, or the next focus event inside it would open it again.
			if (document.activeElement instanceof HTMLElement && dock?.contains(document.activeElement)) document.activeElement.blur();
			setOpen(false);
		};
		document.addEventListener('pointerdown', away);
		return () => { document.removeEventListener('pointerdown', away); document.body.classList.remove('home-drawer-open'); };
	}, [open]);

	useEffect(() => {
		const dock = handle.current?.closest<HTMLElement>('.dock');
		const input = document.querySelector<HTMLTextAreaElement>('#message');
		if (!dock || !input) return;
		const focused = (event: FocusEvent) => { if (event.target !== handle.current) setOpen(true); };
		const key = (event: KeyboardEvent) => {
			if (event.key !== 'Escape' || input.value.trim()) return;
			setOpen(false);
			handle.current?.focus();
		};
		dock.addEventListener('focusin', focused);
		input.addEventListener('keydown', key);
		return () => { dock.removeEventListener('focusin', focused); input.removeEventListener('keydown', key); };
	}, []);

	const toggle = (next: boolean) => {
		setOpen(next);
		if (next) requestAnimationFrame(() => document.querySelector<HTMLTextAreaElement>('#message')?.focus({ preventScroll: true }));
	};
	const swipe = {
		onPointerDown(event: PointerEvent<HTMLButtonElement>) { startY.current = event.clientY; swiped.current = false; },
		onPointerUp(event: PointerEvent<HTMLButtonElement>) {
			const from = startY.current;
			startY.current = undefined;
			if (from === undefined || Math.abs(event.clientY - from) < 24) return;
			swiped.current = true;
			toggle(event.clientY < from);
		},
	};

	return (
		<button ref={handle} type="button" className="home-drawer" aria-expanded={open} aria-controls="chat" {...swipe}
			onClick={() => { if (!swiped.current) toggle(!open); swiped.current = false; }}>
			Or name your own
		</button>
	);
}
