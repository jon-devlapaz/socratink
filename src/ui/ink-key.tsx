import type { ReactNode } from 'react';
import { GlassActionButton } from '@/components/liquid-glass/glass-action-button';

/** The liquid ink key: Liquid Glass UI's action button (MIT, vendored in components/liquid-glass), tinted with
 * house ink. For one async commit per screen that opens or keeps something: its arrow is a droplet that melts
 * into the key on press and stays. `onAction` throws when the work did not happen, so the droplet splits off
 * again and the key says "Try again". Not for instant navigation or a repeated Send. */
export function InkKey({ children, pendingLabel, successLabel, onAction, className = '' }: {
	children: ReactNode; pendingLabel: string; successLabel: string; onAction: () => Promise<void>; className?: string;
}) {
	return (
		<GlassActionButton material="tinted" size="lg" className={`ink-key ${className}`}
			pendingLabel={pendingLabel} successLabel={successLabel} errorLabel="Try again" onAction={onAction}>
			{children}
		</GlassActionButton>
	);
}
