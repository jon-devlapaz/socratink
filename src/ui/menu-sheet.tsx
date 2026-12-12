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
	startOverDisabled: boolean;
	onStartOver: () => void;
	onHistory: () => void;
	/** Set only when this conversation has a skill map. */
	onMap?: () => void;
	/** The map has not been opened yet. */
	newMap?: boolean;
	/** Set only while skill maps are on: opens every map when this conversation has none yet. */
	onMaps?: () => void;
	/** Set only when this conversation has a skill map: the learner's own words on it (#395). */
	onJournal?: () => void;
	onFeedback?: () => void;
	/** Set only while skill maps are on: the voice gauntlet's way in (Jon 2026-12-11, was on Your maps). Only the topic
	 * outside the dogfood maps: the agent loop topic adds practice to a map room, so it stays URL-only until 2026-12-22
	 * (experiments/2026-12-08-voice-gauntlet.md). */
	gauntletHref?: string;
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

export function MenuActions({
	startOverDisabled,
	onStartOver,
	onHistory,
	onMap,
	newMap,
	onMaps,
	onJournal,
	onFeedback,
	gauntletHref,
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
				{/* One Map entry (UX dogfood item 5): this conversation's map when there is one, else every map.
				 * The map page links to the others, so the menu keeps the same orbs in the same places. */}
				{(onMap || onMaps) && (
					<Button id="map-trigger" type="button" variant="ghost" aria-haspopup="dialog" data-new-map={newMap || undefined}
						aria-label={newMap ? 'Map, new' : undefined} onClick={onMap ?? onMaps}>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<circle cx="12" cy="5.5" r="2" />
							<circle cx="7" cy="18.5" r="2" />
							<circle cx="17" cy="18.5" r="2" />
							<path d="M11 7.3 8 16.7M13 7.3l3 9.4" />
						</svg>
						Map
					</Button>
				)}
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
				{/* The gauntlet (Jon 2026-12-11): a page of its own, so a link. Before New topic, which stays after the everyday orbs. */}
				{gauntletHref && (
					<Button asChild variant="ghost">
						<a id="gauntlet-trigger" href={gauntletHref}>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M4 19h4v-4h4v-4h4V7h4" />
							</svg>
							Gauntlet
						</a>
					</Button>
				)}
				{/* New topic sits after the everyday orbs, so opening the menu never lands on it first (Impeccable critique fix 4).
				 * The id stays start-over: it still closes this conversation and asks before it does. */}
				<Button
					variant="ghost"
					id="start-over"
					type="button"
					disabled={startOverDisabled}
					onClick={onStartOver}
				>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 5.5v4h4" />
					</svg>
					New topic
				</Button>
				{/* Last, so the orbs before it keep their places when a conversation has no map (UX dogfood item 5). */}
				{onJournal && (
					<Button id="journal-trigger" type="button" variant="ghost" aria-haspopup="dialog" onClick={onJournal}>
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path d="M6 4.5h10.5a1.5 1.5 0 0 1 1.5 1.5v13.5H7.5A1.5 1.5 0 0 1 6 18zM6 18a1.5 1.5 0 0 1 1.5-1.5H18M9.5 8.5h5M9.5 11.5h3" />
						</svg>
						Your words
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

