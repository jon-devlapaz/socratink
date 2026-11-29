import { createContext, useContext, useMemo, useRef, useState, type PointerEvent } from 'react';
import { A2uiSurface, createComponentImplementation } from '@a2ui/react';
import { Catalog } from '@a2ui/web_core';
import { z } from 'zod';
import { useTinkToolSurface } from './tink-tool-surface.ts';
import type { QuestionnaireItem } from '../questionnaire.ts';
import type { StackProps } from './grouping-view.tsx';
import './grouping-stack.css';

type Slip = Pick<QuestionnaireItem['choices'][number], 'value' | 'label'>;
const submitted = z.object({ values: z.array(z.string()).min(2), freeform: z.string() });
const submitAction = { event: { name: 'submitGrouping', context: {
	values: { '@path': '/answer/values' }, freeform: { '@path': '/answer/freeform' },
} } };
const StackState = createContext<Omit<StackProps, 'choices'>>({ values: [] });
const api = {
	name: 'GroupingStack',
	schema: z.object({ slips: z.array(z.object({ value: z.string(), label: z.string() })).min(3).max(6) }),
};

const stack = createComponentImplementation(api, ({ props }) => {
	const { values, onChange, name } = useContext(StackState);
	return <Slips slips={props.slips} values={values} onChange={onChange} name={name} />;
});
const catalog = new Catalog('https://socratink.com/catalogs/grouping/v1', '1.0', [stack], []);

export default function GroupingStack({ choices, submitRef, onSubmit, ...state }: StackProps) {
	const root = useMemo(() => ({
		component: api.name, slips: choices.map(({ value, label }) => ({ value, label })),
	}), [choices]);
	const surface = useTinkToolSurface({ catalog, root, action: submitAction, parse: submitted.parse, submitRef, onSubmit });
	return <StackState.Provider value={state}><A2uiSurface surface={surface} /></StackState.Provider>;
}

function Slips({ slips, values, onChange, name }: Omit<StackProps, 'choices'> & { slips: readonly Slip[] }) {
	const container = useRef<HTMLDivElement>(null);
	const pointer = useRef<{ id: number; from: string; x: number; y: number; moved: boolean } | null>(null);
	const suppressClick = useRef(false);
	const undo = useRef<string[][]>([]);
	const [drag, setDrag] = useState<{ from: string; to?: string; x: number; y: number }>();
	const selected = new Set(values);
	const grouped = slips.filter(slip => selected.has(slip.value));
	const loose = slips.filter(slip => !selected.has(slip.value));

	function change(next: string[]) {
		undo.current.push([...values]);
		onChange?.(next);
	}
	function targetAt(x: number, y: number) {
		const target = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-slip], .stack-pile');
		return target && container.current?.contains(target) ? target : undefined;
	}
	function start(event: PointerEvent<HTMLButtonElement>, from: string) {
		if (!event.isPrimary || event.button !== 0) return;
		suppressClick.current = false;
		pointer.current = { id: event.pointerId, from, x: event.clientX, y: event.clientY, moved: false };
		event.currentTarget.setPointerCapture(event.pointerId);
	}
	function move(event: PointerEvent<HTMLButtonElement>) {
		const active = pointer.current;
		if (active?.id !== event.pointerId) return;
		const { clientX: x, clientY: y } = event;
		if (!active.moved && Math.hypot(x - active.x, y - active.y) < 8) return;
		active.moved = true;
		setDrag({ from: active.from, to: targetAt(x, y)?.dataset.slip, x, y });
	}
	function end(event: PointerEvent<HTMLButtonElement>, drop: boolean) {
		const active = pointer.current;
		if (active?.id !== event.pointerId) return;
		pointer.current = null;
		setDrag(undefined);
		if (!active.moved) return;
		suppressClick.current = true;
		const target = drop && targetAt(event.clientX, event.clientY);
		if (!target) return;
		const to = target.dataset.slip;
		if (to === active.from) return;
		const next = new Set([...values, active.from]);
		if (to !== undefined) next.add(to);
		if (next.size !== values.length) change([...next]);
	}

	function slip({ value, label }: Slip) {
		const split = label.indexOf('\n');
		const copy = split < 0 ? label : <>
			<span className="stack-slip-meta">{label.slice(0, split)}</span>
			<span>{label.slice(split + 1)}</span>
		</>;
		return onChange ? <button key={value} className="stack-slip" type="button" data-slip={value}
			data-choice-for={name} data-drop-target={drag?.to === value && drag.from !== value || undefined}
			aria-pressed={selected.has(value)} onPointerDown={event => start(event, value)} onPointerMove={move}
			onPointerUp={event => end(event, true)} onPointerCancel={event => end(event, false)}
			onLostPointerCapture={event => end(event, false)}
			onClick={event => {
				if (suppressClick.current && event.detail > 0) { suppressClick.current = false; return; }
				const hadFocus = event.currentTarget === document.activeElement;
				change(selected.has(value) ? values.filter(v => v !== value) : [...values, value]);
				if (hadFocus) requestAnimationFrame(() => {
					if (document.activeElement === document.body) {
						[...container.current?.querySelectorAll<HTMLButtonElement>('[data-slip]') ?? []]
							.find(button => button.dataset.slip === value)?.focus({ preventScroll: true });
					}
				});
			}}>{copy}</button> : <span key={value} className="stack-slip">{copy}</span>;
	}

	return <div ref={container} className="stack-board">
		{onChange && <p className="stack-instructions">Drag slips together, or tap each one you want to stack.</p>}
		<div className="stack-mat">
			<div className="stack-loose">{loose.map(slip)}</div>
			<div className="stack-pile" data-filled={grouped.length > 0 || undefined} role="group" aria-label={onChange ? 'Your stack' : 'Submitted stack'}>
				<p className="stack-count" aria-live={onChange ? 'polite' : undefined}>{onChange ? 'Your stack' : 'Submitted stack'} · {grouped.length} {grouped.length === 1 ? 'slip' : 'slips'}</p>
				{grouped.map(slip)}
			</div>
		</div>
		{onChange && <button type="button" className="stack-undo" disabled={!undo.current.length}
			onClick={() => { const prior = undo.current.pop(); if (prior) onChange(prior); }}>Undo</button>}
		{drag && <div className="stack-slip stack-drag" aria-hidden="true" style={{ left: drag.x, top: drag.y }}>
			{slips.find(s => s.value === drag.from)?.label}
		</div>}
	</div>;
}
