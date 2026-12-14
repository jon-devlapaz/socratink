import type { ReactNode } from 'react';
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button';
import type { GlassOptics } from '@/components/liquid-glass/glass-layer';

/** No studio light (Jon 2026-12-14: "still looks glassy... like the ink in socratink landing page"). The glass keeps
 * the key's shape and the droplet that melts in; `#socratink-ink` paints the pigment (buttons.css). */
const unlit: GlassOptics = {
	light: 0, rim: 0, bevel: 0, fresnel: 0, inner: 0, reflection: 0, caustic: 0, cursorLight: false, shadow: 0,
};

/** The landing page's ink finish (socratink-landing-page src/lib/ink/finish.ts, INK_LIGHT) in SVG: uneven pigment
 * and paper tooth, not a reflection of a light. Paper shows through a cloudy wash that thins towards the top, the
 * edge bleeds into the paper, and fine tooth grains the whole drop. */
/** The wash: paper shows most at the top, as the landing drop thins where the light side meets the paper. */
const wash = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1" preserveAspectRatio="none"><linearGradient id="w" x1="0.3" y1="0" x2="0.5" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0.42"/><stop offset="0.6" stop-color="#fff" stop-opacity="0.1"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient><rect width="1" height="1" fill="url(#w)"/></svg>')}`;

function InkFinish() {
	return (
		<svg aria-hidden width="0" height="0" className="ink-finish">
			<defs>
				<filter id="socratink-ink" x="-5%" y="-10%" width="110%" height="120%" colorInterpolationFilters="sRGB">
					<feGaussianBlur in="SourceGraphic" stdDeviation="0.7" result="drop" />
					<feTurbulence type="fractalNoise" baseFrequency="0.014 0.024" numOctaves="3" seed="7" result="cloudNoise" />
					<feColorMatrix in="cloudNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.5 0 0 0 -0.17" result="cloud" />
					<feTurbulence type="fractalNoise" baseFrequency="1.1" numOctaves="1" seed="11" result="toothNoise" />
					<feColorMatrix in="toothNoise" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0.2 0 0 0 -0.06" result="tooth" />
					<feImage href={wash} preserveAspectRatio="none" result="wash" />
					<feMorphology in="SourceAlpha" operator="erode" radius="2.2" result="core" />
					<feGaussianBlur in="core" stdDeviation="2.6" result="softCore" />
					<feComposite in="SourceAlpha" in2="softCore" operator="out" result="rimMask" />
					<feColorMatrix in="rimMask" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 0.5 0" result="bleed" />
					<feMerge result="paperAlpha">
						<feMergeNode in="cloud" />
						<feMergeNode in="tooth" />
						<feMergeNode in="wash" />
						<feMergeNode in="bleed" />
					</feMerge>
					<feFlood className="ink-finish-paper" result="paper" />
					<feComposite in="paper" in2="paperAlpha" operator="in" result="paperTint" />
					<feComposite in="paperTint" in2="drop" operator="in" result="showing" />
					<feMerge>
						<feMergeNode in="drop" />
						<feMergeNode in="showing" />
					</feMerge>
				</filter>
			</defs>
		</svg>
	);
}

/** The liquid ink key: Liquid Glass UI's action button (MIT, vendored in components/liquid-glass), unlit, finished
 * as the landing page's ink. For one async commit per screen that opens or keeps something: its arrow is a droplet
 * that melts into the key on press and stays. `onAction` throws when the work did not happen, so the droplet splits
 * off again and the key says "Try again". Not for instant navigation or a repeated Send. */
export function InkKey({ children, pendingLabel, successLabel, onAction, className = '' }: {
	children: ReactNode; pendingLabel: string; successLabel: string; onAction: () => Promise<void>; className?: string;
}) {
	return (
		<>
			<InkFinish />
			<GlassActionButton material="tinted" size="lg" optics={unlit} className={`ink-key ${className}`}
				pendingLabel={pendingLabel} successLabel={successLabel} errorLabel="Try again" onAction={onAction}>
				{children}
			</GlassActionButton>
		</>
	);
}
