import { appConfig } from '../config/app.config.ts';
import { readBrowserStorage, writeBrowserStorage } from './client/browser-storage.ts';

export type Appearance = 'light' | 'dark';
/** What the learner picks in Settings. System follows the device, and stays a real choice once made
 * (UX dogfood item 9: a dark on/off switch had no way back to following the system). */
export type AppearancePick = Appearance | 'system';
export const appearancePicks = ['light', 'dark', 'system'] as const satisfies readonly AppearancePick[];

const paperLight = '#fffcf0';
const paperDark = '#100f0f';
const revealMs = 300;

function storedAppearance(): Appearance | null {
	const value = readBrowserStorage(appConfig.themeStorageKey).value;
	if (value === 'light' || value === 'dark') return value;
	return null;
}

/** Light or dark when the learner pinned one; the page keeps it even when storage is blocked. */
function pinnedAppearance(): Appearance | null {
	const theme = document.documentElement.dataset.theme;
	return storedAppearance() ?? (theme === 'light' || theme === 'dark' ? theme : null);
}

function resolvedAppearance(): Appearance {
	return pinnedAppearance() ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
}

export function chosenAppearance(): AppearancePick {
	return pinnedAppearance() ?? 'system';
}

/** Handwriting (Tegaki) learns that its ink changed from a transition of its own, on an element nobody sees, so that one runs. */
function withoutColorTransitions(apply: () => void) {
	const style = document.createElement('style');
	style.textContent =
		'*:not(.theme-icon,[data-tegaki="sentinel"]),*::before,*::after{transition:none !important}';
	document.head.append(style);
	apply();
	void document.body.offsetHeight;
	requestAnimationFrame(() => {
		requestAnimationFrame(() => style.remove());
	});
}

function setThemeColor(appearance: Appearance) {
	document
		.querySelector('#theme-color')
		?.setAttribute('content', appearance === 'dark' ? paperDark : paperLight);
}

function applyAppearance(appearance: AppearancePick) {
	if (appearance === 'system') delete document.documentElement.dataset.theme;
	else document.documentElement.dataset.theme = appearance;
	writeBrowserStorage(appConfig.themeStorageKey, appearance);
	setThemeColor(resolvedAppearance());
}

function revealFrom(button: HTMLElement) {
	const { top, left, width, height } = button.getBoundingClientRect();
	const x = left + width / 2;
	const y = top + height / 2;
	const maxRadius = Math.hypot(
		Math.max(x, window.innerWidth - x),
		Math.max(y, window.innerHeight - y),
	);
	document.documentElement.animate(
		{
			clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${maxRadius}px at ${x}px ${y}px)`],
		},
		{
			duration: revealMs,
			easing: 'ease-in-out',
			pseudoElement: '::view-transition-new(root)',
		},
	);
}

export function watchSystemAppearance() {
	const preference = window.matchMedia('(prefers-color-scheme: dark)');
	const sync = () => {
		if (pinnedAppearance()) return;
		withoutColorTransitions(() => setThemeColor(resolvedAppearance()));
	};
	preference.addEventListener('change', sync);
	return () => preference.removeEventListener('change', sync);
}

/** Applies a pick. When the page's colours change, they reveal outward from the control that was pressed. */
export async function setAppearance(appearance: AppearancePick, from: HTMLElement) {
	const before = resolvedAppearance();
	const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	const startViewTransition = document.startViewTransition?.bind(document);
	const apply = () => withoutColorTransitions(() => applyAppearance(appearance));

	if (reduceMotion || !startViewTransition) {
		apply();
		return;
	}
	const transition = startViewTransition(apply);
	await transition.ready;
	if (resolvedAppearance() !== before) revealFrom(from);
}
