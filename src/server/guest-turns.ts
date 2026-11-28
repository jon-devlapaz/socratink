import { createHash } from 'node:crypto';
import { deleteCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { Context, MiddlewareHandler } from 'hono';
import {
	chatConversationIdFromPath,
	sessionUsesSecureCookie,
	type SessionEnvironment,
} from '../config/session.ts';
import { isSendId } from '../config/chat-wire.ts';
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
	message: 'Sign in to continue this conversation.',
} as const;

type GuestTurnRefusal = typeof guestTurnLimitError | typeof guestCardOnlyError;

declare module 'hono' {
	interface ContextVariableMap {
		guestTurnRefusal?: GuestTurnRefusal;
	}
}

async function readAllowance(context: Context, secret: string) {
	const raw = await getSignedCookie(context, secret, guestTurnsCookieName);
	const [legacyCount, ...receipts] = (raw || '0').split('~');
	const parsed = Number(legacyCount);
	const base = Number.isFinite(parsed) && parsed >= 0 ? Math.floor(parsed) : 0;
	return { count: base + receipts.length, legacyCount: base, receipts };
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

		const { count, legacyCount, receipts } = await readAllowance(context, options.secret);
		const message = await context.req.json().catch(() => null);
		const conversationId = chatConversationIdFromPath(context.req.path);
		const keyed = (message?.kind === 'user' || message?.kind === 'recover_send') && isSendId(message.sendId) && conversationId;
		const refusal = count >= guestTurnLimit + guestCardGrace ? guestTurnLimitError
			: count >= guestTurnLimit && !isCardSend(message) ? guestCardOnlyError : undefined;
		if (refusal && !keyed) return context.json({ error: refusal }, 403);
		context.set('guestTurnRefusal', refusal);

		await next();
		if (context.res.status !== 202 && !(keyed && context.res.status === 200)) return;
		const charge = keyed ? createHash('sha256').update(JSON.stringify([conversationId, message.sendId])).digest('base64url') : undefined;
		if (charge && (receipts.includes(charge) || count >= guestTurnLimit + guestCardGrace)) {
			context.header(guestTurnsHeader, String(count));
			return;
		}
		await setSignedCookie(context, guestTurnsCookieName,
			[legacyCount + (charge ? 0 : 1), ...receipts, ...(charge ? [charge] : [])].join('~'), options.secret, {
				path: '/',
				httpOnly: true,
				sameSite: 'Lax',
				secure: sessionUsesSecureCookie(process.env),
			});
		context.header(guestTurnsHeader, String(count + 1));
	};
}
