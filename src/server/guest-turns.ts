import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { Context, MiddlewareHandler } from 'hono';
import {
	sessionUsesSecureCookie,
	type SessionEnvironment,
} from '../config/session.ts';
import { appConfig } from '../config/app.config.ts';
import { guestCardGrace, guestTurnLimit, guestTurnsHeader } from '../config/guest-turns.ts';
import { questionnaireAnswerPrefix } from '../questionnaire.ts';
import { readSession } from './session.ts';
import type { AuthDb } from './auth-db.ts';

const guestTurnsCookieName = 'socratink-guest-turns';
export { guestTurnLimit, guestTurnsHeader } from '../config/guest-turns.ts';

export const guestTurnLimitError = {
	type: 'guest_turn_limit',
	message: 'Sign in to continue this conversation.',
} as const;

// Past the limit with card grace left (#185): only an open card's answers go through.
export const guestCardOnlyError = {
	type: 'guest_card_only',
	message: 'Sign in to continue this conversation.',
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

/** The conversation itself, not its map, journal, opening or events. */
function isConversationPath(path: string): boolean {
	return /^\/[^/]+$/.test(path.slice(appConfig.chatAgentPath.length));
}

export function guestTurnGateMiddleware(options: {
	secret: string;
	authDb: AuthDb;
}): MiddlewareHandler {
	return async (context, next) => {
		if (context.req.method === 'GET') {
			await next();
			// The page reads its conversation as it loads, a new one too, so that answer carries the count (#393).
			if (!isConversationPath(context.req.path)) return;
			const reader = await readSession(context, options.secret, options.authDb);
			if (reader?.kind === 'guest') context.header(guestTurnsHeader, String(await readGuestTurnCount(context, options.secret)));
			return;
		}
		if (context.req.method !== 'POST') return next();
		// A revision of an answer sends no tutor turn (journal-route.ts): it is never a guest turn and never refused as one.
		if (context.req.path.endsWith('/journal/revisions')) return next();

		const session = await readSession(context, options.secret, options.authDb);
		if (!session || session.kind === 'registered') return next();

		const count = await readGuestTurnCount(context, options.secret);
		if (context.req.path.endsWith('/abort')) {
			await next();
			// A canceled reply was admitted, so it counted. A Cancel that stopped it
			// gives the turn back; the tutor never sees that turn again (#124).
			const result = context.res.ok ? await context.res.clone().json().catch(() => null) : null;
			if (result?.aborted === true && count > 0) await writeGuestTurns(context, count - 1, options.secret);
			return;
		}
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
		await writeGuestTurns(context, count + 1, options.secret);
	};
}

async function writeGuestTurns(context: Context, count: number, secret: string): Promise<void> {
	await setSignedCookie(context, guestTurnsCookieName, String(count), secret, {
		path: '/',
		httpOnly: true,
		sameSite: 'Lax',
		secure: sessionUsesSecureCookie(process.env),
	});
	context.header(guestTurnsHeader, String(count));
}
