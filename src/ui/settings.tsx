import { lazy, Suspense, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { useGlassOk } from '@/components/ui/glass-ok';

const GlassLens = lazy(() => import('@/components/liquid-glass/glass-lens').then((m) => ({ default: m.GlassLens })));
import type { mountSoundCues } from './sound-cues.ts';
import { initTypeSize, setTypeSize, typeSizes, type TypeSize } from './type-size.ts';
import { appearancePicks, chosenAppearance, setAppearance, type AppearancePick } from './theme.ts';
import { keepDraftsForSignIn } from './client/chat-draft.ts';
import { chooseTutor, chosenTutor } from './client/tutor-choice.ts';
import type { Tutor } from '../config/chat-model.ts';

type SettingsProps = {
	open: boolean;
	registered: boolean;
	/** Two tutors are set up side by side: show the pick. */
	tutorChoice?: boolean;
	sound?: ReturnType<typeof mountSoundCues>;
	onClose: () => void;
	onCloseFocus: () => void;
};

/** Every setting in one place: a sheet from the bottom on a phone, a card in the middle on a wide screen. */
export function SettingsDialog({ open, registered, tutorChoice, sound, onClose, onCloseFocus }: SettingsProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent
				id="settings-dialog"
				onOpenAutoFocus={(event) => {
					// Start on Done, not the drag bar, so a keyboard lands somewhere that reads well.
					event.preventDefault();
					document.querySelector<HTMLElement>('#settings-close')?.focus();
				}}
				onCloseAutoFocus={(event) => {
					event.preventDefault();
					onCloseFocus();
				}}
			>
				<DrawerGrab onClose={onClose} />
				<div className="settings-head">
					<DialogTitle>Settings</DialogTitle>
					<Button id="settings-close" type="button" variant="secondary" onClick={onClose}>
						Done
					</Button>
				</div>
				<DialogDescription className="sr-only">Appearance, text size, sound and your account.</DialogDescription>
				<SettingsRows registered={registered} tutorChoice={tutorChoice} sound={sound} />
			</DialogContent>
		</Dialog>
	);
}

/** On a phone, drag the bar down to dismiss: past a quarter of the drawer, or a quick flick, closes it;
 * anything less springs back. A tap closes it too. */
