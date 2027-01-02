import { createContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';

/** How sure the learner says they are, picked on the card: guess, think so or know it. */
export type SureLevel = 0 | 1 | 2;
const sureWords = ['guess', 'think so', 'know it'] as const;

/** What the active question's card can do, set by the turn that shows it (turn-view.tsx). Only the latest question has one:
 * an earlier question stays a plain ruled line. `hint` is the back of the card: 'waiting' while the tutor writes it. */
export type QuestionCardSlot = {
	onHint?: () => void;
	hint?: { text: ReactNode } | 'waiting';
	sure?: SureLevel;
	onSure?: (level: SureLevel) => void;
};
export const QuestionCardSlot = createContext<QuestionCardSlot | undefined>(undefined);

const turnIcon = <svg viewBox="0 0 24 24" aria-hidden="true" className="question-card-turn-icon">
	<path d="M4 12a8 8 0 0 1 14-5.3M20 4v4h-4M20 12a8 8 0 0 1-14 5.3M4 20v-4h4" /></svg>;
/** A pencil ring, drawn by hand: it starts past where it ends, as a real one does. */
const ring = <svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true" className="question-card-ring">
	<path pathLength={1} d="M10 24C6 10 38 3 62 5C86 7 98 15 95 25C91 36 56 39 32 36C12 33 3 25 16 12" /></svg>;

/** The question as a card you can turn over (Jon, 2027-01-02: "Drag to turn"). The hint is written on its back, and how sure
 * you are inks the card in: a guess stays in pencil, "know it" is full ink. The turn is one angle that drives the card, its
 * lift and its shadow on the desk, so they never drift apart (Emil: linked values). A press turns it on a fixed curve with no
 * bounce; a drag follows the finger and lands with a little, since only a drag applies force (Emil: gestures). */
export function QuestionCard({ question, asked, slot }: { question: ReactNode; asked: string; slot: QuestionCardSlot }) {
	const cardRef = useRef<HTMLDivElement>(null);
	const turn = useCardTurn(cardRef, slot.hint !== undefined, () => slot.onHint?.());
	// The ink answers the finger at once: the pick is the card's own until the answer goes (chat-surface.tsx sends it).
	const [sure, setSure] = useState(slot.sure);
	useEffect(() => setSure(slot.sure), [slot.sure]);
	const onSure = slot.onSure && ((level: SureLevel) => { setSure(level); slot.onSure?.(level); });
	const canTurn = slot.hint !== undefined || slot.onHint !== undefined;
	return <div ref={cardRef} className="turn-question question-card" role="group" aria-label="Question card"
		data-sure={sure} data-turns={canTurn || undefined}
		style={{ '--sure': sure === undefined ? 0 : sure / 2 } as CSSProperties}>
		<div className="question-card-bed" aria-hidden="true" />
		<div className="question-card-inner">
			<section className="question-card-face question-card-front" aria-label="Question">
				<p className="question-card-text">{question}</p>
				<div className="question-card-foot">
					{onSure && <SurePicker sure={sure} onSure={onSure} />}
					{canTurn && <Button variant="text" type="button" className="question-card-key" data-tone="help"
						aria-label="Hint: turn the card over" onClick={() => turn.toBack()}>Hint {turnIcon}</Button>}
				</div>
			</section>
			{slot.hint !== undefined && <section className="question-card-face question-card-back" aria-label="Hint" tabIndex={-1}>
				<p className="question-card-label">Hint</p>
				<p className="question-card-echo">{asked}</p>
				<div className="question-card-hint" aria-live="polite">
					{slot.hint === 'waiting' ? <span className="question-card-skeleton" role="status" aria-label="Writing your hint"><i /><i /><i /></span> : slot.hint.text}
				</div>
				<div className="question-card-foot">
					<Button variant="text" type="button" className="question-card-key" aria-label="Turn back to the question"
						onClick={() => turn.toFront()}>Back to the question {turnIcon}</Button>
				</div>
			</section>}
		</div>
	</div>;
}

/** "How sure?" as you'd mark it on paper: three words, and a pencil ring goes around yours (Jon, 2027-01-02: "On the card").
 * A radio group, so keys and screen readers get three plain choices (W3C: seven or fewer choices are options, not a slider).
 * Sliding a finger across the words picks as it passes. */
function SurePicker({ sure, onSure }: { sure?: SureLevel; onSure: (level: SureLevel) => void }) {
	const wordsRef = useRef<HTMLDivElement>(null);
	const sliding = useRef(false);
	const at = (x: number) => [...wordsRef.current?.querySelectorAll('label') ?? []].findIndex((label) => {
		const box = label.getBoundingClientRect();
		return x >= box.left && x <= box.right;
	});
	const pickAt = (x: number) => {
		const index = at(x);
		if (index >= 0 && index !== sure) onSure(index as SureLevel);
	};
	return <fieldset className="question-card-sure">
		<legend className="sr-only">How sure are you?</legend>
		<div ref={wordsRef} className="question-card-sure-words"
			onPointerDown={(event) => { sliding.current = true; event.currentTarget.setPointerCapture(event.pointerId); pickAt(event.clientX); }}
			onPointerMove={(event) => { if (sliding.current) pickAt(event.clientX); }}
			onPointerUp={() => { sliding.current = false; }}
			onPointerCancel={() => { sliding.current = false; }}>
			{sureWords.map((word, index) => <label key={word} className="question-card-sure-word" data-on={sure === index || undefined}>
				<input type="radio" name="question-card-sure" value={index} checked={sure === index}
					onChange={() => onSure(index as SureLevel)} />
				{word}{ring}
			</label>)}
		</div>
	</fieldset>;
}

const TURN_MS = 480;
/** Emil's on-screen curve, cubic-bezier(0.77, 0, 0.175, 1), solved for x. */
function easeInOut(t: number) {
	const curve = (a: number, b: number, s: number) => 3 * a * s * (1 - s) ** 2 + 3 * b * s * s * (1 - s) + s ** 3;
	let low = 0, high = 1, s = t;
	for (let step = 0; step < 24; step += 1) {
		s = (low + high) / 2;
		if (curve(0.77, 0.175, s) < t) low = s; else high = s;
	}
	return curve(0, 1, s);
}

/** Turns the card by one angle, 0 for the question and 180 for the hint. Written straight to the elements, never through
 * React state, so a drag never waits on a render (Emil: no state per move). */
function useCardTurn(cardRef: React.RefObject<HTMLDivElement | null>, hasBack: boolean, askHint: () => void) {
	const state = useRef({ angle: 0, target: 0, frame: 0, held: false });
	const api = useRef({ toBack: () => {}, toFront: () => {} });
	const askRef = useRef(askHint);
	askRef.current = askHint;
	useEffect(() => {
		const card = cardRef.current;
		if (!card) return;
		const inner = card.querySelector<HTMLElement>('.question-card-inner')!;
		const bed = card.querySelector<HTMLElement>('.question-card-bed')!;
		const reduced = matchMedia('(prefers-reduced-motion: reduce)');
		const s = state.current;
		const faces = () => ({ front: card.querySelector<HTMLElement>('.question-card-front'), back: card.querySelector<HTMLElement>('.question-card-back') });
		const render = () => {
			const a = s.angle;
			card.toggleAttribute('data-back', a >= 90);
			if (reduced.matches) { inner.style.transform = ''; bed.style.transform = ''; return; }
			const radians = (Math.min(Math.max(a, 0), 180) * Math.PI) / 180;
			const lift = Math.min(Math.sin(radians) + (s.held ? 0.35 : 0), 1);
			const scale = 1 + 0.03 * lift;
			inner.style.transform = `scale(${scale}) rotateY(${a}deg)`;
			bed.style.transform = `translateY(${lift * 6}px) scaleX(${Math.max(Math.abs(Math.cos(radians)), 0.04)}) scale(${scale})`;
			bed.style.setProperty('--lift', String(lift));
		};
		const stop = () => { cancelAnimationFrame(s.frame); s.frame = 0; };
		const settleFaces = (toBack: boolean) => {
			const { front, back } = faces();
			if (front) front.inert = toBack;
			if (back) back.inert = !toBack;
		};
		const tweenTo = (target: number) => {
			stop();
			const from = s.angle, distance = Math.abs(target - from);
			if (!distance) { render(); return; }
			const duration = reduced.matches ? 0 : TURN_MS * Math.max(distance / 180, 0.4);
			const start = performance.now();
			const step = (now: number) => {
				const progress = duration ? Math.min((now - start) / duration, 1) : 1;
				s.angle = from + (target - from) * easeInOut(progress);
				render();
				s.frame = progress < 1 ? requestAnimationFrame(step) : 0;
			};
			s.frame = requestAnimationFrame(step);
		};
		const springTo = (target: number, velocity: number, bounce: number) => {
			stop();
			const omega = (2 * Math.PI) / 0.5, zeta = 1 - bounce;
			let v = velocity, last = performance.now();
			const step = (now: number) => {
				let dt = Math.min((now - last) / 1000, 1 / 30);
				last = now;
				while (dt > 0) {
					const h = Math.min(dt, 1 / 240);
					v += (-omega * omega * (s.angle - target) - 2 * zeta * omega * v) * h;
					s.angle += v * h;
					dt -= h;
				}
				render();
				if (Math.abs(s.angle - target) < 0.2 && Math.abs(v) < 4) { s.angle = target; render(); s.frame = 0; return; }
				s.frame = requestAnimationFrame(step);
			};
			s.frame = requestAnimationFrame(step);
		};
		const focusFace = (toBack: boolean) => {
			const { front, back } = faces();
			requestAnimationFrame(() => (toBack ? back : front?.querySelector<HTMLElement>('.question-card-key'))?.focus({ preventScroll: true }));
		};
		const turnTo = (toBack: boolean, how: 'press' | { velocity: number; changed: boolean }) => {
			s.target = toBack ? 180 : 0;
			if (toBack && !card.querySelector('.question-card-back')) askRef.current();
			settleFaces(toBack);
			if (how === 'press') tweenTo(s.target);
			else springTo(s.target, how.velocity, how.changed ? 0.22 : 0);
			if (how === 'press' || how.changed) focusFace(toBack);
		};
		api.current = { toBack: () => turnTo(true, 'press'), toFront: () => turnTo(false, 'press') };
		settleFaces(s.target === 180);
		render();

		let start: { x: number; angle: number; moved: boolean; width: number } | undefined;
		let last = { t: 0, v: 0, x: 0 };
		const down = (event: PointerEvent) => {
			if (event.button !== 0 || reduced.matches || !card.hasAttribute('data-turns')) return;
			if ((event.target as Element).closest('button, input, label, a, .question-card-sure')) return;
			stop();
			start = { x: event.clientX, angle: s.angle, moved: false, width: card.offsetWidth };
			last = { t: performance.now(), v: 0, x: event.clientX };
		};
		const move = (event: PointerEvent) => {
			if (!start) return;
			const dx = event.clientX - start.x;
			if (!start.moved) {
				if (Math.abs(dx) < 6) return;
				start.moved = true;
				card.setPointerCapture(event.pointerId);
				s.held = true;
			}
			// 1:1: the card is the finger. Past either face it gives way a fifth as much (rubber band).
			let angle = start.angle - (dx / start.width) * 180;
			if (angle < 0) angle *= 0.2; else if (angle > 180) angle = 180 + (angle - 180) * 0.2;
			s.angle = angle;
			render();
			const now = performance.now();
			last = { t: now, v: ((-(event.clientX - last.x) / start.width) * 180) / (Math.max(now - last.t, 8) / 1000), x: event.clientX };
		};
		const release = (event: PointerEvent) => {
			if (!start) return;
			const from = start;
			start = undefined;
			s.held = false;
			if (!from.moved) { render(); return; }
			const cancelled = event.type === 'pointercancel';
			const velocity = cancelled || performance.now() - last.t > 50 ? 0 : last.v;
			const fromBack = from.angle >= 90;
			const toBack = cancelled ? fromBack : Math.abs(velocity) > 360 ? velocity > 0 : s.angle >= 90;
			turnTo(toBack, { velocity, changed: toBack !== fromBack });
		};
		card.addEventListener('pointerdown', down);
		card.addEventListener('pointermove', move);
		card.addEventListener('pointerup', release);
		card.addEventListener('pointercancel', release);
		return () => {
			stop();
			card.removeEventListener('pointerdown', down);
			card.removeEventListener('pointermove', move);
			card.removeEventListener('pointerup', release);
			card.removeEventListener('pointercancel', release);
		};
	}, [cardRef]);
	// The back arrives after the first press: keep the faces' reach in step with the side that shows.
	useEffect(() => {
		const card = cardRef.current;
		const back = card?.querySelector<HTMLElement>('.question-card-back');
		if (back) back.inert = state.current.target !== 180;
	}, [cardRef, hasBack]);
	return { toBack: () => api.current.toBack(), toFront: () => api.current.toFront() };
}
