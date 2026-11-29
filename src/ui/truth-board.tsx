import { createContext, useContext, useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';
import { createPortal } from 'react-dom';
import { A2uiSurface, createComponentImplementation } from '@a2ui/react';
import { Catalog } from '@a2ui/web_core';
import { z } from 'zod';
import { useTinkToolSurface } from './tink-tool-surface.ts';
import type { TruthBoardProps } from './truth-view.tsx';
import './grouping-stack.css';
import './truth-board.css';

const pockets = ['True', 'False'] as const;
type Pocket = (typeof pockets)[number];
type BoardState = Pick<TruthBoardProps, 'values' | 'falseValues' | 'onChange'>;
const Board = createContext<BoardState>({ values: [], falseValues: [] });
const claim = z.object({ value: z.string(), label: z.string() });
const component = createComponentImplementation({
	name: 'TruthBoard', schema: z.object({ claims: z.array(claim).min(2).max(6) }),
}, ({ props }) => <ClaimPockets claims={props.claims} {...useContext(Board)} />);
const catalog = new Catalog('https://socratink.com/catalogs/true-false/v1', '1.0', [component], []);
const submission = z.object({ values: z.array(z.string()), falseValues: z.array(z.string()), freeform: z.string() });
const submitAction = { event: { name: 'submitTrueFalse', context: {
	values: { '@path': '/answer/values' }, falseValues: { '@path': '/answer/falseValues' }, freeform: { '@path': '/answer/freeform' },
} } };

export default function TrueFalseSurface({ choices, submitRef, onSubmit, ...state }: TruthBoardProps) {
	const root = useMemo(() => ({
		component: 'TruthBoard', claims: choices.map(({ value, label }) => ({ value, label })),
	}), [choices]);
	const surface = useTinkToolSurface({ catalog, root, action: submitAction, parse: submission.parse, submitRef, onSubmit });
	return <Board.Provider value={state}><A2uiSurface surface={surface} /></Board.Provider>;
}

type Claim = z.infer<typeof claim>;
type HeldSlip = { claim: Claim; width: number; height: number; className: string };
type Gesture = { slip: HeldSlip; id: number; startX: number; startY: number; offsetX: number; offsetY: number; moved: boolean };
type Drag = { slip: HeldSlip; left: number; top: number; over?: Pocket };

function ClaimPockets({ claims, values, falseValues, onChange }: BoardState & { claims: Claim[] }) {
	const [reviewing, setReviewing] = useState<string>();
	const [drag, setDrag] = useState<Drag>();
	const gesture = useRef<Gesture | null>(null);
	const suppressClick = useRef(false);
	const board = useRef<HTMLDivElement>(null);
	const undo = useRef<{ values: string[]; falseValues: string[]; claim: string }[]>([]);
	const editable = Boolean(onChange);
	useEffect(() => {
		const element = board.current;
		if (!element || !editable) return;
		// Keep a one-finger paper drag inside the board when it runs in an embedded browser.
		function keepSlipDrag(event: TouchEvent) {
			if (event.cancelable && event.touches.length === 1 && event.target instanceof Element && event.target.closest('[data-drag-claim]')) {
				event.preventDefault();
			}
		}
		element.addEventListener('touchmove', keepSlipDrag, { passive: false });
		return () => element.removeEventListener('touchmove', keepSlipDrag);
	}, [editable]);

	const current = claims.find(({ value }) => value === reviewing)
		?? claims.find(({ value }) => !values.includes(value) && !falseValues.includes(value));
	const count = values.length + falseValues.length;

	function file(value: string, pocket: Pocket) {
		if (!onChange) return;
		const destination = pocket === 'True' ? values : falseValues;
		setReviewing(undefined);
		if (destination.includes(value)) return;
		undo.current.push({ values: [...values], falseValues: [...falseValues], claim: value });
		const into = [...destination, value];
		if (pocket === 'True') onChange(into, falseValues.filter(id => id !== value));
		else onChange(values.filter(id => id !== value), into);
	}

	function pocketAt(x: number, y: number) {
		const target = document.elementFromPoint(x, y)?.closest('[data-pocket]');
		if (!board.current?.contains(target ?? null)) return;
		return pockets.find(pocket => pocket === target?.getAttribute('data-pocket'));
	}

	function start(event: PointerEvent<HTMLDivElement>) {
		if (!event.isPrimary || event.button !== 0 || !onChange) return;
		suppressClick.current = false;
		const source = event.target instanceof Element && event.target.closest<HTMLElement>('[data-drag-claim]');
		if (!source) return;
		const claim = claims.find(item => item.value === source.dataset.dragClaim);
		if (!claim) return;
		const { left, top, width, height } = source.getBoundingClientRect();
		gesture.current = {
			slip: { claim, width, height, className: source.className }, id: event.pointerId, moved: false,
			startX: event.clientX, startY: event.clientY, offsetX: event.clientX - left, offsetY: event.clientY - top,
		};
		source.setPointerCapture(event.pointerId);
	}

	function move(event: PointerEvent<HTMLDivElement>) {
		const held = gesture.current;
		if (!held || held.id !== event.pointerId) return;
		if (!held.moved && Math.hypot(event.clientX - held.startX, event.clientY - held.startY) < 6) return;
		held.moved = true;
		setDrag({ slip: held.slip, left: event.clientX - held.offsetX, top: event.clientY - held.offsetY,
			over: pocketAt(event.clientX, event.clientY) });
	}

	function finish(event: PointerEvent<HTMLDivElement>, drop: boolean) {
		const held = gesture.current;
		if (!held || event.pointerId !== held.id) return;
		gesture.current = null;
		setDrag(undefined);
		if (!held.moved) return;
		suppressClick.current = true;
		const pocket = drop && pocketAt(event.clientX, event.clientY);
		if (pocket) file(held.slip.claim.value, pocket);
	}

	function revisit(value: string) {
		setReviewing(value);
		board.current?.querySelector<HTMLButtonElement>('.truth-tab')?.focus({ preventScroll: true });
	}

	return <div ref={board} className="truth-board stack-mat" data-editable={editable}
		onPointerDown={start} onPointerMove={move} onPointerUp={event => finish(event, true)}
		onPointerCancel={event => finish(event, false)} onLostPointerCapture={event => finish(event, false)}
		onClickCapture={event => {
			if (suppressClick.current && event.detail > 0) {
				suppressClick.current = false;
				event.preventDefault();
				event.stopPropagation();
			}
		}}
		aria-label={onChange ? 'Sort claims' : 'Submitted claims'} role="group">
		{onChange && <>
			<div className="truth-status">
				<span>{count} of {claims.length} filed</span>
				<button type="button" className="truth-undo" disabled={!undo.current.length} onClick={() => {
					const previous = undo.current.pop();
					if (previous) {
						onChange(previous.values, previous.falseValues);
						setReviewing(previous.claim);
					}
				}}>Undo</button>
			</div>
			<div className="truth-deck" aria-live="polite" aria-atomic="true">
				{current ? <div className="truth-current stack-slip" data-active-claim={current.value}
					data-drag-claim={current.value} data-held={drag?.slip.claim.value === current.value || undefined}>
					{current.label}
				</div> : <p className="truth-complete">All claims filed.</p>}
			</div>
			<p className="truth-guide">{current ? 'Drag the slip or tap a pocket.' : 'Drag a filed claim across, or tap it to change.'}</p>
		</>}
		<div className="truth-pockets">
			{pockets.map(pocket => {
				const filed = pocket === 'True' ? values : falseValues;
				return <section className="truth-pocket" role="group" aria-label={pocket} key={pocket}
					data-pocket={pocket} data-over={drag?.over === pocket || undefined}>
					{onChange
						? <button type="button" className="truth-tab" data-choice-for="truth" aria-label={pocket}
							aria-disabled={!current} onClick={() => { if (current) file(current.value, pocket); }}>
							{pocket}<span aria-hidden="true">{filed.length}</span>
						</button>
						: <div className="truth-tab">{pocket}<span>{filed.length}</span></div>}
					{claims.filter(({ value }) => filed.includes(value)).map(({ value, label }) => onChange
						? <button key={value} type="button" className="truth-filed" aria-pressed={value === reviewing}
							data-drag-claim={value} data-held={drag?.slip.claim.value === value || undefined}
							onClick={() => revisit(value)}>{label}</button>
						: <p className="truth-filed" key={value}>{label}</p>)}
				</section>;
			})}
		</div>
		{drag && createPortal(<div className={drag.slip.className + ' truth-drag'} aria-hidden="true"
			style={{ left: drag.left, top: drag.top, width: drag.slip.width, height: drag.slip.height }}>
			{drag.slip.claim.label}
		</div>, document.body)}
	</div>;
}