function DrawerGrab({ onClose }: { onClose: () => void }) {
	const drag = useRef<{ startY: number; lastY: number; lastTime: number; velocity: number; moved: boolean }>(null);
	const dragged = useRef(false);
	const drawer = (event: PointerEvent<HTMLElement>) => event.currentTarget.closest<HTMLElement>('#settings-dialog');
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
			className="settings-grab"
			aria-label="Close settings"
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

function SettingsRows({ registered, tutorChoice, sound }: Pick<SettingsProps, 'registered' | 'tutorChoice' | 'sound'>) {
	const [soundOn, setSoundOn] = useState(sound?.enabled ?? false);
	return (
		<div className="settings-groups">
		<ul className="settings-rows" aria-label="Display">
			<li>
				<span className="settings-label" id="appearance-heading">Appearance</span>
				<AppearanceControl />
			</li>
			<li>
				<span className="settings-label" id="type-size-heading">Text size</span>
				<TypeSizeControl />
			</li>
		</ul>
		<ul className="settings-rows" aria-label="Sound">
			<li>
				<span className="settings-label" aria-hidden="true">Sound</span>
				<button
					id="sound-toggle"
					className="settings-switch"
					type="button"
					aria-pressed={soundOn}
					onClick={(event) => {
						if (sound) setSoundOn(sound.toggle(event.nativeEvent));
					}}
				>
					<span id="sound-label" className="sr-only">{soundOn ? 'Sound: on' : 'Sound: off'}</span>
				</button>
			</li>
		</ul>
		{tutorChoice && (
			<ul className="settings-rows" aria-label="Tutor">
				<li>
					<span className="settings-label" id="tutor-heading">Tutor</span>
					<TutorControl />
				</li>
				<li className="settings-note" id="tutor-note">Two tutors on trial. Try each, then say which helped more in Feedback.</li>
			</ul>
		)}
		<ul className="settings-rows" aria-label="Account">
			<li>
				<span className="settings-label">{registered ? 'Signed in' : 'Guest'}</span>
				<Button asChild variant="secondary">
					<a id="auth-link" className="settings-account" href={registered ? '/api/session/logout' : '/login.html'}
						onClick={registered ? undefined : keepDraftsForSignIn}>
						<span id="auth-link-label">{registered ? 'Sign out' : 'Sign in'}</span>
					</a>
				</Button>
			</li>
		</ul>
		</div>
	);
}

const typeSizeCaption = { small: 'Small', medium: 'Medium', big: 'Big' } satisfies Record<TypeSize, string>;
const tutorCaption = { a: 'A', b: 'B' } satisfies Record<Tutor, string>;
const appearanceCaption = { light: 'Light', dark: 'Dark', system: 'System' } satisfies Record<AppearancePick, string>;

function AppearanceControl() {
	const [pick, setPick] = useState<AppearancePick>(chosenAppearance);
	return <Segmented id="appearance" labelledBy="appearance-heading" options={appearancePicks} captions={appearanceCaption}
		value={pick} onPick={(option, from) => { setPick(option); void setAppearance(option, from); }} />;
}

function TypeSizeControl() {
	const [size, setSize] = useState<TypeSize>(initTypeSize);
	return <Segmented id="type-size" labelledBy="type-size-heading" options={typeSizes} captions={typeSizeCaption}
		value={size} onPick={(option) => { setTypeSize(option); setSize(option); }} />;
}

/** Two tutors side by side: the letters say nothing about which is which, so an opinion stays blind. */
function TutorControl() {
	const [tutor, setTutor] = useState<Tutor>(chosenTutor);
	return <Segmented id="tutor-choice" labelledBy="tutor-heading" describedBy="tutor-note" options={tutors} captions={tutorCaption}
		value={tutor} onPick={(option) => { chooseTutor(option); setTutor(option); }} />;
}

const tutors = ['a', 'b'] as const satisfies readonly Tutor[];

/** After the Segmented control on designs.here (free licence): a well with a raised thumb that slides to the pick. */
function Segmented<Option extends string>({ id, labelledBy, describedBy, options, captions, value, onPick }: {
	id: string; labelledBy: string; describedBy?: string; options: readonly Option[]; captions: Record<Option, string>;
	value: Option; onPick: (option: Option, from: HTMLElement) => void;
}) {
	const group = useRef<HTMLDivElement>(null);
	const moved = useRef(false);
	// With GPU glass, the pick is an ink lens that travels to the new pick (vendored Liquid Glass UI);
	// without it, or with reduced motion, the CSS thumb below stays.
	const glass = useGlassOk() && !matchMedia('(prefers-reduced-motion: reduce)').matches;
	useLayoutEffect(() => {
		const element = group.current;
		if (!element) return;
		const place = (animate: boolean) => {
			const picked = element.querySelector<HTMLElement>('[aria-checked="true"]');
			if (!picked) return;
			element.toggleAttribute('data-still', !animate);
			element.style.setProperty('--seg-left', `${picked.offsetLeft}px`);
			element.style.setProperty('--seg-width', `${picked.offsetWidth}px`);
			element.setAttribute('data-ready', '');
		};
		place(moved.current);
		const watcher = new ResizeObserver(() => place(false));
		watcher.observe(element);
		return () => watcher.disconnect();
	}, [value]);
	return (
		<div ref={group} className="segmented" id={id} role="radiogroup" aria-labelledby={labelledBy} aria-describedby={describedBy}
			data-glass-host={glass ? '' : undefined}>
			{glass && <Suspense fallback={null}><GlassLens value={value} /></Suspense>}
			{options.map((option) => (
				<button key={option} type="button" role="radio" aria-checked={option === value}
					onClick={(event) => { moved.current = true; onPick(option, event.currentTarget); }}>
					{glass && option === value && <span aria-hidden="true" data-glass-highlight="" className="segmented-lens" />}
					<span className="segmented-caption">{captions[option]}</span>
				</button>
			))}
		</div>
	);
}
