import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { AuthProviders } from './session.ts';
import { keepDraftsForSignIn } from './client/chat-draft.ts';

export type GateReason = 'typed' | 'reply-failed' | 'answer-not-sent' | 'card-still-open';

const gateMessage: Record<GateReason, string> = {
	typed: 'You’ve used your guest turns. Sign in to keep learning and to see your History on any device.',
	'reply-failed': 'Socratink could not reply, and you’ve used your guest turns. Sign in to try it again and to see your History on any device.',
	'answer-not-sent': 'You’ve used your guest turns, so your last answer wasn’t sent. Sign in to try it again and to see your History on any device.',
	'card-still-open': 'That wasn’t sent, but you can still answer this question. Sign in to keep learning and to see your History on any device.',
};

export function AuthGateCard({ providers, reason = 'typed' }: { providers: AuthProviders; reason?: GateReason }) {
	return (
		<Card className="chat-gate-card gap-0 rounded-none border-x-0 shadow-none" role="status" aria-live="polite">
			<p className="chat-gate-message">{gateMessage[reason]}</p>
			<div className="chat-gate-actions">
				{providers.google && <Button asChild variant="outline" className="chat-gate-btn chat-gate-google">
					<a href="/api/auth/google/login" onClick={() => keepDraftsForSignIn()}>Continue with Google</a>
				</Button>}
				{providers.github && <Button asChild variant="outline" className="chat-gate-btn chat-gate-github">
					<a href="/api/auth/github/login" onClick={() => keepDraftsForSignIn()}>Continue with GitHub</a>
				</Button>}
			</div>
		</Card>
	);
}
