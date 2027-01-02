import { useLayoutEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { DrawerGrab } from './drawer.tsx';

import { initTypeSize, setTypeSize, typeSizes, type TypeSize } from './type-size.ts';
import { appearancePicks, chosenAppearance, setAppearance, type AppearancePick } from './theme.ts';
import { keepDraftsForSignIn } from './client/chat-draft.ts';
import { chooseTutor, chosenTutor, tutorName, tutorPickUnlocked } from './tutor-pick.ts';
import type { Tutor } from '../config/chat-model.ts';

type SettingsProps = {
	open: boolean;
	registered: boolean;
	/** Tutor "a" and "b" model ids when the server offers both; the pick shows only after ?models=1. */
	tutorModels?: readonly [string, string];
	/** Clears a guest's work from this browser. Only a guest has it. */
	onForget?: () => Promise<void>;
	/** Opens Feedback in Settings' place. Only when the server takes feedback. */
	onFeedback?: () => void;
	onClose: () => void;
	onCloseFocus: () => void;
};

/** Every setting in one place: a sheet from the bottom on a phone, a card in the middle on a wide screen. */
export function SettingsDialog({ open, registered, tutorModels, onForget, onFeedback, onClose, onCloseFocus }: SettingsProps) {
	return (
		<Dialog open={open} onOpenChange={(value) => { if (!value) onClose(); }}>
			<DialogContent
				id="settings-dialog"
				className="drawer-dialog"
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
				<DrawerGrab label="Close settings" onClose={onClose} />
				<div className="sheet-head settings-head">
					<DialogTitle>Settings</DialogTitle>
					<Button id="settings-close" type="button" variant="tint" onClick={onClose}>
						Done
					</Button>
				</div>
				<DialogDescription className="sr-only">Appearance, text size, feedback and your account.</DialogDescription>
				<SettingsRows registered={registered} tutorModels={tutorModels} onForget={onForget} onFeedback={onFeedback} />
			</DialogContent>
		</Dialog>
	);
}

function SettingsRows({ registered, tutorModels, onForget, onFeedback }: Pick<SettingsProps, 'registered' | 'tutorModels' | 'onForget' | 'onFeedback'>) {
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
		{tutorModels && tutorPickUnlocked() && (
			<ul className="settings-rows" aria-label="Tutor">
				<li>
					<span className="settings-label" id="tutor-choice-heading">Tutor</span>
					<TutorControl models={tutorModels} />
				</li>
			</ul>
		)}
		{onFeedback && (
			<ul className="settings-rows" aria-label="Feedback">
				<li>
					<span className="settings-label">Feedback</span>
					<Button id="feedback-trigger" type="button" variant="tint" className="settings-account" aria-label="Send feedback" aria-haspopup="dialog" onClick={onFeedback}>
						Send
					</Button>
				</li>
			</ul>
		)}
		<ul className="settings-rows" aria-label="Account">
			<li>
				<span className="settings-label">{registered ? 'Signed in' : 'Guest'}</span>
				<Button asChild variant={registered ? 'tint' : 'ink'}>
					<a id="auth-link" className="settings-account" href={registered ? '/api/session/logout' : '/login.html'}
						onClick={registered ? undefined : () => keepDraftsForSignIn('settings')}>
						<span id="auth-link-label">{registered ? 'Sign out' : 'Sign in'}</span>
					</a>
				</Button>
			</li>
			{onForget && <li><ForgetGuest onForget={onForget} /></li>}
		</ul>
		</div>
	);
}

/** A guest's work stays in this browser for weeks (guestSessionMaxAge), so on a shared computer they need a way to take it
 * with them. It asks once, in place. */
function ForgetGuest({ onForget }: { onForget: () => Promise<void> }) {
	/** `kept`: the learner looked and kept it, so the key they pressed has focus again. */
	const [step, setStep] = useState<'closed' | 'asking' | 'clearing' | 'failed' | 'kept'>('closed');
	if (step === 'closed' || step === 'kept') return (
		<Button id="forget-guest" type="button" variant="text" size="sm" data-tone="danger" autoFocus={step === 'kept'} onClick={() => setStep('asking')}>
			Clear my work from this browser
		</Button>
	);
	const clearing = step === 'clearing';
	return (
		<div className="settings-forget" role="group" aria-labelledby="forget-guest-warning">
			<p id="forget-guest-warning">You can’t get it back. Sign in first to keep it.</p>
			{step === 'failed' && <p className="settings-forget-failed" role="alert">That did not clear. Check your connection and try again.</p>}
			<div className="start-over-actions">
				<Button type="button" variant="tint" autoFocus aria-describedby="forget-guest-warning" onClick={() => { if (!clearing) setStep('kept'); }}>
					Keep my work
				</Button>
				<Button id="forget-guest-confirm" type="button" variant="tint" data-tone="danger" aria-busy={clearing} onClick={() => {
					if (clearing) return;
					setStep('clearing');
					onForget().catch(() => setStep('failed'));
				}}>
					Clear my work
				</Button>
			</div>
		</div>
	);
}

const typeSizeCaption = { small: 'Small', medium: 'Medium', big: 'Big' } satisfies Record<TypeSize, string>;
const appearanceCaption = { light: 'Light', dark: 'Dark', system: 'System' } satisfies Record<AppearancePick, string>;

function AppearanceControl() {
	const [pick, setPick] = useState<AppearancePick>(chosenAppearance);
	return <Segmented id="appearance" labelledBy="appearance-heading" options={appearancePicks} captions={appearanceCaption}
		value={pick} onPick={(option, from) => { setPick(option); void setAppearance(option, from); }} />;
}

const tutors = ['a', 'b'] as const satisfies readonly Tutor[];

/** Jon's model pick (2026-12-15): each later message, placement answer and grade goes to the picked tutor. */
function TutorControl({ models }: { models: readonly [string, string] }) {
	const [tutor, setTutor] = useState<Tutor>(() => chosenTutor() ?? 'a');
	return <Segmented id="tutor-choice" labelledBy="tutor-choice-heading" options={tutors}
		captions={{ a: tutorName(models[0]), b: tutorName(models[1]) }}
		value={tutor} onPick={(option) => { chooseTutor(option); setTutor(option); }} />;
}

function TypeSizeControl() {
	const [size, setSize] = useState<TypeSize>(initTypeSize);
	return <Segmented id="type-size" labelledBy="type-size-heading" options={typeSizes} captions={typeSizeCaption}
		value={size} onPick={(option) => { setTypeSize(option); setSize(option); }} />;
}

/** After the Segmented control on designs.here (free licence): a well with a raised thumb that slides to the pick. */
function Segmented<Option extends string>({ id, labelledBy, options, captions, value, onPick }: {
	id: string; labelledBy: string; options: readonly Option[]; captions: Record<Option, string>;
	value: Option; onPick: (option: Option, from: HTMLElement) => void;
}) {
	const group = useRef<HTMLDivElement>(null);
	const moved = useRef(false);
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
		<div ref={group} className="segmented" id={id} role="radiogroup" aria-labelledby={labelledBy}>
			{options.map((option) => (
				<button key={option} type="button" role="radio" aria-checked={option === value}
					onClick={(event) => { moved.current = true; onPick(option, event.currentTarget); }}>
					<span className="segmented-caption">{captions[option]}</span>
				</button>
			))}
		</div>
	);
}
