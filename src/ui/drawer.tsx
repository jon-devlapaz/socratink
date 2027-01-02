import { useRef, type PointerEvent } from 'react';

/** The grab bar of a drawer dialog (drawer.css): Settings and History. On a phone, drag it down to dismiss: past a quarter
 * of the drawer, or a quick flick, closes it; anything less springs back. A tap closes it too. */
export function DrawerGrab({ label, onClose }: { label: string; onClose: () => void }) {
	const drag = useRef<{ startY: number; lastY: number; lastTime: number; velocity: number; moved: boolean }>(null);
	const dragged = useRef(false);
	const drawer = (event: PointerEvent<HTMLElement>) => event.currentTarget.closest<HTMLElement>('.drawer-dialog');
	const finish = (event: PointerEvent<HTMLElement>, canceled: boolean) => {
		const state = drag.current;
		drag.current = null;
		const panel = drawer(event);
		if (!state || !panel) return;
		dragged.current = state.moved;
		panel.removeAttribute('data-dragging');
		const distance = state.lastY - state.startY;
		if (!canceled && state.moved && (distance > panel.offsetHeight / 4 || state.velocity > 0.4)) {
			onClose();
			return;
		}
		panel.setAttribute('data-settling', '');
		panel.style.removeProperty('transform');
		panel.addEventListener('transitionend', () => panel.removeAttribute('data-settling'), { once: true });
	};
	return (
		<button
			type="button"
			className="drawer-grab"
			aria-label={label}
			onPointerDown={(event) => {
				if (event.button !== 0) return;
				drag.current = { startY: event.clientY, lastY: event.clientY, lastTime: performance.now(), velocity: 0, moved: false };
				event.currentTarget.setPointerCapture(event.pointerId);
			}}
			onPointerMove={(event) => {
				const state = drag.current;
				const panel = drawer(event);
				if (!state || !panel) return;
				const now = performance.now();
				state.velocity = (event.clientY - state.lastY) / Math.max(now - state.lastTime, 1);
				state.lastY = event.clientY;
				state.lastTime = now;
				const distance = event.clientY - state.startY;
				if (!state.moved && Math.abs(distance) < 6) return;
				state.moved = true;
				panel.setAttribute('data-dragging', '');
				// Down follows the finger; up resists, as a drawer at its full height should.
				panel.style.transform = `translateY(${distance > 0 ? distance : distance * 0.1}px)`;
			}}
			onPointerUp={(event) => finish(event, false)}
			onPointerCancel={(event) => finish(event, true)}
			onClick={() => {
				if (!dragged.current) onClose();
				dragged.current = false;
			}}
		/>
	);
}
