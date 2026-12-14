import { useRef, useState, type ReactNode } from 'react';
import { useInkPool } from './ink-pool.ts';

type InkState = 'idle' | 'pending' | 'success' | 'failed';

/** The liquid ink key: one pool of ink with its arrow inside (ink-pool.ts), no glass. For one async commit per
 * screen that opens or keeps something. A press blooms the ink from where it landed and the key says
 * `pendingLabel`; the ink stays settled on success. `onAction` throws when the work did not happen: the ink
 * lifts back and the key says "Try again". Without WebGL it is the same key in flat ink. Not for instant
 * navigation or a repeated Send. */
export function InkKey({ children, pendingLabel, successLabel, onAction, className = '' }: {
	children: ReactNode; pendingLabel: string; successLabel: string; onAction: () => Promise<void>; className?: string;
}) {
	const [state, setState] = useState<InkState>('idle');
	/** The pool keeps its width while the label changes: ink that snaps narrower reads as a click, not ink. */
	const [held, setHeld] = useState<number>();
	const body = useRef<HTMLSpanElement>(null);
	const canvas = useRef<HTMLCanvasElement>(null);
	const pressed = useRef<[number, number] | null>(null);
	const { ready, pool } = useInkPool(body, canvas);
	const busy = state === 'pending' || state === 'success';
	const label = state === 'pending' ? pendingLabel : state === 'success' ? successLabel : state === 'failed' ? 'Try again' : children;

	const press = async () => {
		if (busy) return;
		const box = body.current?.getBoundingClientRect();
		const [x, y] = pressed.current ?? [(box?.width ?? 0) / 2, (box?.height ?? 0) / 2];
		pressed.current = null;
		pool.current.open(x, y);
		setHeld(box?.width);
		setState('pending');
		try {
			await onAction();
			setState('success');
		} catch {
			pool.current.reset();
			setHeld(undefined);
			setState('failed');
		}
	};

	return (
		<button type="button" className={`ink-key ${className}`} data-ink-ready={ready || undefined} data-state={state}
			aria-busy={state === 'pending'} aria-disabled={busy || undefined}
			onPointerEnter={(event) => { if (event.pointerType === 'mouse') pool.current.hover(true); }}
			onPointerLeave={() => pool.current.hover(false)}
			onPointerDown={(event) => {
				const box = body.current?.getBoundingClientRect();
				if (box) pressed.current = [
					Math.min(box.width, Math.max(0, event.clientX - box.left)),
					Math.min(box.height, Math.max(0, event.clientY - box.top)),
				];
			}}
			onClick={() => { void press(); }}>
			<canvas ref={canvas} className="ink-key-pool" aria-hidden />
			<span ref={body} className="ink-key-body" aria-hidden style={held ? { minWidth: held } : undefined}>
				<span className="ink-key-label">{label}</span>
				<svg className="ink-key-arrow" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6"
					strokeLinecap="round" strokeLinejoin="round"><path d="M2.5 8h10.5M9 4l4 4-4 4" /></svg>
			</span>
			<span className="sr-only">{children}</span>
			<span role="status" className="sr-only">
				{state === 'pending' ? pendingLabel : state === 'success' ? successLabel : state === 'failed' ? 'Try again' : ''}
			</span>
		</button>
	);
}
