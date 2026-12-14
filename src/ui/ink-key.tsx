import type { ReactNode } from 'react';
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button';
import type { GlassOptics } from '@/components/liquid-glass/glass-layer';

/** Matte ink (Jon 2026-12-14: "too glass like... more liquid ink"): a flat ink face with a faint rim, no shine,
 * no caustic, a short shadow. The liquid stays in the motion: the droplet still melts into the key. */
const matteInk: GlassOptics = {
	light: 0.35, rim: 0.45, bevel: 0.6, fresnel: 0.15, inner: 0.35, reflection: 0, caustic: 0,
	cursorLight: false, shadow: 0.45, shadowSoftness: 0.7, shadowOffset: 0.6,
};

/** The liquid ink key: Liquid Glass UI's action button (MIT, vendored in components/liquid-glass), in matte house ink.
 * For one async commit per screen that opens or keeps something: its arrow is a droplet that melts
 * into the key on press and stays. `onAction` throws when the work did not happen, so the droplet splits off
 * again and the key says "Try again". Not for instant navigation or a repeated Send. */
export function InkKey({ children, pendingLabel, successLabel, onAction, className = '' }: {
	children: ReactNode; pendingLabel: string; successLabel: string; onAction: () => Promise<void>; className?: string;
}) {
	return (
		<GlassActionButton material="tinted" size="lg" optics={matteInk} className={`ink-key ${className}`}
			pendingLabel={pendingLabel} successLabel={successLabel} errorLabel="Try again" onAction={onAction}>
			{children}
		</GlassActionButton>
	);
}
