import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { Context, MiddlewareHandler } from 'hono';
import {
	sessionUsesSecureCookie,
	type SessionEnvironment,
} from '../config/session.ts';
import { guestCardGrace, guestTurnLimit } from '../config/guest-turns.ts';
import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { readSession } from './session.ts';
import type { AuthDb } from './auth-db.ts';

const guestTurnsCookieName = 'socratink-guest-turns';
export { guestTurnLimit } from '../config/guest-turns.ts';
export const guestTurnsHeader = 'X-Socratink-Guest-Turns';

export const guestTurnLimitError = {
	type: 'guest_turn_limit',
	message: 'Sign in to continue this conversation.',
} as const;

// Past the limit with card grace left (#185): only an open card's answers go through.
export const guestCardOnlyError = {
	type: 'guest_card_only',
	message: 'Sign in to continue this conversation. You can still answer an open question.',
} as const;

async function readGuestTurnCount(
	context: Context,
	secret: string,
): Promise<number> {
	const raw = await getSignedCookie(context, secret, guestTurnsCookieName);
	if (!raw) return 0;
	const parsed = Number(raw);
	return Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
}

export function clearGuestTurns(
	context: Context,
	environment: SessionEnvironment = {},
): void {
	deleteCookie(context, guestTurnsCookieName, {
		path: '/',
		secure: sessionUsesSecureCookie(environment),
	});
}

// A card answer, or its Hint or I don't know. The shape is trusted: the cookie
// already makes the limit a nudge, not abuse control.
function isCardSend(message: unknown): boolean {
	if (typeof message !== 'object' || message === null) return false;
	const { body, cardHelp } = message as { body?: unknown; cardHelp?: unknown };
	return cardHelp !== undefined || (typeof body === 'string' && body.startsWith(questionnaireAnswerPrefix));
}

export function guestTurnGateMiddleware(options: {
	secret: string;
	authDb: AuthDb;
}): MiddlewareHandler {
	return async (context, next) => {
		if (context.req.method !== 'POST') return next();
		if (context.req.path.endsWith('/abort')) return next();

		const session = await readSession(context, options.secret, options.authDb);
		if (!session || session.kind === 'registered') return next();

		const count = await readGuestTurnCount(context, options.secret);
		if (count >= guestTurnLimit) {
			const graceLeft = count < guestTurnLimit + guestCardGrace;
			if (!graceLeft) return context.json({ error: guestTurnLimitError }, 403);
			if (!isCardSend(await context.req.json().catch(() => null))) {
				return context.json({ error: guestCardOnlyError }, 403);
			}
		}

		await next();
		// Only a send the tutor admitted is a turn. A busy, invalid or failed
		// send leaves the allowance as it was (#124).
		if (context.res.status !== 202) return;
		const updated = count + 1;
		await setSignedCookie(context, guestTurnsCookieName, String(updated), options.secret, {
			path: '/',
			httpOnly: true,
			sameSite: 'Lax',
			secure: sessionUsesSecureCookie(process.env),
		});
		context.header(guestTurnsHeader, String(updated));
	};
}
