import { deleteCookie, getCookie, getSignedCookie, setSignedCookie } from 'hono/cookie';
import type { Context, Hono } from 'hono';
import {
	encodeSessionCookieValue,
	generateSessionNonce,
	guestSessionMaxAge,
	oauthStateCookieName,
	parseSessionCookieValue,
	registeredSessionMaxAge,
	sessionCookieName,
	sessionUsesSecureCookie,
	type SessionCookie,
	type SessionCookieKind,
	type SessionEnvironment,
} from '../config/session.ts';
import { appConfig } from '../config/app.config.ts';
import type { AuthDb } from './auth-db.ts';
import { inviteCodePattern, type TraceStore } from './trace-store.ts';

export const unauthorizedSessionError = {
	type: 'unauthorized',
	message: 'A signed session is required.',
} as const;

type SessionEnv = { Variables: { socratinkSession?: SessionCookie | null } };

/** `tutorModels` names tutor "a" and tutor "b" when both are set up, so Settings can offer the pick.
 * `library` is true when the curated map library is on, so Home asks for it (discovery start). */
/** `invites` records which learner opened a study invite link (`/?invite=<code>`), so the facilitator
 * can read that learner's sessions back by code. Without it the invite route answers 404. */
export function mountSessionRoutes(app: Hono, options: { secret: string; authDb: AuthDb; tutorModels?: () => readonly [string, string] | undefined; library?: boolean;
	invites?: Pick<TraceStore, 'recordInvite'> }): void {
	const choice = () => {
		const tutorModels = options.tutorModels?.();
		return { ...(tutorModels ? { tutorModels } : {}), ...(options.library ? { library: true } : {}) };
	};
	app.get(appConfig.sessionPath, async (context) => {
		const session = await readSession(context, options.secret, options.authDb);
		if (!session) {
			return context.json({ error: unauthorizedSessionError }, 401);
		}
		// Opening a page asks with `visit`, so each visit starts a guest's time again. An open page asks without it (but for once
		// a week) who is signed in: its late answer must not put a guest back after a sign-in or sign-out. The same cookie goes back, nonce
		// included, and nothing is stored. A guest cookie from before the lifetime gains it here. Not while a sign-in is under
		// way: an answer to another tab, landing after the callback's, would put the guest back over the account.
		// `renewed` tells the page the cookie went, so a renewal held back is asked for again.
		const renewed = Boolean(context.req.query('visit')) && session.kind === 'guest' && !getCookie(context, oauthStateCookieName);
		if (renewed) await sendSessionCookie(context, session, options.secret, process.env);
		const aliases = await options.authDb.findAliases(session.userId);
		return context.json({ userId: session.userId, aliases, kind: session.kind, ...(renewed && { renewed }), ...choice() });
	});
	app.post(appConfig.sessionPath, async (context) => {
		const renewed = !await readSession(context, options.secret, options.authDb);
		const userId = await mintSessionUserId(context, options.secret, process.env, options.authDb);
		const aliases = await options.authDb.findAliases(userId);
		const session = sessionFromContext(context);
		if (!session) {
			return context.json({ error: unauthorizedSessionError }, 401);
		}
		return context.json({ userId, aliases, kind: session.kind, ...(renewed && { renewed }), ...choice() });
	});
	app.post(`${appConfig.sessionPath}/invite`, async (context) => {
		if (!options.invites) return context.json({ error: { type: 'not_found', message: 'API route not found.' } }, 404);
		const session = await readSession(context, options.secret, options.authDb);
		if (!session) return context.json({ error: unauthorizedSessionError }, 401);
		const body = await context.req.json().catch(() => undefined) as { code?: unknown } | undefined;
		const code = typeof body?.code === 'string' ? body.code : '';
		if (!inviteCodePattern.test(code)) return context.json({ error: { type: 'invalid_invite', message: 'That invite code is not valid.' } }, 400);
		await options.invites.recordInvite(code, session.userId);
		return context.body(null, 204);
	});
	app.get(`${appConfig.sessionPath}/logout`, (context) => {
		clearSessionCookie(context, process.env);
		return context.redirect('/login.html');
	});
}

export async function readSession(
	context: Context,
	secret: string,
	authDb: AuthDb,
): Promise<SessionCookie | undefined> {
	const cached = sessionSlot(context);
	if (cached !== undefined) return cached ?? undefined;

	const value = await getSignedCookie(context, secret, sessionCookieName);
	const cookie = parseSessionCookieValue(value);
	const session = cookie ? await liveSession(cookie, authDb) : undefined;
	setSessionSlot(context, session ?? null);
	return session;
}

function sessionFromContext(context: Context): SessionCookie | undefined {
	return sessionSlot(context) ?? undefined;
}

export async function writeSessionCookie(
	context: Context,
	userId: string,
	secret: string,
	environment: SessionEnvironment,
	kind: SessionCookieKind,
): Promise<void> {
	const cookie: SessionCookie = { userId, kind, nonce: generateSessionNonce() };
	await sendSessionCookie(context, cookie, secret, environment);
	setSessionSlot(context, cookie);
}

async function sendSessionCookie(
	context: Context,
	cookie: SessionCookie,
	secret: string,
	environment: SessionEnvironment,
): Promise<void> {
	await setSignedCookie(context, sessionCookieName, encodeSessionCookieValue(cookie), secret, {
		path: '/',
		httpOnly: true,
		sameSite: 'Lax',
		secure: sessionUsesSecureCookie(environment),
		maxAge: cookie.kind === 'guest' ? guestSessionMaxAge : registeredSessionMaxAge,
	});
}

function clearSessionCookie(context: Context, environment: SessionEnvironment = {}): void {
	deleteCookie(context, sessionCookieName, {
		path: '/',
		secure: sessionUsesSecureCookie(environment),
	});
	setSessionSlot(context, null);
}

export async function mintSessionUserId(
	context: Context,
	secret: string,
	environment: SessionEnvironment,
	authDb: AuthDb,
): Promise<string> {
	const existing = await readSession(context, secret, authDb);
	if (existing) return existing.userId;
	const userId = crypto.randomUUID();
	await writeSessionCookie(context, userId, secret, environment, 'guest');
	return userId;
}

async function liveSession(cookie: SessionCookie, authDb: AuthDb): Promise<SessionCookie | undefined> {
	if (cookie.kind === 'registered') return cookie;
	const [user, owner] = await Promise.all([
		authDb.findUserById(cookie.userId),
		authDb.findAliasOwner(cookie.userId),
	]);
	if (user || owner) return undefined;
	return cookie;
}

function sessionSlot(context: Context): SessionCookie | null | undefined {
	return (context as Context<SessionEnv>).get('socratinkSession');
}

function setSessionSlot(context: Context, value: SessionCookie | null): void {
	(context as Context<SessionEnv>).set('socratinkSession', value);
}
