import { useRef, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';

type Gesture = {
	startY: number;
	lastY: number;
	lastTime: number;
	velocity: number;
	moved: boolean;
};

export function useSheetGesture(
	direction: 'open' | 'close',
	activate: () => void,
	onPull?: (distance: number) => void,
) {
	const gesture = useRef<Gesture | null>(null);
	const suppressClick = useRef(false);

	const stop = (event: PointerEvent<HTMLElement>, canceled = false) => {
		const drag = gesture.current;
		gesture.current = null;
		if (!drag) return;
		const panel = event.currentTarget.closest<HTMLElement>('.menu-panel');
		panel?.style.removeProperty('transform');
		onPull?.(0);
		if (canceled || !drag.moved) return;
		suppressClick.current = true;
		const sign = direction === 'open' ? 1 : -1;
		const threshold = panel ? panel.offsetHeight / 4 : 48;
		if ((drag.lastY - drag.startY) * sign > threshold || drag.velocity * sign > 0.4) {
			activate();
		}
	};
	return {
		onPointerDown(event: PointerEvent<HTMLElement>) {
			suppressClick.current = false;
			if (event.button !== 0 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
			if (onPull) event.preventDefault();
			gesture.current = {
				startY: event.clientY,
				lastY: event.clientY,
				lastTime: performance.now(),
				velocity: 0,
				moved: false,
			};
			event.currentTarget.setPointerCapture(event.pointerId);
		},
		onPointerMove(event: PointerEvent<HTMLElement>) {
			const drag = gesture.current;
			if (!drag) return;
			const now = performance.now();
			drag.velocity = (event.clientY - drag.lastY) / Math.max(now - drag.lastTime, 1);
			drag.lastY = event.clientY;
			drag.lastTime = now;
			const distance = event.clientY - drag.startY;
			if (!drag.moved && Math.abs(distance) < 8) return;
			drag.moved = true;
			onPull?.(Math.max(0, distance));
			const panel = event.currentTarget.closest<HTMLElement>('.menu-panel');
			if (panel) panel.style.transform = `translateY(${Math.min(distance, distance * 0.15)}px)`;
		},
		onPointerUp: (event: PointerEvent<HTMLElement>) => stop(event),
		onPointerCancel: (event: PointerEvent<HTMLElement>) => stop(event, true),
		onClick(event: React.MouseEvent<HTMLElement>) {
			if (!suppressClick.current || event.detail === 0) activate();
			suppressClick.current = false;
		},
	};
}

type MenuProps = {
	open: boolean;
	pullDistance: number;
	onClose: () => void;
	onCloseFocus: () => void;
	/** History waits while the tutor replies. */
	startOverDisabled: boolean;
	onHistory: () => void;
	onFeedback?: () => void;
};

export function MenuSheet(props: MenuProps) {
	const preview = !props.open && props.pullDistance > 0;
	return (
		<Sheet
			key={preview ? 'preview' : 'menu'}
			open={props.open}
			modal={!preview}
			onOpenChange={(open) => {
				if (!open) props.onClose();
			}}
		>
			<SheetContent
				id="menu-dialog"
				className="menu-panel"
				forceMount={preview || undefined}
				inert={preview}
				aria-hidden={preview || undefined}
				data-preview={preview || undefined}
				style={
					preview ? { transform: `translateY(min(0px, calc(-100% + ${props.pullDistance}px)))` } : undefined
				}
				onOpenAutoFocus={(event) => {
					if (preview) event.preventDefault();
				}}
				aria-describedby={undefined}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					if (!preview) props.onCloseFocus();
				}}
			>
				<SheetTitle className="sr-only">Menu</SheetTitle>
				<MenuActions {...props} />
			</SheetContent>
		</Sheet>
	);
}

/** The drawer holds History and Feedback only (Jon, 2027-01-02: strip Socratink to its core). The logo starts a new
 * topic, and a map opens from its strip beside the conversation or from Home. */
export function MenuActions({
	startOverDisabled,
	onHistory,
	onFeedback,
	onClose,
}: MenuProps) {
	const closeGesture = useSheetGesture('close', onClose);
	return (
		<>
			<nav className="menu-orbs" aria-label="Menu actions">
				<Button
					id="history-trigger"
					type="button"
					variant="ghost"
					disabled={startOverDisabled}
					aria-haspopup="dialog"
					onClick={onHistory}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M5 6.5h14M5 12h14M5 17.5h9" />
					</svg>
					History
				</Button>
				{onFeedback && (
					<Button
						variant="ghost"
						id="feedback-trigger"
						type="button"
						aria-haspopup="dialog"
						onClick={onFeedback}
					>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M20 5H4v12h4v3l4-3h8zM8 9h8m-8 4h5" />
						</svg>
						Feedback
					</Button>
				)}
			</nav>
			<Button
				variant="ghost"
				className="menu-handle"
				id="menu-handle"
				type="button"
				aria-label="Close menu"
				{...closeGesture}
			/>
		</>
	);
}

